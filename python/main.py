"""
@description : Motor PID Lab 应用入口
             : 负责 WebUI、MCU 控制及实时遥测
"""

import logging
import time

from threading import RLock

from arduino.app_utils import App
from arduino.app_bricks.web_ui import WebUI

from core.protocol import (
    PROTOCOL_VERSION,
    COMMAND_EVENT,
    MESSAGE_EVENT,
    get_timestamp,
    create_message,
    dispatch_message
)

from services.mcu_service import (
    MCUService,
    MCU_RPC_VERSION,
    WHEEL_DIAMETER_MM,
    MAX_TARGET_MMPS
)

from services.encoder_telemetry_service import (
    EncoderTelemetryService,
    ENCODER_CPR
)


# =====================================================
# 1. 应用配置
# =====================================================

APP_NAME = "Motor PID Lab"

APP_VERSION = "0.3.0"

WEBUI_PORT = 7000

MCU_PROBE_INTERVAL = 2.0

TELEMETRY_INTERVAL = 0.1

CONTROLLER_TIMEOUT = 1.5

logger = logging.getLogger("motor_pid_lab")


# =====================================================
# 2. 服务实例
# =====================================================

ui = WebUI(port=WEBUI_PORT)

mcu_service = MCUService()

encoder_telemetry_service = EncoderTelemetryService()


# =====================================================
# 3. 应用运行状态
# =====================================================

_next_mcu_probe_at = 0.0

_last_status_log_key = None

_last_telemetry_error_key = None

_latest_telemetry = None

_control_lock = RLock()

_controller_sid = None

_controller_last_seen = 0.0


# =====================================================
# 4. 标准响应消息
# =====================================================

def create_device_status(status=None):
    """
    @description : 创建设备状态消息
    @param status : 可选 MCU 状态
    @return : 标准状态消息
    """

    current_status = (
        mcu_service.get_status()
        if status is None
        else dict(status)
    )

    current_status.update({
        "server": APP_NAME,
        "server_version": APP_VERSION,
        "speed_unit": "mm/s"
    })

    return create_message(
        "device.status",
        current_status
    )


def create_command_ack(
    command,
    success,
    result=None,
    message=None
):
    """
    @description : 创建控制指令确认消息
    @return : 标准 ACK 消息
    """

    payload = {
        "command": command,
        "success": success
    }

    if result is not None:
        payload["result"] = result

    if message is not None:
        payload["message"] = message

    return create_message(
        "ack",
        payload
    )


# =====================================================
# 5. 客户端运动控制权管理
# =====================================================

def release_controller():
    """
    @description : 清除当前客户端控制权
    """

    global _controller_sid
    global _controller_last_seen

    _controller_sid = None

    _controller_last_seen = 0.0


def require_controller(sid):
    """
    @description : 检查客户端是否拥有有效控制权
    @param sid : Socket.IO 客户端 ID
    """

    if sid != _controller_sid:

        raise RuntimeError(
            "Current client does not own motion control."
        )

    elapsed = (
        time.monotonic() - _controller_last_seen
    )

    if elapsed >= CONTROLLER_TIMEOUT:

        raise RuntimeError(
            "Motion control lease expired."
        )


def disable_and_release():
    """
    @description : 关闭驱动器并释放控制权
    @return : 驱动器关闭结果
    """

    try:
        return mcu_service.disable_driver()

    finally:
        release_controller()


def enable_controller(sid):
    """
    @description : 获取控制权并使能驱动器
    @param sid : Socket.IO 客户端 ID
    @return : 执行结果
    """

    global _controller_sid
    global _controller_last_seen

    if _controller_sid is not None:

        elapsed = (
            time.monotonic() - _controller_last_seen
        )

        if (
            _controller_sid != sid
            and elapsed < CONTROLLER_TIMEOUT
        ):
            raise RuntimeError(
                "Another client owns motion control."
            )

        if elapsed >= CONTROLLER_TIMEOUT:

            disable_and_release()

    result = mcu_service.enable_driver()

    _controller_sid = sid

    _controller_last_seen = time.monotonic()

    return result


def check_controller_timeout():
    """
    @description : 主动检查控制权超时和 MCU 状态
    """

    with _control_lock:

        if _controller_sid is None:
            return

        expired = (
            time.monotonic() - _controller_last_seen
            >= CONTROLLER_TIMEOUT
        )

        if not expired and mcu_service.is_ready():
            return

        try:

            disable_and_release()

        except Exception as error:

            logger.warning(
                "Controller safety stop failed: %s",
                error
            )


# =====================================================
# 6. 客户端连接及断开
# =====================================================

def handle_connect(sid):
    """
    @description : 处理客户端连接
    @param sid : Socket.IO 客户端 ID
    """

    logger.info(
        "Client connected: %s",
        sid
    )

    try:

        ui.send_message(
            MESSAGE_EVENT,
            create_device_status(),
            room=sid
        )

    except Exception:

        logger.exception(
            "Failed to send initial device status."
        )


def handle_disconnect(sid):
    """
    @description : 客户端断线时释放运动控制权
    @param sid : Socket.IO 客户端 ID
    """

    logger.info(
        "Client disconnected: %s",
        sid
    )

    with _control_lock:

        if sid != _controller_sid:
            return

        try:

            disable_and_release()

        except Exception:

            logger.warning(
                "Disconnect stop failed; "
                "MCU timeout protection remains active."
            )


# =====================================================
# 7. 基础通信指令
# =====================================================

def handle_hello(message):
    """
    @description : 处理应用协议握手
    @return : 当前设备状态
    """

    return create_device_status()


def handle_test(message):
    """
    @description : 处理通信回环测试
    @return : 测试响应
    """

    return create_message(
        "test.response",
        {
            "success": True,
            "message": "Socket.IO communication successful.",
            "echo": message["payload"]
        }
    )


def handle_ping(message):
    """
    @description : 处理通信延迟检测
    @return : Pong 响应
    """

    return create_message(
        "pong",
        {
            "client_timestamp": message.get("timestamp"),
            "server_timestamp": get_timestamp()
        }
    )


def handle_device_status(message):
    """
    @description : 获取 MCU 当前连接状态
    @return : 设备状态消息
    """

    return create_device_status()


# =====================================================
# 8. 运动控制心跳
# =====================================================

def handle_motion_heartbeat(sid, message):
    """
    @description : 刷新当前客户端运动控制心跳
    @param sid : Socket.IO 客户端 ID
    @return : 心跳确认消息
    """

    global _controller_last_seen

    with _control_lock:

        if sid != _controller_sid:

            return create_message(
                "motion.heartbeat.ack",
                {"success": False}
            )

        try:

            require_controller(sid)

            mcu_service.keepalive()

            _controller_last_seen = time.monotonic()

            success = True

        except Exception:

            try:

                disable_and_release()

            except Exception:

                logger.warning(
                    "Heartbeat safety stop failed."
                )

            success = False

        return create_message(
            "motion.heartbeat.ack",
            {"success": success}
        )


def handle_motion_release(sid, message):
    """
    @description : 主动释放运动控制权
    @param sid : Socket.IO 客户端 ID
    @return : 控制权释放结果
    """

    with _control_lock:

        if sid != _controller_sid:

            return create_message(
                "motion.release.ack",
                {"success": False}
            )

        try:

            disable_and_release()

            success = True

        except Exception:

            success = False

        return create_message(
            "motion.release.ack",
            {"success": success}
        )


# =====================================================
# 9. 构建电机状态
# =====================================================

def build_motor_snapshot(counts, speed=None):
    """
    @description : 构建双轮电机完整状态
    @param counts : 编码器及驱动器状态
    @param speed : MCU 速度 PID 状态
    @return : 双轮状态字典
    """

    motors = {}

    for motor_id, side, prefix in (
        ("M1", "right", "m1"),
        ("M2", "left", "m2")
    ):

        pid = (
            speed["motors"][motor_id]
            if speed is not None
            else None
        )

        pwm = (
            pid["pwm"]
            if pid is not None
            else counts[f"{prefix}_pwm"]
        )

        direction = (
            "forward"
            if pwm > 0
            else "reverse"
            if pwm < 0
            else "stopped"
        )

        motor = {
            "side": side,
            "count": counts[f"{prefix}_count"],
            "encoder_count": counts[f"{prefix}_count"],
            "pwm": pwm,
            "enabled": counts["driver_enabled"],
            "direction": direction
        }

        if pid is not None:

            motor.update(pid)

            # RPM 兼容字段
            motor["rpm"] = pid["actual_rpm"]

            # 原生 mm/s 速度
            motor["linear_speed_mmps"] = (
                pid["actual_mmps"]
            )

            # ROS 2 兼容速度
            motor["linear_speed_mps"] = round(
                pid["actual_mmps"] / 1000.0,
                6
            )

        motors[motor_id] = motor

    return {
        "driver_enabled": counts["driver_enabled"],
        "driver_fault": counts["driver_fault"],
        "encoder_cpr": ENCODER_CPR,
        "wheel_diameter_mm": WHEEL_DIAMETER_MM,
        "speed_unit": "mm/s",
        "motors": motors
    }


# =====================================================
# 10. 构建实时遥测
# =====================================================

def build_telemetry(counts, speed):
    """
    @description : 合并编码器及 MCU PID 遥测
    @param counts : 编码器快照
    @param speed : MCU PID 快照
    @return : 完整遥测消息
    """

    telemetry = encoder_telemetry_service.update(
        counts
    )

    snapshot = build_motor_snapshot(
        counts,
        speed
    )

    telemetry.update({
        "driver_enabled": snapshot["driver_enabled"],
        "driver_fault": snapshot["driver_fault"],
        "encoder_cpr": ENCODER_CPR,
        "wheel_diameter_mm": WHEEL_DIAMETER_MM,
        "speed_unit": "mm/s",
        "pid_sample_interval_ms": speed["sample_interval_ms"],
        "pid_rpc_latency_ms": speed["latency_ms"]
    })

    for motor_id in ("M1", "M2"):

        telemetry["motors"][motor_id].update(
            snapshot["motors"][motor_id]
        )

    return telemetry


# =====================================================
# 11. 电机控制指令
# =====================================================

def handle_motor_command(sid, message):
    """
    @description : 处理电机开环和闭环控制指令
    @param sid : Socket.IO 客户端 ID
    @param message : 控制消息
    @return : 控制指令 ACK
    """

    command = message.get("command")

    payload = message.get("payload", {})

    try:

        with _control_lock:

            # -----------------------------------------
            # 11.1 安全停止
            # -----------------------------------------

            if command == "motor.disable":

                result = disable_and_release()

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "enabled": False
                    }
                )

            if command == "motor.stop_all":

                result = mcu_service.stop_all_motors()

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "motors": {
                            "M1": {"pwm": 0},
                            "M2": {"pwm": 0}
                        }
                    }
                )

            if command == "motor.stop":

                motor_id = payload.get("motor_id")

                result = mcu_service.stop_motor(
                    motor_id
                )

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "motor_id": motor_id,
                        "pwm": 0
                    }
                )

            # -----------------------------------------
            # 11.2 普通控制就绪检查
            # -----------------------------------------

            if not mcu_service.is_ready():
                raise RuntimeError("MCU is not ready.")

            # -----------------------------------------
            # 11.3 驱动器使能
            # -----------------------------------------

            if command == "motor.enable":

                result = enable_controller(sid)

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "enabled": True
                    }
                )

            # -----------------------------------------
            # 11.4 开环 PWM 控制
            # -----------------------------------------

            if command == "motor.set_pwm":

                require_controller(sid)

                motor_id = payload.get("motor_id")

                pwm = payload.get("pwm")

                direction = payload.get("direction")

                if (
                    type(pwm) is not int
                    or not 0 <= pwm <= 255
                ):
                    raise ValueError("PWM out of range.")

                if direction not in (
                    "forward",
                    "reverse"
                ):
                    raise ValueError(
                        "Invalid motor direction."
                    )

                signed_pwm = (
                    pwm
                    if direction == "forward"
                    else -pwm
                )

                result = mcu_service.set_motor_pwm(
                    motor_id,
                    signed_pwm
                )

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "motor_id": motor_id,
                        "applied_pwm": pwm,
                        "signed_pwm": signed_pwm,
                        "direction": (
                            direction
                            if pwm != 0
                            else "stopped"
                        )
                    }
                )

            # -----------------------------------------
            # 11.5 原生 mm/s 速度控制
            # -----------------------------------------

            if command == "pid.set_target_mmps":

                require_controller(sid)

                motor_id = payload.get("motor_id")

                target_mmps = payload.get("target_mmps")

                result = mcu_service.set_speed_target_mmps(
                    motor_id,
                    target_mmps
                )

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "motor_id": motor_id,
                        "target_mmps": target_mmps
                    }
                )

            if command == "pid.set_target":

                raise ValueError(
                    "Legacy RPM command is no longer supported. "
                    "Please refresh the WebUI."
                )

            # -----------------------------------------
            # 11.6 PID 参数
            # -----------------------------------------

            if command == "pid.set_gains":

                if _controller_sid is not None:
                    require_controller(sid)

                motor_id = payload.get("motor_id")

                kp = payload.get("kp")

                ki = payload.get("ki")

                kd = payload.get("kd")

                result = mcu_service.set_speed_pid(
                    motor_id,
                    kp,
                    ki,
                    kd
                )

                return create_command_ack(
                    command,
                    True,
                    {
                        **result,
                        "motor_id": motor_id,
                        "kp": kp,
                        "ki": ki,
                        "kd": kd
                    }
                )

            # -----------------------------------------
            # 11.7 读取死区前馈
            # -----------------------------------------

            if command == "pid.get_deadzone_feedforward":

                result = mcu_service.get_deadzone_feedforward()

                return create_command_ack(
                    command,
                    True,
                    result
                )

            # -----------------------------------------
            # 11.8 设置死区前馈
            # -----------------------------------------

            if command == "pid.set_deadzone_feedforward":

                if _controller_sid is not None:
                    require_controller(sid)

                # 读取 MCU 实际驱动器状态
                counts = mcu_service.get_encoder_counts()

                if counts["driver_enabled"]:

                    raise RuntimeError(
                        "Disable motor driver before "
                        "changing feedforward parameters."
                    )

                m1_pwm = payload.get("m1_pwm")

                m2_pwm = payload.get("m2_pwm")

                result = mcu_service.set_deadzone_feedforward(
                    m1_pwm,
                    m2_pwm
                )

                return create_command_ack(
                    command,
                    True,
                    result
                )

            # -----------------------------------------
            # 11.9 主动请求遥测
            # -----------------------------------------

            if command == "telemetry.request":

                counts = mcu_service.get_encoder_counts()

                speed = mcu_service.get_speed_snapshot()

                return create_command_ack(
                    command,
                    True,
                    build_motor_snapshot(
                        counts,
                        speed
                    )
                )

            raise ValueError(
                f"Unsupported command: {command}"
            )

    except Exception as error:

        logger.warning(
            "Command failed: %s, error: %s",
            command,
            error
        )

        return create_command_ack(
            command,
            False,
            message=str(error)
        )


# =====================================================
# 12. 消息路由
# =====================================================

MESSAGE_HANDLERS = {
    "hello": handle_hello,
    "test": handle_test,
    "ping": handle_ping,
    "device.status.get": handle_device_status
}


def handle_command(sid, message):
    """
    @description : Socket.IO 消息统一入口
    @param sid : 客户端 ID
    @param message : 原始消息
    """

    handlers = {
        **MESSAGE_HANDLERS,

        "command": lambda request: handle_motor_command(
            sid,
            request
        ),

        "motion.heartbeat": lambda request: (
            handle_motion_heartbeat(sid, request)
        ),

        "motion.release": lambda request: (
            handle_motion_release(sid, request)
        )
    }

    response = dispatch_message(
        message,
        handlers
    )

    # 避免持续广播心跳确认消息
    if response.get("type") == "motion.heartbeat.ack":
        return

    try:

        ui.send_message(
            MESSAGE_EVENT,
            response,
            room=sid
        )

    except Exception:

        logger.exception(
            "Failed to send response."
        )


# =====================================================
# 13. HTTP 健康检查
# =====================================================

def get_health():
    """
    @description : 获取应用及 MCU 健康状态
    @return : 系统健康信息
    """

    return {
        "success": True,
        "app": APP_NAME,
        "version": APP_VERSION,
        "protocol_version": PROTOCOL_VERSION,
        "mcu_rpc_version": MCU_RPC_VERSION,
        "transport": "socket.io",
        "port": WEBUI_PORT,
        "encoder_cpr": ENCODER_CPR,
        "wheel_diameter_mm": WHEEL_DIAMETER_MM,
        "speed_unit": "mm/s",
        "max_target_mmps": MAX_TARGET_MMPS,
        "mcu_ready": mcu_service.is_ready(),
        "mcu": mcu_service.get_status()
    }


# =====================================================
# 14. MCU 状态广播
# =====================================================

def publish_device_status(status):
    """
    @description : 广播 MCU 当前状态
    @param status : MCU 状态字典
    """

    global _last_status_log_key

    status_key = (
        status.get("status"),
        status.get("rpc_version"),
        status.get("motion_ready"),
        status.get("message")
    )

    if status_key != _last_status_log_key:

        logger.info(
            "MCU status: %s",
            status.get("message")
        )

        _last_status_log_key = status_key

    try:

        ui.send_message(
            MESSAGE_EVENT,
            create_device_status(status)
        )

    except Exception:

        logger.debug(
            "Unable to broadcast MCU status.",
            exc_info=True
        )


# =====================================================
# 15. 应用后台循环
# =====================================================

def user_loop():
    """
    @description : MCU 探测、控制安全及实时遥测
    """

    global _next_mcu_probe_at
    global _last_telemetry_error_key
    global _latest_telemetry

    cycle_started = time.monotonic()

    check_controller_timeout()

    # 定期检测 MCU 通信
    if cycle_started >= _next_mcu_probe_at:

        try:

            status = mcu_service.probe()

        except Exception:

            logger.exception("MCU probe failed.")

            status = mcu_service.get_status()

        publish_device_status(status)

        _next_mcu_probe_at = (
            time.monotonic() + MCU_PROBE_INTERVAL
        )

    # 读取实时遥测
    if mcu_service.is_ready():

        try:

            counts = mcu_service.get_encoder_counts()

            speed = mcu_service.get_speed_snapshot()

            telemetry = build_telemetry(
                counts,
                speed
            )

            _latest_telemetry = telemetry

            _last_telemetry_error_key = None

        except Exception as error:

            error_key = type(error).__name__

            if error_key != _last_telemetry_error_key:

                logger.warning(
                    "Telemetry failed: %s",
                    error
                )

                _last_telemetry_error_key = error_key

            encoder_telemetry_service.reset()

            _latest_telemetry = None

            check_controller_timeout()

            publish_device_status(
                mcu_service.get_status()
            )

        else:

            try:

                ui.send_message(
                    MESSAGE_EVENT,
                    create_message(
                        "encoder.telemetry",
                        telemetry
                    )
                )

            except Exception:

                logger.debug(
                    "Telemetry broadcast failed.",
                    exc_info=True
                )

    else:

        encoder_telemetry_service.reset()

        _latest_telemetry = None

        check_controller_timeout()

    elapsed = time.monotonic() - cycle_started

    remaining = TELEMETRY_INTERVAL - elapsed

    if remaining > 0:
        time.sleep(remaining)


# =====================================================
# 16. 应用初始化
# =====================================================

def initialize_webui():
    """
    @description : 注册 WebUI 事件和 HTTP 接口
    """

    ui.on_connect(handle_connect)

    ui.on_disconnect(handle_disconnect)

    ui.on_message(
        COMMAND_EVENT,
        handle_command
    )

    ui.expose_api(
        "GET",
        "/api/health",
        get_health
    )


def initialize_application():
    """
    @description : 初始化 Motor PID Lab
    """

    logging.basicConfig(
        level=logging.INFO,
        format=(
            "%(asctime)s "
            "%(levelname)s "
            "[%(name)s] "
            "%(message)s"
        )
    )

    initialize_webui()

    logger.info(
        "Starting %s v%s",
        APP_NAME,
        APP_VERSION
    )

    logger.info(
        "WebUI port: %s",
        WEBUI_PORT
    )

    logger.info(
        "MCU RPC version: %s",
        MCU_RPC_VERSION
    )

    logger.info(
        "Encoder CPR: %s",
        ENCODER_CPR
    )

    logger.info(
        "Wheel diameter: %.1f mm",
        WHEEL_DIAMETER_MM
    )

    logger.info("Primary speed unit: mm/s")


# =====================================================
# 17. 应用入口
# =====================================================

def main():
    """
    @description : 启动 Motor PID Lab
    """

    initialize_application()

    App.run(
        user_loop=user_loop
    )


if __name__ == "__main__":

    main()