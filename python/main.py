
"""
@description : Motor PID Lab 应用程序入口
             : 负责 WebUI、Socket.IO、MCU 控制及实时遥测
"""

import logging
import time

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

from services.mcu_service import MCUService

from services.encoder_telemetry_service import (
    EncoderTelemetryService
)


# =========================================
# 1. 应用基础配置
# =========================================

APP_NAME = "Motor PID Lab"

APP_VERSION = "0.1.0"

WEBUI_PORT = 7000

MCU_PROBE_INTERVAL = 2.0

TELEMETRY_INTERVAL = 0.1

ENCODER_REFERENCE_CPR = 3304

ENCODER_CPR_CALIBRATED = False


# =========================================
# 2. 日志系统
# =========================================

logger = logging.getLogger("motor_pid_lab")


# =========================================
# 3. 创建服务实例
# =========================================

ui = WebUI(
    port=WEBUI_PORT
)

mcu_service = MCUService()

encoder_telemetry_service = EncoderTelemetryService()

_next_mcu_probe_at = 0.0

_last_telemetry_error_key = None

_last_status_log_key = None

_latest_telemetry = None


# =========================================
# 4. 创建设备状态消息
# =========================================

def create_device_status(status=None):

    """
    @description : 创建 MCU 当前设备状态报文
    @param status : 可选设备状态
    @return : dict，标准设备状态消息
    """

    current_status = (

        mcu_service.get_status()

        if status is None

        else dict(status)

    )

    current_status.update({

        "server": APP_NAME,

        "server_version": APP_VERSION

    })

    return create_message(

        "device.status",

        current_status

    )


# =========================================
# 5. 客户端连接事件
# =========================================

def handle_connect(sid):

    """
    @description : 处理 Socket.IO 客户端连接
    @param sid : 客户端会话 ID
    @return : None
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
            "Failed to send initial MCU status."
        )


# =========================================
# 6. 客户端断开事件
# =========================================

def handle_disconnect(sid):

    """
    @description : 处理 Socket.IO 客户端断开
    @param sid : 客户端会话 ID
    @return : None
    """

    logger.info(
        "Client disconnected: %s",
        sid
    )


# =========================================
# 7. 协议握手处理
# =========================================

def handle_hello(message):

    """
    @description : 处理客户端协议握手
    @param message : 标准化握手报文
    @return : dict，设备状态响应
    """

    client = message.get(
        "client",
        "unknown"
    )

    logger.info(
        "Protocol handshake completed: %s",
        client
    )

    return create_device_status()


# =========================================
# 8. 通信回环诊断
# =========================================

def handle_test(message):

    """
    @description : 返回客户端发送的数据
    @param message : 标准化诊断请求
    @return : dict，诊断响应
    """

    return create_message(

        "test.response",

        {

            "success": True,

            "message": "Socket.IO communication successful.",

            "echo": message["payload"]

        }

    )


# =========================================
# 9. Ping/Pong 通信诊断
# =========================================

def handle_ping(message):

    """
    @description : 处理通信延迟检测
    @param message : 标准化 Ping 请求
    @return : dict，Pong 响应
    """

    return create_message(

        "pong",

        {

            "client_timestamp": message.get(
                "timestamp"
            ),

            "server_timestamp": get_timestamp()

        }

    )


# =========================================
# 10. MCU 状态查询
# =========================================

def handle_device_status(message):

    """
    @description : 返回当前 MCU 状态
    @param message : 标准化请求报文
    @return : dict，设备状态
    """

    return create_device_status()


# =========================================
# 11. 创建 ACK 消息
# =========================================

def create_command_ack(
    command,
    success,
    result=None,
    message=None
):

    """
    @description : 创建电机控制指令确认消息
    @param command : 指令名称
    @param success : 是否执行成功
    @param result : 指令执行结果
    @param message : 执行说明
    @return : dict，标准 ACK 消息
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


# =========================================
# 12. 构建电机状态快照
# =========================================

def build_motor_snapshot(counts):

    """
    @description : 将 MCU 原始状态转换为前端数据结构
    @param counts : MCU 编码器和电机状态
    @return : dict，双轮状态快照
    """

    def build_motor(
        motor_id,
        side,
        count_key,
        pwm_key
    ):

        pwm = counts[pwm_key]

        direction = (

            "forward"

            if pwm > 0

            else "reverse"

            if pwm < 0

            else "stopped"

        )

        return {

            "side": side,

            "count": counts[count_key],

            "pwm": pwm,

            "enabled": counts["driver_enabled"],

            "direction": direction

        }

    return {

        "driver_enabled": counts["driver_enabled"],

        "driver_fault": counts["driver_fault"],

        "motors": {

            "M1": build_motor(
                "M1",
                "right",
                "m1_count",
                "m1_pwm"
            ),

            "M2": build_motor(
                "M2",
                "left",
                "m2_count",
                "m2_pwm"
            )

        }

    }


# =========================================
# 13. 构建实时遥测数据
# =========================================

def build_telemetry(counts):

    """
    @description : 生成双轮实时编码器和电机遥测
    @param counts : MCU 原始数据
    @return : dict，完整遥测数据
    """

    telemetry = encoder_telemetry_service.update(
        counts
    )

    snapshot = build_motor_snapshot(counts)

    telemetry["driver_enabled"] = (
        snapshot["driver_enabled"]
    )

    telemetry["driver_fault"] = (
        snapshot["driver_fault"]
    )

    telemetry["encoder_cpr"] = (
        ENCODER_REFERENCE_CPR
    )

    telemetry["encoder_cpr_calibrated"] = (
        ENCODER_CPR_CALIBRATED
    )

    for motor_id in ("M1", "M2"):

        motor = telemetry["motors"][motor_id]

        snapshot_motor = (
            snapshot["motors"][motor_id]
        )

        motor.update(snapshot_motor)

        cps = motor.get("cps")

        if isinstance(cps, (int, float)):

            motor["rpm"] = round(

                float(cps)
                * 60.0
                / ENCODER_REFERENCE_CPR,

                2

            )

        else:

            motor["rpm"] = None

    return telemetry


# =========================================
# 14. 电机控制指令分发
# =========================================

def handle_motor_command(message):

    """
    @description : 处理浏览器发送的 MCU 电机控制指令
    @param message : 标准化 command 消息
    @return : dict，标准 ACK 消息
    """

    command = message.get("command")

    payload = message.get("payload", {})

    if not mcu_service.is_ready():

        return create_command_ack(

            command,

            False,

            message="MCU is not ready."

        )

    try:

        # ---------------------------------
        # 14.1 使能驱动器
        # ---------------------------------

        if command == "motor.enable":

            mcu_service.enable_driver()

            return create_command_ack(

                command,

                True,

                result={

                    "enabled": True

                }

            )


        # ---------------------------------
        # 14.2 关闭驱动器
        # ---------------------------------

        if command == "motor.disable":

            mcu_service.disable_driver()

            return create_command_ack(

                command,

                True,

                result={

                    "enabled": False

                }

            )


        # ---------------------------------
        # 14.3 设置电机 PWM
        # ---------------------------------

        if command == "motor.set_pwm":

            motor_id = payload.get("motor_id")

            pwm = payload.get("pwm")

            direction = payload.get("direction")

            if motor_id not in ("M1", "M2"):

                raise ValueError(
                    "Invalid motor ID."
                )

            if type(pwm) is not int or not 1 <= pwm <= 255:

                raise ValueError(
                    "PWM must be an integer between 1 and 255."
                )

            if direction not in ("forward", "reverse"):

                raise ValueError(
                    "Invalid motor direction."
                )

            signed_pwm = (

                pwm

                if direction == "forward"

                else -pwm

            )

            mcu_service.set_motor_pwm(

                motor_id,

                signed_pwm

            )

            return create_command_ack(

                command,

                True,

                result={

                    "motor_id": motor_id,

                    "applied_pwm": pwm,

                    "signed_pwm": signed_pwm,

                    "direction": direction

                }

            )


        # ---------------------------------
        # 14.4 停止单轮
        # ---------------------------------

        if command == "motor.stop":

            motor_id = payload.get("motor_id")

            if motor_id not in ("M1", "M2"):

                raise ValueError(
                    "Invalid motor ID."
                )

            mcu_service.stop_motor(motor_id)

            return create_command_ack(

                command,

                True,

                result={

                    "motor_id": motor_id,

                    "pwm": 0

                }

            )


        # ---------------------------------
        # 14.5 停止双轮
        # ---------------------------------

        if command == "motor.stop_all":

            mcu_service.stop_all_motors()

            return create_command_ack(

                command,

                True,

                result={

                    "motors": {

                        "M1": {"pwm": 0},

                        "M2": {"pwm": 0}

                    }

                }

            )


        # ---------------------------------
        # 14.6 请求遥测数据
        # ---------------------------------

        if command == "telemetry.request":

            counts = mcu_service.get_encoder_counts()

            snapshot = build_motor_snapshot(counts)

            return create_command_ack(

                command,

                True,

                result=snapshot

            )


        # ---------------------------------
        # 14.7 不支持的指令
        # ---------------------------------

        return create_command_ack(

            command,

            False,

            message=f"Unsupported command: {command}"

        )

    except Exception as error:

        logger.warning(

            "Motor command failed: %s, error: %s",

            command,

            error

        )

        return create_command_ack(

            command,

            False,

            message=str(error)

        )


# =========================================
# 15. 业务消息路由表
# =========================================

MESSAGE_HANDLERS = {

    "hello": handle_hello,

    "test": handle_test,

    "ping": handle_ping,

    "device.status.get": handle_device_status,

    "command": handle_motor_command

}


# =========================================
# 16. Socket.IO 消息处理入口
# =========================================

def handle_command(sid, message):

    """
    @description : 接收客户端消息并执行协议分发
    @param sid : 客户端会话 ID
    @param message : 客户端原始消息
    @return : None
    """

    logger.debug(
        "RX [%s]: %s",
        sid,
        message
    )

    response = dispatch_message(

        message,

        MESSAGE_HANDLERS

    )

    try:

        ui.send_message(

            MESSAGE_EVENT,

            response,

            room=sid

        )

    except Exception:

        logger.exception(
            "Failed to send response to client."
        )

        return

    logger.debug(
        "TX [%s]: %s",
        sid,
        response
    )


# =========================================
# 17. HTTP 健康检查
# =========================================

def get_health():

    """
    @description : 获取应用及 MCU 健康状态
    @return : dict，系统健康信息
    """

    mcu_status = mcu_service.get_status()

    return {

        "success": True,

        "app": APP_NAME,

        "version": APP_VERSION,

        "protocol_version": PROTOCOL_VERSION,

        "transport": "socket.io",

        "port": WEBUI_PORT,

        "mcu_ready": mcu_service.is_ready(),

        "mcu": mcu_status

    }


# =========================================
# 18. 初始化日志系统
# =========================================

def initialize_logging():

    """
    @description : 初始化应用日志
    @return : None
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

    logger.setLevel(logging.INFO)


# =========================================
# 19. 初始化 WebUI
# =========================================

def initialize_webui():

    """
    @description : 注册 WebUI 通信事件及 HTTP API
    @return : None
    """

    ui.on_connect(
        handle_connect
    )

    ui.on_disconnect(
        handle_disconnect
    )

    ui.on_message(

        COMMAND_EVENT,

        handle_command

    )

    ui.expose_api(

        "GET",

        "/api/health",

        get_health

    )

    logger.info(
        "WebUI communication handlers registered."
    )


# =========================================
# 20. 广播 MCU 状态
# =========================================

def publish_device_status(status):

    """
    @description : 广播最新 MCU 状态
    @param status : 最新设备状态
    @return : None
    """

    global _last_status_log_key

    status_key = (

        status.get("status"),

        status.get("rpc_version"),

        status.get("motion_ready"),

        status.get("message")

    )

    if status_key != _last_status_log_key:

        if status.get("status") == "connected":

            logger.info(

                "MCU connected. RPC version=%s, latency=%s ms",

                status.get("rpc_version"),

                status.get("latency_ms")

            )

        else:

            logger.warning(

                "MCU status: %s, message: %s",

                status.get("status"),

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


# =========================================
# 21. Arduino App 后台循环
# =========================================

def user_loop():

    """
    @description : Arduino App 后台循环
                  : 定期探测 MCU，并持续采集编码器数据
    @return : None
    """

    global _next_mcu_probe_at

    global _last_telemetry_error_key

    global _latest_telemetry

    cycle_started = time.monotonic()

    # -------------------------------------
    # 21.1 定期探测 MCU
    # -------------------------------------

    if cycle_started >= _next_mcu_probe_at:

        try:

            status = mcu_service.probe()

        except Exception:

            logger.exception(
                "Unexpected MCU service error."
            )

            status = mcu_service.get_status()

        publish_device_status(status)

        _next_mcu_probe_at = (

            time.monotonic()

            + MCU_PROBE_INTERVAL

        )

    # -------------------------------------
    # 21.2 读取编码器数据
    # -------------------------------------

    if mcu_service.is_ready():

        try:

            counts = mcu_service.get_encoder_counts()

            telemetry = build_telemetry(
                counts
            )

            _latest_telemetry = telemetry

            _last_telemetry_error_key = None

        except Exception as error:

            error_key = type(error).__name__

            if error_key != _last_telemetry_error_key:

                logger.warning(

                    "Encoder telemetry failed: %s",

                    error_key

                )

                _last_telemetry_error_key = error_key

            encoder_telemetry_service.reset()

            _latest_telemetry = None

            publish_device_status(
                mcu_service.get_status()
            )

        else:

            # ---------------------------------
            # 21.3 通过 WebUI 推送遥测
            # ---------------------------------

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

                    "Unable to publish encoder telemetry.",

                    exc_info=True

                )

    else:

        encoder_telemetry_service.reset()

        _latest_telemetry = None

        _last_telemetry_error_key = None

    # -------------------------------------
    # 21.4 控制循环频率
    # -------------------------------------

    elapsed = time.monotonic() - cycle_started

    remaining = TELEMETRY_INTERVAL - elapsed

    if remaining > 0:

        time.sleep(remaining)


# =========================================
# 22. 初始化应用
# =========================================

def initialize_application():

    """
    @description : 初始化 Motor PID Lab
    @return : None
    """

    initialize_logging()

    logger.info(
        "Starting %s v%s",
        APP_NAME,
        APP_VERSION
    )

    logger.info(
        "Protocol version: %s",
        PROTOCOL_VERSION
    )

    initialize_webui()

    logger.info(
        "WebUI port: %s",
        WEBUI_PORT
    )

    logger.info(
        "Transport: Socket.IO"
    )

    logger.info(
        "MCU transport: Arduino Router Bridge"
    )

    logger.info(
        "MCU probe interval: %.1f seconds",
        MCU_PROBE_INTERVAL
    )

    logger.info(
        "Telemetry interval: %.3f seconds",
        TELEMETRY_INTERVAL
    )

    logger.info(
        "Motor control command dispatcher initialized."
    )


# =========================================
# 23. 应用主入口
# =========================================

def main():

    """
    @description : 启动 Motor PID Lab
    @return : None
    """

    initialize_application()

    App.run(
        user_loop=user_loop
    )


# =========================================
# 24. 启动应用
# =========================================

if __name__ == "__main__":

    main()
