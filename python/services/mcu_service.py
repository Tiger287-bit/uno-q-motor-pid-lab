"""
@description : Motor PID Lab MCU 通信服务
             : 支持 RPC V5、双轮速度闭环及死区前馈参数
"""

import logging
import math
import time

from threading import Lock


# =====================================================
# 1. RPC 协议配置
# =====================================================

MCU_RPC_VERSION = 5

RPC_TIMEOUT = 1.0

RPC_PROTOCOL_VERSION = "motor_pid_lab_protocol_version"

RPC_ENCODER_SNAPSHOT = "motor_pid_lab_get_encoder_snapshot"

RPC_MOTOR_ENABLE = "motor_pid_lab_motor_enable"

RPC_MOTOR_DISABLE = "motor_pid_lab_motor_disable"

RPC_MOTOR_SET_PWM = "motor_pid_lab_motor_set_pwm"

RPC_MOTOR_STOP = "motor_pid_lab_motor_stop"

RPC_MOTOR_STOP_ALL = "motor_pid_lab_motor_stop_all"

RPC_SPEED_SET_TARGET = "motor_pid_lab_set_speed_target"

RPC_SPEED_SET_TARGET_MMPS = (
    "motor_pid_lab_set_speed_target_mmps"
)

RPC_SPEED_SET_PID = "motor_pid_lab_set_speed_pid"

RPC_SPEED_SNAPSHOT = (
    "motor_pid_lab_get_speed_snapshot_v4"
)

RPC_DEADZONE_GET = (
    "motor_pid_lab_get_deadzone_feedforward"
)

RPC_DEADZONE_SET = (
    "motor_pid_lab_set_deadzone_feedforward"
)

RPC_KEEPALIVE = "motor_pid_lab_keepalive"


# =====================================================
# 2. 电机及 PID 参数
# =====================================================

MOTOR_INDEX = {
    "M1": 0,
    "M2": 1
}

MOTOR_PWM_MAX = 255

MOTOR_DEADZONE_MAX_PWM = 100

WHEEL_DIAMETER_MM = 65.0

RPM_TO_MMPS = math.pi * WHEEL_DIAMETER_MM / 60.0

MAX_TARGET_RPM = 120.0

MAX_TARGET_MMPS = MAX_TARGET_RPM * RPM_TO_MMPS

MAX_KP = 50.0

MAX_KI = 100.0

MAX_KD = 10.0

CONTROL_MODES = {
    0: "stop",
    1: "pwm",
    2: "pid"
}

logger = logging.getLogger(__name__)


# =====================================================
# 3. MCU 通信服务
# =====================================================

class MCUService:

    """
    @description : 管理 Linux 与 STM32U585 的 RPC 通信
    """

    def __init__(self, rpc_call=None):
        """
        @description : 初始化 MCU 通信服务
        @param rpc_call : 可选 RPC 调用函数
        """

        if rpc_call is None:
            from arduino.app_utils import Bridge
            rpc_call = Bridge.call

        if not callable(rpc_call):
            raise TypeError("RPC call must be callable.")

        self._rpc_call = rpc_call

        self._rpc_lock = Lock()

        self._status_lock = Lock()

        self._status = self._create_status(
            "disconnected",
            "MCU has not been checked yet."
        )

    # =================================================
    # 4. 状态管理
    # =================================================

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
        @description : 创建统一 MCU 状态
        @return : MCU 状态字典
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

    def _save_status(self, status):
        """
        @description : 更新 MCU 状态缓存
        @param status : MCU 状态
        @return : 更新后的状态
        """

        with self._status_lock:
            self._status = dict(status)

            return dict(self._status)

    def get_status(self):
        """
        @description : 获取当前 MCU 状态
        @return : MCU 状态字典
        """

        with self._status_lock:
            return dict(self._status)

    def is_ready(self):
        """
        @description : 检查 MCU 是否就绪
        @return : bool
        """

        status = self.get_status()

        return (
            status["status"] == "connected"
            and status["reachable"] is True
            and status["rpc_version"] == MCU_RPC_VERSION
            and status["motion_ready"] is True
        )

    def _mark_rpc_error(
        self,
        message,
        reachable=False
    ):
        """
        @description : 保存 RPC 异常状态
        """

        previous = self.get_status()

        self._save_status(
            self._create_status(
                "error" if reachable else "disconnected",
                message,
                rpc_version=previous.get("rpc_version"),
                reachable=reachable,
                motion_ready=False
            )
        )

    # =================================================
    # 5. RPC 调用
    # =================================================

    def _call(self, method, *args):
        """
        @description : 执行 Arduino Bridge RPC
        @param method : RPC 方法名称
        @param args : RPC 参数
        @return : RPC 返回值与耗时
        """

        with self._rpc_lock:

            started_at = time.perf_counter()

            result = self._rpc_call(
                method,
                *args,
                timeout=RPC_TIMEOUT
            )

            latency_ms = round(
                (time.perf_counter() - started_at) * 1000,
                3
            )

        return result, latency_ms

    def _require_ready(self):
        """
        @description : 检查 MCU 就绪状态
        """

        if not self.is_ready():
            raise RuntimeError("MCU is not ready.")

    def _call_motor(
        self,
        method,
        *args,
        require_ready=True
    ):
        """
        @description : 执行电机控制指令
        @return : 指令执行结果
        """

        if require_ready:
            self._require_ready()

        try:

            result, latency_ms = self._call(
                method,
                *args
            )

        except Exception as error:

            self._mark_rpc_error(
                f"RPC failed: {method}: {error}",
                reachable=not isinstance(error, TimeoutError)
            )

            raise

        if type(result) is not int or result != 1:

            raise RuntimeError(
                f"MCU rejected command: {method}"
            )

        return {
            "success": True,
            "latency_ms": latency_ms
        }

    # =================================================
    # 6. 参数验证
    # =================================================

    @staticmethod
    def _get_motor_index(motor_id):
        """
        @description : 获取 MCU 电机索引
        @param motor_id : M1 或 M2
        @return : 电机索引
        """

        if (
            not isinstance(motor_id, str)
            or motor_id not in MOTOR_INDEX
        ):
            raise ValueError("Invalid motor ID.")

        return MOTOR_INDEX[motor_id]

    @staticmethod
    def _validate_number(
        value,
        minimum,
        maximum,
        name
    ):
        """
        @description : 验证数值类型及范围
        @return : 验证后的浮点数
        """

        if type(value) not in (int, float):
            raise TypeError(f"{name} must be numeric.")

        value = float(value)

        if not math.isfinite(value):
            raise ValueError(f"{name} must be finite.")

        if not minimum <= value <= maximum:

            raise ValueError(
                f"{name} must be between "
                f"{minimum} and {maximum}."
            )

        return value

    @staticmethod
    def _validate_deadzone_pwm(value, name):
        """
        @description : 验证死区前馈 PWM
        @param value : 前馈 PWM
        @param name : 参数名称
        @return : 验证后的 PWM
        """

        if type(value) is not int:
            raise TypeError(
                f"{name} must be an integer."
            )

        if not 0 <= value <= MOTOR_DEADZONE_MAX_PWM:

            raise ValueError(
                f"{name} must be between "
                f"0 and {MOTOR_DEADZONE_MAX_PWM}."
            )

        return value

    # =================================================
    # 7. 编码器快照解析
    # =================================================

    def _parse_encoder_snapshot(self, result):
        """
        @description : 解析编码器与驱动器状态
        @param result : MCU 返回的 CSV 数据
        @return : 编码器状态字典
        """

        if not isinstance(result, str):
            raise TypeError("Invalid encoder snapshot.")

        parts = result.split(",")

        if len(parts) != 6:
            raise ValueError(
                "Invalid encoder snapshot length."
            )

        (
            m1_count,
            m2_count,
            driver_enabled,
            driver_fault,
            m1_pwm,
            m2_pwm
        ) = [int(value.strip()) for value in parts]

        if driver_enabled not in (0, 1):
            raise ValueError("Invalid driver enabled state.")

        if driver_fault not in (0, 1):
            raise ValueError("Invalid driver fault state.")

        if any(
            abs(pwm) > MOTOR_PWM_MAX
            for pwm in (m1_pwm, m2_pwm)
        ):
            raise ValueError("Invalid motor PWM.")

        return {
            "m1_count": m1_count,
            "m2_count": m2_count,
            "driver_enabled": bool(driver_enabled),
            "driver_fault": bool(driver_fault),
            "m1_pwm": m1_pwm,
            "m2_pwm": m2_pwm
        }

    # =================================================
    # 8. 速度快照解析
    # =================================================

    def _parse_speed_snapshot(self, result):
        """
        @description : 解析双轮 PID 原生速度状态
        @param result : 23 字段 CSV 数据
        @return : 双轮 PID 状态字典
        """

        if not isinstance(result, str):
            raise TypeError("Invalid PID snapshot.")

        parts = result.split(",")

        if len(parts) != 23:
            raise ValueError(
                "Invalid speed snapshot length."
            )

        sample_interval_ms = float(parts[0])

        if (
            not math.isfinite(sample_interval_ms)
            or sample_interval_ms < 0
        ):
            raise ValueError("Invalid PID sample interval.")

        motors = {}

        for motor_id, offset in (
            ("M1", 1),
            ("M2", 12)
        ):

            mode = int(parts[offset])

            target_mmps = float(parts[offset + 1])

            actual_mmps = float(parts[offset + 2])

            error_mmps = float(parts[offset + 3])

            target_rpm = float(parts[offset + 4])

            actual_rpm = float(parts[offset + 5])

            error_rpm = float(parts[offset + 6])

            pwm = int(parts[offset + 7])

            kp = float(parts[offset + 8])

            ki = float(parts[offset + 9])

            kd = float(parts[offset + 10])

            if mode not in CONTROL_MODES:
                raise ValueError("Invalid control mode.")

            if abs(pwm) > MOTOR_PWM_MAX:
                raise ValueError("Invalid PID PWM.")

            if not all(
                math.isfinite(value)
                for value in (
                    target_mmps,
                    actual_mmps,
                    error_mmps,
                    target_rpm,
                    actual_rpm,
                    error_rpm,
                    kp,
                    ki,
                    kd
                )
            ):
                raise ValueError("Invalid PID numeric value.")

            self._validate_number(
                target_mmps,
                -MAX_TARGET_MMPS - 0.001,
                MAX_TARGET_MMPS + 0.001,
                "target_mmps"
            )

            self._validate_number(
                target_rpm,
                -MAX_TARGET_RPM - 0.001,
                MAX_TARGET_RPM + 0.001,
                "target_rpm"
            )

            self._validate_number(kp, 0, MAX_KP, "kp")
            self._validate_number(ki, 0, MAX_KI, "ki")
            self._validate_number(kd, 0, MAX_KD, "kd")

            motors[motor_id] = {
                "mode": CONTROL_MODES[mode],

                # MCU 内部斜坡目标及速度反馈
                "target_mmps": target_mmps,
                "actual_mmps": actual_mmps,
                "error_mmps": error_mmps,

                # RPM 兼容数据
                "target_rpm": target_rpm,
                "actual_rpm": actual_rpm,
                "error_rpm": error_rpm,

                # 包含前馈的实际输出 PWM
                "pwm": pwm,

                "kp": kp,
                "ki": ki,
                "kd": kd
            }

        return {
            "sample_interval_ms": sample_interval_ms,
            "motors": motors
        }

    # =================================================
    # 9. 死区前馈快照解析
    # =================================================

    def _parse_deadzone_snapshot(self, result):
        """
        @description : 解析双轮死区前馈参数
        @param result : M1、M2 前馈 PWM 字符串
        @return : 双轮前馈参数
        """

        if not isinstance(result, str):
            raise TypeError(
                "Invalid dead-zone snapshot."
            )

        parts = result.split(",")

        if len(parts) != 2:
            raise ValueError(
                "Invalid dead-zone snapshot length."
            )

        m1_pwm = self._validate_deadzone_pwm(
            int(parts[0].strip()),
            "m1_pwm"
        )

        m2_pwm = self._validate_deadzone_pwm(
            int(parts[1].strip()),
            "m2_pwm"
        )

        return {
            "m1_pwm": m1_pwm,
            "m2_pwm": m2_pwm
        }

    # =================================================
    # 10. MCU 通信检测
    # =================================================

    def probe(self):
        """
        @description : 检测 MCU 协议和遥测接口
        @return : MCU 当前状态
        """

        version = None

        try:

            version, version_latency = self._call(
                RPC_PROTOCOL_VERSION
            )

            if type(version) is not int:
                raise ValueError("Invalid RPC version.")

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

            encoder, encoder_latency = self._call(
                RPC_ENCODER_SNAPSHOT
            )

            self._parse_encoder_snapshot(encoder)

            speed, speed_latency = self._call(
                RPC_SPEED_SNAPSHOT
            )

            self._parse_speed_snapshot(speed)

            deadzone, deadzone_latency = self._call(
                RPC_DEADZONE_GET
            )

            self._parse_deadzone_snapshot(deadzone)

            return self._save_status(
                self._create_status(
                    "connected",
                    "MCU RPC V5 speed and feedforward interfaces ready.",
                    rpc_version=version,
                    latency_ms=round(
                        version_latency
                        + encoder_latency
                        + speed_latency
                        + deadzone_latency,
                        3
                    ),
                    reachable=True,
                    motion_ready=True
                )
            )

        except TimeoutError:

            return self._save_status(
                self._create_status(
                    "disconnected",
                    "MCU RPC response timed out.",
                    rpc_version=version
                )
            )

        except Exception as error:

            logger.warning(
                "MCU probe failed: %s",
                error
            )

            return self._save_status(
                self._create_status(
                    "error",
                    str(error),
                    rpc_version=version,
                    reachable=type(version) is int
                )
            )

    # =================================================
    # 11. 实时数据读取
    # =================================================

    def get_encoder_counts(self):
        """
        @description : 获取双轮编码器状态
        @return : 编码器快照
        """

        self._require_ready()

        try:

            result, latency_ms = self._call(
                RPC_ENCODER_SNAPSHOT
            )

            snapshot = self._parse_encoder_snapshot(result)

            snapshot["latency_ms"] = latency_ms

            return snapshot

        except Exception as error:

            self._mark_rpc_error(
                f"Encoder telemetry failed: {error}",
                reachable=not isinstance(error, TimeoutError)
            )

            raise

    def get_speed_snapshot(self):
        """
        @description : 获取双轮速度 PID 状态
        @return : PID 快照
        """

        self._require_ready()

        try:

            result, latency_ms = self._call(
                RPC_SPEED_SNAPSHOT
            )

            snapshot = self._parse_speed_snapshot(result)

            snapshot["latency_ms"] = latency_ms

            return snapshot

        except Exception as error:

            self._mark_rpc_error(
                f"PID telemetry failed: {error}",
                reachable=not isinstance(error, TimeoutError)
            )

            raise

    # =================================================
    # 12. 驱动器控制
    # =================================================

    def enable_driver(self):
        """
        @description : 使能电机驱动器
        @return : 执行结果
        """

        return self._call_motor(RPC_MOTOR_ENABLE)

    def disable_driver(self):
        """
        @description : 停止电机并关闭驱动器
        @return : 执行结果
        """

        return self._call_motor(
            RPC_MOTOR_DISABLE,
            require_ready=False
        )

    def keepalive(self):
        """
        @description : 更新 MCU 控制心跳
        @return : 执行结果
        """

        return self._call_motor(RPC_KEEPALIVE)

    # =================================================
    # 13. 开环 PWM 控制
    # =================================================

    def set_motor_pwm(self, motor_id, pwm):
        """
        @description : 设置指定电机开环 PWM
        @param motor_id : M1 或 M2
        @param pwm : 有符号 PWM
        @return : 执行结果
        """

        motor = self._get_motor_index(motor_id)

        if type(pwm) is not int:
            raise TypeError("PWM must be an integer.")

        if not -MOTOR_PWM_MAX <= pwm <= MOTOR_PWM_MAX:
            raise ValueError("PWM out of range.")

        return self._call_motor(
            RPC_MOTOR_SET_PWM,
            motor,
            pwm
        )

    # =================================================
    # 14. 速度闭环控制
    # =================================================

    def set_speed_target_mmps(
        self,
        motor_id,
        target_mmps
    ):
        """
        @description : 设置指定电机目标线速度
        @param motor_id : M1 或 M2
        @param target_mmps : 目标速度，单位 mm/s
        @return : 执行结果
        """

        motor = self._get_motor_index(motor_id)

        target_mmps = self._validate_number(
            target_mmps,
            -MAX_TARGET_MMPS,
            MAX_TARGET_MMPS,
            "target_mmps"
        )

        return self._call_motor(
            RPC_SPEED_SET_TARGET_MMPS,
            motor,
            target_mmps
        )

    def set_speed_target(
        self,
        motor_id,
        target_rpm
    ):
        """
        @description : 设置目标转速，兼容 RPM 接口
        @param motor_id : M1 或 M2
        @param target_rpm : 目标转速
        @return : 执行结果
        """

        motor = self._get_motor_index(motor_id)

        target_rpm = self._validate_number(
            target_rpm,
            -MAX_TARGET_RPM,
            MAX_TARGET_RPM,
            "target_rpm"
        )

        return self._call_motor(
            RPC_SPEED_SET_TARGET,
            motor,
            target_rpm
        )

    def set_speed_pid(
        self,
        motor_id,
        kp,
        ki,
        kd
    ):
        """
        @description : 更新指定电机 PID 参数
        @param motor_id : M1 或 M2
        @param kp : 比例系数
        @param ki : 积分系数
        @param kd : 微分系数
        @return : 执行结果
        """

        motor = self._get_motor_index(motor_id)

        kp = self._validate_number(kp, 0, MAX_KP, "kp")

        ki = self._validate_number(ki, 0, MAX_KI, "ki")

        kd = self._validate_number(kd, 0, MAX_KD, "kd")

        return self._call_motor(
            RPC_SPEED_SET_PID,
            motor,
            kp,
            ki,
            kd
        )

    # =================================================
    # 15. 死区前馈参数
    # =================================================

    def get_deadzone_feedforward(self):
        """
        @description : 获取 MCU 当前双轮死区前馈参数
        @return : 双轮前馈参数及 RPC 延迟
        """

        self._require_ready()

        try:

            result, latency_ms = self._call(
                RPC_DEADZONE_GET
            )

            snapshot = self._parse_deadzone_snapshot(
                result
            )

            snapshot["latency_ms"] = latency_ms

            return snapshot

        except Exception as error:

            self._mark_rpc_error(
                f"Feedforward read failed: {error}",
                reachable=not isinstance(error, TimeoutError)
            )

            raise

    def set_deadzone_feedforward(
        self,
        m1_pwm,
        m2_pwm
    ):
        """
        @description : 设置双轮死区前馈并读取确认
        @param m1_pwm : M1 右轮前馈 PWM
        @param m2_pwm : M2 左轮前馈 PWM
        @return : MCU 实际前馈参数
        """

        m1_pwm = self._validate_deadzone_pwm(
            m1_pwm,
            "m1_pwm"
        )

        m2_pwm = self._validate_deadzone_pwm(
            m2_pwm,
            "m2_pwm"
        )

        result = self._call_motor(
            RPC_DEADZONE_SET,
            m1_pwm,
            m2_pwm
        )

        # 重新读取 MCU，确认参数实际生效
        snapshot = self.get_deadzone_feedforward()

        if (
            snapshot["m1_pwm"] != m1_pwm
            or snapshot["m2_pwm"] != m2_pwm
        ):
            raise RuntimeError(
                "Feedforward readback mismatch."
            )

        return {
            **snapshot,
            "success": True,
            "latency_ms": round(
                result["latency_ms"]
                + snapshot["latency_ms"],
                3
            )
        }

    # =================================================
    # 16. 电机停止
    # =================================================

    def stop_motor(self, motor_id):
        """
        @description : 停止指定电机
        @param motor_id : M1 或 M2
        @return : 执行结果
        """

        return self._call_motor(
            RPC_MOTOR_STOP,
            self._get_motor_index(motor_id),
            require_ready=False
        )

    def stop_all_motors(self):
        """
        @description : 停止全部电机
        @return : 执行结果
        """

        return self._call_motor(
            RPC_MOTOR_STOP_ALL,
            require_ready=False
        )