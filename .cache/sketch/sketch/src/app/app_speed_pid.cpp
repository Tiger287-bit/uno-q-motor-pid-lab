#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/app/app_speed_pid.cpp"
#include "app_speed_pid.h"

#include "../config.h"
#include "../bsp/bsp_motor.h"
#include "../bsp/bsp_encoder.h"

#include <math.h>

// =====================================================
// 1. 内部状态
// =====================================================

namespace
{

struct MotorPidInternal
{
    MotorSpeedState state;

    float integral;

    float previousActualRpm;

    float filteredDerivative;
};

MotorPidInternal motorPid[MOTOR_COUNT];

int32_t previousEncoderCount[MOTOR_COUNT] = {0, 0};

uint32_t lastUpdateTime = 0;

float lastSampleIntervalMs = 0.0f;

bool initialized = false;


// =====================================================
// 2. 数值限幅
// =====================================================

/*
 * @description         : 对浮点数进行范围限制
 * @param value         : 输入数值
 * @param minimum       : 最小值
 * @param maximum       : 最大值
 * @return              : 限幅后的数值
 */
float clampFloat(
    float value,
    float minimum,
    float maximum
)
{
    if (value < minimum)
    {
        return minimum;
    }

    if (value > maximum)
    {
        return maximum;
    }

    return value;
}


// =====================================================
// 3. 清除 PID 内部状态
// =====================================================

/*
 * @description         : 清除指定电机 PID 积分及微分状态
 * @param motor         : 电机编号
 * @return              : void，无返回值
 */
void resetController(uint8_t motor)
{
    if (motor >= MOTOR_COUNT)
    {
        return;
    }

    motorPid[motor].integral = 0.0f;

    motorPid[motor].previousActualRpm =
        motorPid[motor].state.actualRpm;

    motorPid[motor].filteredDerivative = 0.0f;
}

}


// =====================================================
// 4. 初始化 PID
// =====================================================

/*
 * @description         : 初始化双轮速度 PID 控制模块
 * @return              : true 表示初始化成功
 */
bool appSpeedPidInit()
{
    int32_t m1Count = 0;
    int32_t m2Count = 0;

    if (!bspEncoderGetCounts(m1Count, m2Count))
    {
        return false;
    }

    previousEncoderCount[0] = m1Count;
    previousEncoderCount[1] = m2Count;

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        motorPid[i].state.mode =
            SpeedControlMode::STOP;

        motorPid[i].state.targetRpm = 0.0f;
        motorPid[i].state.actualRpm = 0.0f;
        motorPid[i].state.errorRpm = 0.0f;

        motorPid[i].state.pwm = 0;

        motorPid[i].state.kp =
            SPEED_PID_DEFAULT_KP;

        motorPid[i].state.ki =
            SPEED_PID_DEFAULT_KI;

        motorPid[i].state.kd =
            SPEED_PID_DEFAULT_KD;

        resetController(i);
    }

    lastUpdateTime = micros();

    lastSampleIntervalMs = 0.0f;

    initialized = true;

    return true;
}


// =====================================================
// 5. 设置目标速度
// =====================================================

/*
 * @description         : 设置指定电机目标转速
 * @param motor         : 0 为 M1，1 为 M2
 * @param targetRpm     : 目标转速，单位 RPM
 * @return              : true 表示设置成功
 */
bool appSpeedPidSetTargetRPM(
    uint8_t motor,
    float targetRpm
)
{
    if (!initialized || motor >= MOTOR_COUNT)
    {
        return false;
    }

    if (!isfinite(targetRpm))
    {
        return false;
    }

    if (
        fabsf(targetRpm) >
        SPEED_PID_MAX_TARGET_RPM
    )
    {
        return false;
    }

    // 设置目标速度前必须先使能驱动器
    if (!bspMotorIsEnabled())
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.mode = SpeedControlMode::PID;

    pid.state.targetRpm = targetRpm;

    pid.state.errorRpm =
        targetRpm - pid.state.actualRpm;

    // 切换模式时先清除历史积分
    resetController(motor);

    // 清除此前的开环 PWM
    pid.state.pwm = 0;

    bspMotorSetPWM(motor, 0);

    return true;
}


// =====================================================
// 6. 设置 PID 参数
// =====================================================

/*
 * @description         : 设置指定电机 PID 参数
 * @param motor         : 电机编号
 * @param kp            : 比例系数
 * @param ki            : 积分系数
 * @param kd            : 微分系数
 * @return              : true 表示设置成功
 */
bool appSpeedPidSetGains(
    uint8_t motor,
    float kp,
    float ki,
    float kd
)
{
    if (!initialized || motor >= MOTOR_COUNT)
    {
        return false;
    }

    if (
        !isfinite(kp) ||
        !isfinite(ki) ||
        !isfinite(kd)
    )
    {
        return false;
    }

    if (
        kp < 0.0f ||
        kp > SPEED_PID_MAX_KP ||
        ki < 0.0f ||
        ki > SPEED_PID_MAX_KI ||
        kd < 0.0f ||
        kd > SPEED_PID_MAX_KD
    )
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.kp = kp;
    pid.state.ki = ki;
    pid.state.kd = kd;

    resetController(motor);

    return true;
}


// =====================================================
// 7. 开环 PWM 模式
// =====================================================

/*
 * @description         : 设置指定电机开环 PWM
 * @param motor         : 电机编号
 * @param pwm           : 有符号 PWM
 * @return              : true 表示设置成功
 */
bool appSpeedPidSetOpenLoopPWM(
    uint8_t motor,
    int16_t pwm
)
{
    if (!initialized || motor >= MOTOR_COUNT)
    {
        return false;
    }

    if (
        pwm < -MOTOR_PWM_MAX ||
        pwm > MOTOR_PWM_MAX
    )
    {
        return false;
    }

    if (pwm != 0 && !bspMotorIsEnabled())
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.mode = SpeedControlMode::PWM;

    pid.state.targetRpm = 0.0f;
    pid.state.errorRpm = 0.0f;

    resetController(motor);

    pid.state.pwm = pwm;

    bspMotorSetPWM(motor, pwm);

    return true;
}


// =====================================================
// 8. 停止单轮
// =====================================================

/*
 * @description         : 停止指定电机并清除 PID 状态
 * @param motor         : 电机编号
 * @return              : void，无返回值
 */
void appSpeedPidStop(uint8_t motor)
{
    if (motor >= MOTOR_COUNT)
    {
        return;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.mode = SpeedControlMode::STOP;

    pid.state.targetRpm = 0.0f;
    pid.state.errorRpm = 0.0f;
    pid.state.pwm = 0;

    resetController(motor);

    bspMotorSetPWM(motor, 0);
}


// =====================================================
// 9. 停止双轮
// =====================================================

/*
 * @description         : 停止左右两个电机
 * @return              : void，无返回值
 */
void appSpeedPidStopAll()
{
    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        appSpeedPidStop(i);
    }
}


// =====================================================
// 10. PID 实时计算
// =====================================================

/*
 * @description         : 更新双轮实际转速并执行 PID 控制
 * @return              : void，无返回值
 */
void appSpeedPidUpdate()
{
    if (!initialized)
    {
        return;
    }

    uint32_t currentTime = micros();

    uint32_t elapsedUs =
        currentTime - lastUpdateTime;

    // 按固定控制周期执行
    if (elapsedUs < SPEED_PID_INTERVAL_US)
    {
        return;
    }

    float dt = elapsedUs / 1000000.0f;

    if (dt <= 0.0f)
    {
        return;
    }

    lastUpdateTime = currentTime;

    lastSampleIntervalMs = dt * 1000.0f;

    // 原子读取双轮编码器
    int32_t currentCount[MOTOR_COUNT];

    if (
        !bspEncoderGetCounts(
            currentCount[0],
            currentCount[1]
        )
    )
    {
        appSpeedPidStopAll();
        return;
    }

    // 分别计算左右轮
    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        MotorPidInternal &pid = motorPid[i];

        // 获取本次编码器增量
        int32_t deltaCount =
            currentCount[i] -
            previousEncoderCount[i];

        previousEncoderCount[i] =
            currentCount[i];

        // 计算实际转速
        float actualRpm =
            static_cast<float>(deltaCount) *
            60.0f /
            (static_cast<float>(ENCODER_CPR) * dt);

        pid.state.actualRpm = actualRpm;

        // 非闭环模式不执行 PID
        if (pid.state.mode != SpeedControlMode::PID)
        {
            pid.state.errorRpm = 0.0f;

            pid.previousActualRpm = actualRpm;

            continue;
        }

        // 驱动器关闭时禁止输出
        if (!bspMotorIsEnabled())
        {
            pid.integral = 0.0f;

            pid.state.pwm = 0;

            bspMotorSetPWM(i, 0);

            pid.previousActualRpm = actualRpm;

            continue;
        }

        float targetRpm =
            pid.state.targetRpm;

        // 零目标速度直接停止，不进行反向制动
        if (fabsf(targetRpm) < 0.001f)
        {
            pid.state.errorRpm = 0.0f;

            pid.integral = 0.0f;

            pid.state.pwm = 0;

            bspMotorSetPWM(i, 0);

            pid.previousActualRpm = actualRpm;

            continue;
        }

        // 计算速度误差
        float error =
            targetRpm - actualRpm;

        pid.state.errorRpm = error;

        // 微分项采用测量值微分，避免目标阶跃冲击
        float derivative =
            (actualRpm - pid.previousActualRpm) / dt;

        // 微分低通滤波
        pid.filteredDerivative +=
            SPEED_PID_DERIVATIVE_ALPHA *
            (derivative - pid.filteredDerivative);

        // 计算候选积分
        float candidateIntegral =
            pid.integral +
            pid.state.ki * error * dt;

        candidateIntegral = clampFloat(
            candidateIntegral,
            -SPEED_PID_MAX_INTEGRAL,
            SPEED_PID_MAX_INTEGRAL
        );

        // 未限幅 PID 输出
        float unsaturatedOutput =
            pid.state.kp * error +
            candidateIntegral -
            pid.state.kd * pid.filteredDerivative;

        // 抗积分饱和
        bool saturatedInErrorDirection =
            (
                unsaturatedOutput > MOTOR_PWM_MAX &&
                error > 0.0f
            ) ||
            (
                unsaturatedOutput < -MOTOR_PWM_MAX &&
                error < 0.0f
            );

        if (!saturatedInErrorDirection)
        {
            pid.integral = candidateIntegral;
        }

        // 重新计算 PID 输出
        float output =
            pid.state.kp * error +
            pid.integral -
            pid.state.kd * pid.filteredDerivative;

        // PWM 限幅
        output = clampFloat(
            output,
            -MOTOR_PWM_MAX,
            MOTOR_PWM_MAX
        );

        int16_t pwm =
            static_cast<int16_t>(lroundf(output));

        // 更新状态
        pid.state.pwm = pwm;

        pid.previousActualRpm = actualRpm;

        // 输出到电机驱动器
        bspMotorSetPWM(i, pwm);
    }
}


// =====================================================
// 11. 获取单轮状态
// =====================================================

/*
 * @description         : 获取指定电机速度状态
 * @param motor         : 电机编号
 * @param state         : 输出状态
 * @return              : true 表示读取成功
 */
bool appSpeedPidGetState(
    uint8_t motor,
    MotorSpeedState &state
)
{
    if (!initialized || motor >= MOTOR_COUNT)
    {
        return false;
    }

    state = motorPid[motor].state;

    return true;
}


// =====================================================
// 12. 获取双轮状态
// =====================================================

/*
 * @description         : 获取双轮速度状态 CSV
 * @return              : 速度状态字符串
 *
 * 格式：
 * sample_ms,
 * M1_mode,target,actual,error,pwm,kp,ki,kd,
 * M2_mode,target,actual,error,pwm,kp,ki,kd
 */
String appSpeedPidGetSnapshot()
{
    String payload;

    payload.reserve(256);

    payload += String(
        lastSampleIntervalMs,
        3
    );

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        const MotorSpeedState &state =
            motorPid[i].state;

        payload += ",";

        payload += String(
            static_cast<uint8_t>(state.mode)
        );

        payload += ",";

        payload += String(state.targetRpm, 3);

        payload += ",";

        payload += String(state.actualRpm, 3);

        payload += ",";

        payload += String(state.errorRpm, 3);

        payload += ",";

        payload += String(state.pwm);

        payload += ",";

        payload += String(state.kp, 3);

        payload += ",";

        payload += String(state.ki, 3);

        payload += ",";

        payload += String(state.kd, 3);
    }

    return payload;
}


// =====================================================
// 13. 模块状态
// =====================================================

/*
 * @description         : 查询速度 PID 模块是否初始化
 * @return              : true 表示已经初始化
 */
bool appSpeedPidIsReady()
{
    return initialized;
}