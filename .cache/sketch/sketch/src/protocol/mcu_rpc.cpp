#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/protocol/mcu_rpc.cpp"
#include "mcu_rpc.h"

#include <Arduino_RouterBridge.h>
#include <Arduino_RPClite.h>

#include "../config.h"

#include "../bsp/bsp_motor.h"
#include "../bsp/bsp_encoder.h"

#include "../app/app_speed_pid.h"

// =====================================================
// 1. RPC 方法名称
// =====================================================

namespace
{

constexpr char RPC_PROTOCOL_VERSION[] =
    "motor_pid_lab_protocol_version";

constexpr char RPC_ENCODER_SNAPSHOT[] =
    "motor_pid_lab_get_encoder_snapshot";

constexpr char RPC_ENCODER_COUNTS[] =
    "motor_pid_lab_get_encoder_counts";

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

constexpr char RPC_SPEED_SET_PID[] =
    "motor_pid_lab_set_speed_pid";

constexpr char RPC_SPEED_SNAPSHOT[] =
    "motor_pid_lab_get_speed_snapshot";


bool rpcInitialized = false;

}


// =====================================================
// 2. 协议版本
// =====================================================

/*
 * @description         : 获取 MCU RPC 协议版本
 * @return              : 当前协议版本
 */
static uint32_t rpcGetProtocolVersion()
{
    return MCU_RPC_VERSION;
}


// =====================================================
// 3. 编码器计数查询
// =====================================================

/*
 * @description         : 获取双轮编码器计数
 * @return              : [ready, m1_count, m2_count]
 */
static MsgPack::arr_t<int32_t> rpcGetEncoderCounts()
{
    int32_t m1Count = 0;
    int32_t m2Count = 0;

    bool ready = bspEncoderGetCounts(
        m1Count,
        m2Count
    );

    MsgPack::arr_t<int32_t> result;

    result.push_back(ready ? 1 : 0);
    result.push_back(m1Count);
    result.push_back(m2Count);

    return result;
}


// =====================================================
// 4. 电机状态查询
// =====================================================

/*
 * @description         : 获取驱动器及双轮 PWM 状态
 * @return              : [enabled, fault, m1_pwm, m2_pwm]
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


// =====================================================
// 5. 编码器及驱动器完整状态
// =====================================================

/*
 * @description         : 获取编码器和电机状态
 * @return              : CSV 字符串
 *
 * 格式：
 * M1_COUNT,M2_COUNT,
 * DRIVER_ENABLED,DRIVER_FAULT,
 * M1_PWM,M2_PWM
 */
static String rpcGetEncoderSnapshot()
{
    int32_t m1Count = 0;
    int32_t m2Count = 0;

    bspEncoderGetCounts(
        m1Count,
        m2Count
    );

    MotorSpeedState m1State = {};
    MotorSpeedState m2State = {};

    appSpeedPidGetState(0, m1State);
    appSpeedPidGetState(1, m2State);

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

    payload += String(
        static_cast<int>(m1State.pwm)
    );

    payload += ",";

    payload += String(
        static_cast<int>(m2State.pwm)
    );

    return payload;
}


// =====================================================
// 6. 驱动器使能
// =====================================================

/*
 * @description         : 使能 AT8833CQ
 * @return              : 1 表示成功，0 表示失败
 */
static uint8_t rpcMotorEnable()
{
    appSpeedPidStopAll();

    if (!bspMotorEnable())
    {
        return 0;
    }

    return 1;
}


// =====================================================
// 7. 驱动器关闭
// =====================================================

/*
 * @description         : 停止双轮并关闭驱动器
 * @return              : 1 表示执行完成
 */
static uint8_t rpcMotorDisable()
{
    appSpeedPidStopAll();

    bspMotorDisable();

    return 1;
}


// =====================================================
// 8. 开环 PWM 控制
// =====================================================

/*
 * @description         : 设置单轮开环 PWM
 * @param motor         : 0 为 M1，1 为 M2
 * @param pwm           : 有符号 PWM
 * @return              : 1 表示成功，0 表示失败
 */
static uint8_t rpcMotorSetPWM(
    uint8_t motor,
    int16_t pwm
)
{
    if (motor >= MOTOR_COUNT)
    {
        return 0;
    }

    if (
        pwm < -MOTOR_PWM_MAX ||
        pwm > MOTOR_PWM_MAX
    )
    {
        return 0;
    }

    return appSpeedPidSetOpenLoopPWM(
        motor,
        pwm
    ) ? 1 : 0;
}


// =====================================================
// 9. 单轮停止
// =====================================================

/*
 * @description         : 停止指定电机
 * @param motor         : 电机编号
 * @return              : 1 表示执行成功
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


// =====================================================
// 10. 双轮停止
// =====================================================

/*
 * @description         : 停止左右两个电机
 * @return              : 1 表示执行成功
 */
static uint8_t rpcMotorStopAll()
{
    appSpeedPidStopAll();

    return 1;
}


// =====================================================
// 11. 设置目标转速
// =====================================================

/*
 * @description         : 设置指定电机闭环目标转速
 * @param motor         : 0 为 M1，1 为 M2
 * @param targetRpm     : 目标转速，单位 RPM
 * @return              : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetSpeedTarget(
    uint8_t motor,
    float targetRpm
)
{
    return appSpeedPidSetTargetRPM(
        motor,
        targetRpm
    ) ? 1 : 0;
}


// =====================================================
// 12. 设置 PID 参数
// =====================================================

/*
 * @description         : 设置指定电机 PID 参数
 * @param motor         : 电机编号
 * @param kp            : 比例系数
 * @param ki            : 积分系数
 * @param kd            : 微分系数
 * @return              : 1 表示成功，0 表示失败
 */
static uint8_t rpcSetSpeedPID(
    uint8_t motor,
    float kp,
    float ki,
    float kd
)
{
    return appSpeedPidSetGains(
        motor,
        kp,
        ki,
        kd
    ) ? 1 : 0;
}


// =====================================================
// 13. 获取 PID 遥测
// =====================================================

/*
 * @description         : 获取双轮 PID 实时状态
 * @return              : CSV 字符串
 */
static String rpcGetSpeedSnapshot()
{
    return appSpeedPidGetSnapshot();
}


// =====================================================
// 14. 初始化 Router Bridge
// =====================================================

/*
 * @description         : 注册全部 MCU RPC 方法
 *                      : 所有硬件接口使用官方 provide_safe
 * @return              : true 表示全部注册成功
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

    // 协议版本
    registered &=
        Bridge.provide_safe(
            RPC_PROTOCOL_VERSION,
            rpcGetProtocolVersion
        );

    // 编码器接口
    registered &=
        Bridge.provide_safe(
            RPC_ENCODER_COUNTS,
            rpcGetEncoderCounts
        );

    registered &=
        Bridge.provide_safe(
            RPC_ENCODER_SNAPSHOT,
            rpcGetEncoderSnapshot
        );

    // 电机状态
    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_STATE,
            rpcGetMotorState
        );

    // 电机控制
    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_ENABLE,
            rpcMotorEnable
        );

    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_DISABLE,
            rpcMotorDisable
        );

    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_SET_PWM,
            rpcMotorSetPWM
        );

    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_STOP,
            rpcMotorStop
        );

    registered &=
        Bridge.provide_safe(
            RPC_MOTOR_STOP_ALL,
            rpcMotorStopAll
        );

    // 速度 PID
    registered &=
        Bridge.provide_safe(
            RPC_SPEED_SET_TARGET,
            rpcSetSpeedTarget
        );

    registered &=
        Bridge.provide_safe(
            RPC_SPEED_SET_PID,
            rpcSetSpeedPID
        );

    registered &=
        Bridge.provide_safe(
            RPC_SPEED_SNAPSHOT,
            rpcGetSpeedSnapshot
        );

    rpcInitialized = registered;

    return rpcInitialized;
}


// =====================================================
// 15. MCU 本地安全检查
// =====================================================

/*
 * @description         : 检测 AT8833CQ 硬件故障
 *                      : 故障时停止双轮并关闭驱动器
 * @return              : void，无返回值
 */
void mcuRpcUpdate()
{
    if (!rpcInitialized)
    {
        return;
    }

    if (!bspMotorIsEnabled())
    {
        return;
    }

    if (bspMotorFaultActive())
    {
        appSpeedPidStopAll();

        bspMotorDisable();
    }
}