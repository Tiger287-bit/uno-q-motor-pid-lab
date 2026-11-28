#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/protocol/mcu_rpc.cpp"
#include "mcu_rpc.h"

#include <Arduino_RouterBridge.h>
#include <Arduino_RPClite.h>
#include <math.h>

#include "../config.h"
#include "../bsp/bsp_motor.h"
#include "../bsp/bsp_encoder.h"
#include "../app/app_speed_pid.h"

// =====================================================
// 1. RPC 方法及运行状态
// =====================================================

namespace
{

constexpr char RPC_PROTOCOL_VERSION[] =
    "motor_pid_lab_protocol_version";

constexpr char RPC_ENCODER_COUNTS[] =
    "motor_pid_lab_get_encoder_counts";

constexpr char RPC_ENCODER_SNAPSHOT[] =
    "motor_pid_lab_get_encoder_snapshot";

constexpr char RPC_MOTOR_STATE[] =
    "motor_pid_lab_motor_state";

constexpr char RPC_MOTOR_ENABLE[] =
    "motor_pid_lab_motor_enable";

constexpr char RPC_MOTOR_DISABLE[] =
    "motor_pid_lab_motor_disable";

constexpr char RPC_MOTOR_SET_PWM[] =
    "motor_pid_lab_motor_set_pwm";

constexpr char RPC_MOTOR_STOP[] =
    "motor_pid_lab_motor_stop";

constexpr char RPC_MOTOR_STOP_ALL[] =
    "motor_pid_lab_motor_stop_all";

constexpr char RPC_SPEED_SET_TARGET[] =
    "motor_pid_lab_set_speed_target";

constexpr char RPC_SPEED_SET_TARGET_MMPS[] =
    "motor_pid_lab_set_speed_target_mmps";

constexpr char RPC_SPEED_SET_PID[] =
    "motor_pid_lab_set_speed_pid";

// 保留 V4 快照名称及 23 字段格式
constexpr char RPC_SPEED_SNAPSHOT[] =
    "motor_pid_lab_get_speed_snapshot_v4";

// 死区前馈接口
constexpr char RPC_DEADZONE_GET[] =
    "motor_pid_lab_get_deadzone_feedforward";

constexpr char RPC_DEADZONE_SET[] =
    "motor_pid_lab_set_deadzone_feedforward";

constexpr char RPC_KEEPALIVE[] =
    "motor_pid_lab_keepalive";

bool rpcInitialized = false;

bool controlActive = false;

uint32_t lastHeartbeatTime = 0;

}

// =====================================================
// 2. 安全控制
// =====================================================

/*
 * @description : 停止双轮并关闭驱动器
 */
static void emergencyStop()
{
    controlActive = false;

    appSpeedPidStopAll();

    bspMotorDisable();
}

/*
 * @description : 检查当前运动控制是否有效
 * @return      : true 表示允许运动
 */
static bool motionAllowed()
{
    if (
        !rpcInitialized ||
        !appSpeedPidIsReady() ||
        !controlActive ||
        !bspMotorIsEnabled()
    )
    {
        return false;
    }

    if (bspMotorFaultActive())
    {
        emergencyStop();

        return false;
    }

    const uint32_t elapsed =
        millis() - lastHeartbeatTime;

    if (elapsed >= MCU_CONTROL_TIMEOUT_MS)
    {
        emergencyStop();

        return false;
    }

    return true;
}

// =====================================================
// 3. 协议版本
// =====================================================

/*
 * @description : 获取 MCU RPC 协议版本
 * @return      : 当前协议版本
 */
static uint32_t rpcGetProtocolVersion()
{
    return MCU_RPC_VERSION;
}

// =====================================================
// 4. 编码器及电机状态
// =====================================================

/*
 * @description : 获取双轮累计编码器计数
 * @return      : ready、M1、M2
 */
static MsgPack::arr_t<int32_t> rpcGetEncoderCounts()
{
    int32_t m1Count = 0;
    int32_t m2Count = 0;

    const bool ready =
        bspEncoderGetCounts(m1Count, m2Count);

    MsgPack::arr_t<int32_t> result;

    result.push_back(ready ? 1 : 0);
    result.push_back(m1Count);
    result.push_back(m2Count);

    return result;
}

/*
 * @description : 获取驱动器及双轮 PWM 状态
 * @return      : enabled、fault、M1 PWM、M2 PWM
 */
static MsgPack::arr_t<int32_t> rpcGetMotorState()
{
    MotorSpeedState m1State = {};
    MotorSpeedState m2State = {};

    appSpeedPidGetState(0, m1State);
    appSpeedPidGetState(1, m2State);

    MsgPack::arr_t<int32_t> result;

    result.push_back(
        bspMotorIsEnabled() ? 1 : 0
    );

    result.push_back(
        bspMotorFaultActive() ? 1 : 0
    );

    result.push_back(m1State.pwm);
    result.push_back(m2State.pwm);

    return result;
}

/*
 * @description : 获取编码器及驱动器完整状态
 * @return      : 6 字段 CSV 字符串
 */
static String rpcGetEncoderSnapshot()
{
    int32_t m1Count = 0;
    int32_t m2Count = 0;

    if (!bspEncoderGetCounts(m1Count, m2Count))
    {
        return "";
    }

    MotorSpeedState m1State = {};
    MotorSpeedState m2State = {};

    if (
        !appSpeedPidGetState(0, m1State) ||
        !appSpeedPidGetState(1, m2State)
    )
    {
        return "";
    }

    String payload;

    payload.reserve(96);

    payload += String(static_cast<long>(m1Count));

    payload += ",";
    payload += String(static_cast<long>(m2Count));

    payload += ",";
    payload += String(
        static_cast<int>(bspMotorIsEnabled())
    );

    payload += ",";
    payload += String(
        static_cast<int>(bspMotorFaultActive())
    );

    payload += ",";
    payload += String(m1State.pwm);

    payload += ",";
    payload += String(m2State.pwm);

    return payload;
}

// =====================================================
// 5. 驱动器控制
// =====================================================

/*
 * @description : 使能驱动器并启动心跳保护
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcMotorEnable()
{
    if (
        !rpcInitialized ||
        !appSpeedPidIsReady()
    )
    {
        return 0;
    }

    controlActive = false;

    appSpeedPidStopAll();

    if (!bspMotorEnable())
    {
        return 0;
    }

    lastHeartbeatTime = millis();

    controlActive = true;

    return 1;
}

/*
 * @description : 关闭驱动器
 * @return      : 1 表示成功
 */
static uint8_t rpcMotorDisable()
{
    emergencyStop();

    return 1;
}

// =====================================================
// 6. 控制心跳
// =====================================================

/*
 * @description : 刷新运动控制心跳
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcKeepalive()
{
    if (!motionAllowed())
    {
        return 0;
    }

    lastHeartbeatTime = millis();

    return 1;
}

// =====================================================
// 7. 开环 PWM 控制
// =====================================================

/*
 * @description : 设置指定电机开环 PWM
 * @param motor : 电机编号
 * @param pwm   : 有符号 PWM
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcMotorSetPWM(
    uint8_t motor,
    int16_t pwm
)
{
    if (
        motor >= MOTOR_COUNT ||
        pwm < -MOTOR_PWM_MAX ||
        pwm > MOTOR_PWM_MAX
    )
    {
        return 0;
    }

    if (pwm == 0)
    {
        appSpeedPidStop(motor);

        return 1;
    }

    if (!motionAllowed())
    {
        return 0;
    }

    return appSpeedPidSetOpenLoopPWM(
        motor,
        pwm
    ) ? 1 : 0;
}

// =====================================================
// 8. 电机停止
// =====================================================

/*
 * @description : 停止指定电机
 * @param motor : 电机编号
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcMotorStop(uint8_t motor)
{
    if (motor >= MOTOR_COUNT)
    {
        return 0;
    }

    appSpeedPidStop(motor);

    return 1;
}

/*
 * @description : 停止全部电机
 * @return      : 1 表示成功
 */
static uint8_t rpcMotorStopAll()
{
    appSpeedPidStopAll();

    return 1;
}

// =====================================================
// 9. 速度闭环控制
// =====================================================

/*
 * @description : 设置目标线速度
 * @param motor      : 电机编号
 * @param targetMmps : 目标速度，单位 mm/s
 * @return           : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetSpeedTargetMMPS(
    uint8_t motor,
    float targetMmps
)
{
    if (
        motor >= MOTOR_COUNT ||
        !isfinite(targetMmps) ||
        fabsf(targetMmps) > SPEED_PID_MAX_TARGET_MMPS
    )
    {
        return 0;
    }

    if (fabsf(targetMmps) < 0.001f)
    {
        appSpeedPidStop(motor);

        return 1;
    }

    if (!motionAllowed())
    {
        return 0;
    }

    return appSpeedPidSetTargetMMPS(
        motor,
        targetMmps
    ) ? 1 : 0;
}

/*
 * @description : 设置目标转速，兼容 RPM 接口
 * @param motor     : 电机编号
 * @param targetRpm : 目标转速
 * @return          : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetSpeedTarget(
    uint8_t motor,
    float targetRpm
)
{
    if (
        !isfinite(targetRpm) ||
        fabsf(targetRpm) > SPEED_PID_MAX_TARGET_RPM
    )
    {
        return 0;
    }

    return rpcSetSpeedTargetMMPS(
        motor,
        targetRpm * RPM_TO_MMPS
    );
}

/*
 * @description : 设置指定电机 PID 参数
 * @param motor : 电机编号
 * @param kp    : 比例系数
 * @param ki    : 积分系数
 * @param kd    : 微分系数
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetSpeedPID(
    uint8_t motor,
    float kp,
    float ki,
    float kd
)
{
    if (
        !rpcInitialized ||
        !appSpeedPidIsReady()
    )
    {
        return 0;
    }

    return appSpeedPidSetGains(
        motor,
        kp,
        ki,
        kd
    ) ? 1 : 0;
}

/*
 * @description : 获取双轮速度状态
 * @return      : 23 字段 CSV 快照
 */
static String rpcGetSpeedSnapshot()
{
    if (!appSpeedPidIsReady())
    {
        return "";
    }

    return appSpeedPidGetSnapshot();
}

// =====================================================
// 10. 死区前馈参数
// =====================================================

/*
 * @description : 获取双轮死区前馈参数
 * @return      : M1、M2 前馈 PWM 的 CSV 字符串
 */
static String rpcGetDeadzoneFeedforward()
{
    if (
        !rpcInitialized ||
        !appSpeedPidIsReady()
    )
    {
        return "";
    }

    String payload;

    payload.reserve(16);

    payload += String(
        bspMotorGetDeadzonePWM(0)
    );

    payload += ",";

    payload += String(
        bspMotorGetDeadzonePWM(1)
    );

    return payload;
}

/*
 * @description : 设置双轮死区前馈参数
 * @param m1PWM : M1 右轮前馈 PWM
 * @param m2PWM : M2 左轮前馈 PWM
 * @return      : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetDeadzoneFeedforward(
    int16_t m1PWM,
    int16_t m2PWM
)
{
    if (
        !rpcInitialized ||
        !appSpeedPidIsReady() ||
        bspMotorIsEnabled()
    )
    {
        return 0;
    }

    return bspMotorSetDeadzonePWM(
        m1PWM,
        m2PWM
    ) ? 1 : 0;
}

// =====================================================
// 11. 初始化 Router Bridge
// =====================================================

/*
 * @description : 注册全部 RPC 方法
 * @return      : true 表示注册成功
 */
bool mcuRpcInit()
{
    if (rpcInitialized)
    {
        return true;
    }

    if (!Bridge.begin())
    {
        return false;
    }

    bool registered = true;

    registered &= Bridge.provide_safe(
        RPC_PROTOCOL_VERSION,
        rpcGetProtocolVersion
    );

    registered &= Bridge.provide_safe(
        RPC_ENCODER_COUNTS,
        rpcGetEncoderCounts
    );

    registered &= Bridge.provide_safe(
        RPC_ENCODER_SNAPSHOT,
        rpcGetEncoderSnapshot
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_STATE,
        rpcGetMotorState
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_ENABLE,
        rpcMotorEnable
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_DISABLE,
        rpcMotorDisable
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_SET_PWM,
        rpcMotorSetPWM
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_STOP,
        rpcMotorStop
    );

    registered &= Bridge.provide_safe(
        RPC_MOTOR_STOP_ALL,
        rpcMotorStopAll
    );

    registered &= Bridge.provide_safe(
        RPC_SPEED_SET_TARGET,
        rpcSetSpeedTarget
    );

    registered &= Bridge.provide_safe(
        RPC_SPEED_SET_TARGET_MMPS,
        rpcSetSpeedTargetMMPS
    );

    registered &= Bridge.provide_safe(
        RPC_SPEED_SET_PID,
        rpcSetSpeedPID
    );

    registered &= Bridge.provide_safe(
        RPC_SPEED_SNAPSHOT,
        rpcGetSpeedSnapshot
    );

    registered &= Bridge.provide_safe(
        RPC_DEADZONE_GET,
        rpcGetDeadzoneFeedforward
    );

    registered &= Bridge.provide_safe(
        RPC_DEADZONE_SET,
        rpcSetDeadzoneFeedforward
    );

    registered &= Bridge.provide_safe(
        RPC_KEEPALIVE,
        rpcKeepalive
    );

    rpcInitialized = registered;

    if (!rpcInitialized)
    {
        emergencyStop();
    }

    return rpcInitialized;
}

// =====================================================
// 12. MCU 本地安全检查
// =====================================================

/*
 * @description : 检查控制超时及驱动器故障
 */
void mcuRpcUpdate()
{
    if (!bspMotorIsEnabled())
    {
        controlActive = false;

        return;
    }

    if (!motionAllowed())
    {
        emergencyStop();
    }
}