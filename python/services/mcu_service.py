
"""
@description : Motor PID Lab MCU 通信服务
             : 基于 Arduino 官方 Router Bridge 实现 MCU RPC
             : 负责 MCU 探测、电机控制及编码器数据读取
"""

import logging
import time

from threading import Lock


# =========================================
# 1. MCU RPC 协议配置
# =========================================

MCU_RPC_VERSION = 1

RPC_TIMEOUT = 1.0

RPC_PROTOCOL_VERSION = (
    "motor_pid_lab_protocol_version"
)

RPC_ENCODER_SNAPSHOT = (
    "motor_pid_lab_get_encoder_snapshot"
)

RPC_MOTOR_ENABLE = (
    "motor_pid_lab_motor_enable"
)

RPC_MOTOR_DISABLE = (
    "motor_pid_lab_motor_disable"
)

RPC_MOTOR_SET_PWM = (
    "motor_pid_lab_motor_set_pwm"
)

RPC_MOTOR_STOP = (
    "motor_pid_lab_motor_stop"
)

RPC_MOTOR_STOP_ALL = (
    "motor_pid_lab_motor_stop_all"
)

MOTOR_INDEX = {

    "M1": 0,

    "M2": 1

}

MOTOR_PWM_MAX = 255

logger = logging.getLogger(__name__)


# =========================================
# 2. MCU 通信服务
# =========================================

class MCUService:

    """
    @description : 管理 Python 与 STM32U585 之间的 RPC 通信
    """

    def __init__(self, rpc_call=None):

        """
        @description : 初始化 MCU 通信服务
        @param rpc_call : 可选 RPC 调用函数
        @return : None
        """

        if rpc_call is None:

            from arduino.app_utils import Bridge

            rpc_call = Bridge.call

        if not callable(rpc_call):

            raise TypeError(
                "RPC call must be callable."
            )

        self._rpc_call = rpc_call

        # RPC 调用锁
        self._rpc_lock = Lock()

        # MCU 状态锁
        self._status_lock = Lock()

        # 初始化设备状态
        self._status = self._create_status(
            "disconnected",
            "MCU has not been checked yet."
        )


    # =====================================
    # 3. 创建设备状态
    # =====================================

    def _create_status(
        self,
        status,
        message,
        *,
        rpc_version=None,
        latency_ms=None,
        reachable=False,
        motion_ready=False
    ):

        """
        @description : 创建统一 MCU 状态数据
        @param status : MCU 通信状态
        @param message : 状态描述
        @param rpc_version : MCU RPC 协议版本
        @param latency_ms : RPC 调用耗时
        @param reachable : MCU RPC 是否可达
        @param motion_ready : 运动控制是否就绪
        @return : dict，设备状态
        """

        return {

            "status": status,

            "device": "Arduino UNO Q",

            "mcu": "STM32U585",

            "transport": "arduino_bridge",

            "reachable": reachable,

            "rpc_version": rpc_version,

            "expected_rpc_version": MCU_RPC_VERSION,

            "latency_ms": latency_ms,

            "motion_ready": motion_ready,

            "message": message

        }


    # =====================================
    # 4. 更新状态缓存
    # =====================================

    def _save_status(self, status):

        """
        @description : 线程安全地更新 MCU 状态缓存
        @param status : 最新设备状态
        @return : dict，保存后的设备状态
        """

        with self._status_lock:

            self._status = dict(status)

            return dict(self._status)


    # =====================================
    # 5. 获取当前设备状态
    # =====================================

    def get_status(self):

        """
        @description : 获取最近一次 MCU 探测结果
        @return : dict，当前设备状态
        """

        with self._status_lock:

            return dict(self._status)


    # =====================================
    # 6. 检查 MCU 是否就绪
    # =====================================

    def is_ready(self):

        """
        @description : 判断 MCU 是否具备完整控制能力
        @return : bool，MCU 是否就绪
        """

        status = self.get_status()

        return (

            status["status"] == "connected"

            and status["reachable"] is True

            and status["rpc_version"] == MCU_RPC_VERSION

            and status["motion_ready"] is True

        )


    # =====================================
    # 7. 执行 MCU RPC 调用
    # =====================================

    def _call(self, method, *args):

        """
        @description : 通过 Arduino 官方 Bridge 执行 RPC
        @param method : MCU RPC 方法名称
        @param args : RPC 参数
        @return : tuple，RPC 返回值及调用耗时
        """

        with self._rpc_lock:

            started_at = time.perf_counter()

            result = self._rpc_call(

                method,

                *args,

                timeout=RPC_TIMEOUT

            )

            latency_ms = round(

                (
                    time.perf_counter() - started_at
                ) * 1000,

                3

            )

        return result, latency_ms


    # =====================================
    # 8. 解析 MCU 编码器状态
    # =====================================

    def _parse_encoder_snapshot(self, result):

        """
        @description : 解析 MCU 返回的 CSV 状态数据
        @param result : MCU RPC 返回的 String
        @return : dict，编码器和电机状态
        """

        if not isinstance(result, str):

            raise TypeError(
                "Encoder snapshot must be a string."
            )

        parts = result.split(",")

        if len(parts) != 6:

            raise ValueError(
                "Invalid encoder snapshot length."
            )

        try:

            values = [

                int(value.strip())

                for value in parts

            ]

        except (TypeError, ValueError) as error:

            raise ValueError(
                "Invalid encoder snapshot values."
            ) from error

        (
            m1_count,
            m2_count,
            driver_enabled,
            driver_fault,
            m1_pwm,
            m2_pwm
        ) = values

        # 检查驱动器状态
        if driver_enabled not in (0, 1):

            raise ValueError(
                "Invalid driver enabled state."
            )

        if driver_fault not in (0, 1):

            raise ValueError(
                "Invalid driver fault state."
            )

        # 检查 PWM 范围
        if any(

            pwm < -MOTOR_PWM_MAX or
            pwm > MOTOR_PWM_MAX

            for pwm in (m1_pwm, m2_pwm)

        ):

            raise ValueError(
                "Invalid motor PWM value."
            )

        return {

            "m1_count": m1_count,

            "m2_count": m2_count,

            "driver_enabled": bool(driver_enabled),

            "driver_fault": bool(driver_fault),

            "m1_pwm": m1_pwm,

            "m2_pwm": m2_pwm

        }


    # =====================================
    # 9. 更新 RPC 异常状态
    # =====================================

    def _mark_rpc_error(
        self,
        status,
        message,
        *,
        latency_ms=None,
        reachable=False
    ):

        """
        @description : 更新 MCU RPC 异常状态
        @param status : 新状态
        @param message : 异常描述
        @param latency_ms : RPC 调用耗时
        @param reachable : MCU 是否可达
        @return : dict，更新后的设备状态
        """

        previous = self.get_status()

        return self._save_status(

            self._create_status(

                status,

                message,

                rpc_version=previous.get("rpc_version"),

                latency_ms=latency_ms,

                reachable=reachable,

                motion_ready=False

            )

        )


    # =====================================
    # 10. 探测 MCU 通信状态
    # =====================================

    def probe(self):

        """
        @description : 检测 MCU RPC 及电机控制接口
        @return : dict，真实 MCU 通信检测结果
        """

        # 10.1 查询协议版本

        try:

            version, version_latency = self._call(
                RPC_PROTOCOL_VERSION
            )

        except TimeoutError:

            return self._save_status(

                self._create_status(

                    "disconnected",

                    "MCU RPC response timed out."

                )

            )

        except Exception:

            logger.exception(
                "MCU RPC probe failed."
            )

            return self._save_status(

                self._create_status(

                    "error",

                    "MCU RPC communication failed."

                )

            )


        # 10.2 验证协议版本

        if type(version) is not int:

            return self._save_status(

                self._create_status(

                    "error",

                    "Invalid MCU RPC version response.",

                    reachable=True,

                    latency_ms=version_latency

                )

            )

        if version != MCU_RPC_VERSION:

            return self._save_status(

                self._create_status(

                    "error",

                    "MCU RPC protocol version mismatch.",

                    rpc_version=version,

                    latency_ms=version_latency,

                    reachable=True

                )

            )


        # 10.3 检查编码器及电机 RPC 接口

        try:

            snapshot, snapshot_latency = self._call(
                RPC_ENCODER_SNAPSHOT
            )

            self._parse_encoder_snapshot(snapshot)

        except TimeoutError:

            return self._save_status(

                self._create_status(

                    "disconnected",

                    "MCU encoder snapshot timed out.",

                    rpc_version=version

                )

            )

        except Exception:

            logger.exception(
                "MCU control interface probe failed."
            )

            return self._save_status(

                self._create_status(

                    "error",

                    "MCU control interface unavailable.",

                    rpc_version=version,

                    reachable=True

                )

            )


        # 10.4 MCU 通信正常

        total_latency = round(
            version_latency + snapshot_latency,
            3
        )

        return self._save_status(

            self._create_status(

                "connected",

                "MCU RPC and motion interfaces established.",

                rpc_version=version,

                latency_ms=total_latency,

                reachable=True,

                motion_ready=True

            )

        )


    # =====================================
    # 11. 获取双轮编码器及电机状态
    # =====================================

    def get_encoder_counts(self):

        """
        @description : 获取左右轮编码器计数和驱动器状态
        @return : dict，编码器数据、电机状态及 RPC 延迟
        """

        if not self.is_ready():

            raise RuntimeError(
                "MCU is not ready."
            )

        try:

            result, latency_ms = self._call(
                RPC_ENCODER_SNAPSHOT
            )

            snapshot = self._parse_encoder_snapshot(
                result
            )

        except TimeoutError:

            self._mark_rpc_error(
                "disconnected",
                "MCU encoder RPC response timed out."
            )

            raise

        except Exception:

            self._mark_rpc_error(
                "error",
                "MCU encoder RPC communication failed.",
                reachable=True
            )

            raise

        snapshot["latency_ms"] = latency_ms

        return snapshot


    # =====================================
    # 12. 验证电机控制 RPC 返回值
    # =====================================

    def _call_motor(self, method, *args):

        """
        @description : 执行电机控制 RPC 并验证结果
        @param method : RPC 方法名称
        @param args : RPC 参数
        @return : dict，控制结果
        """

        if not self.is_ready():

            raise RuntimeError(
                "MCU is not ready."
            )

        result, latency_ms = self._call(
            method,
            *args
        )

        if type(result) is not int or result != 1:

            raise RuntimeError(
                f"MCU rejected RPC command: {method}"
            )

        return {

            "success": True,

            "latency_ms": latency_ms

        }


    # =====================================
    # 13. 使能电机驱动器
    # =====================================

    def enable_driver(self):

        """
        @description : 使能 AT8833CQ 电机驱动器
        @return : dict，执行结果
        """

        return self._call_motor(
            RPC_MOTOR_ENABLE
        )


    # =====================================
    # 14. 关闭电机驱动器
    # =====================================

    def disable_driver(self):

        """
        @description : 关闭 AT8833CQ 电机驱动器
        @return : dict，执行结果
        """

        return self._call_motor(
            RPC_MOTOR_DISABLE
        )


    # =====================================
    # 15. 设置电机 PWM
    # =====================================

    def set_motor_pwm(
        self,
        motor_id,
        pwm
    ):

        """
        @description : 设置指定电机的有符号 PWM
        @param motor_id : M1 或 M2
        @param pwm : -255～255 的 PWM 数值
        @return : dict，执行结果
        """

        if motor_id not in MOTOR_INDEX:

            raise ValueError(
                f"Invalid motor ID: {motor_id}"
            )

        if type(pwm) is not int:

            raise TypeError(
                "PWM must be an integer."
            )

        if not -MOTOR_PWM_MAX <= pwm <= MOTOR_PWM_MAX:

            raise ValueError(
                "PWM must be between -255 and 255."
            )

        motor_index = MOTOR_INDEX[motor_id]

        return self._call_motor(

            RPC_MOTOR_SET_PWM,

            motor_index,

            pwm

        )


    # =====================================
    # 16. 停止单轮电机
    # =====================================

    def stop_motor(self, motor_id):

        """
        @description : 停止指定电机
        @param motor_id : M1 或 M2
        @return : dict，执行结果
        """

        if motor_id not in MOTOR_INDEX:

            raise ValueError(
                f"Invalid motor ID: {motor_id}"
            )

        return self._call_motor(

            RPC_MOTOR_STOP,

            MOTOR_INDEX[motor_id]

        )


    # =====================================
    # 17. 停止全部电机
    # =====================================

    def stop_all_motors(self):

        """
        @description : 停止左右两个电机
        @return : dict，执行结果
        """

        return self._call_motor(
            RPC_MOTOR_STOP_ALL
        )
