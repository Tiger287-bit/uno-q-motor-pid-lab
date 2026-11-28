#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/app/app_speed_pid.cpp"
#include "app_speed_pid.h"

#include "../config.h"
#include "../bsp/bsp_motor.h"
#include "../bsp/bsp_encoder.h"

#include <math.h>

// =====================================================
// 1. PID 内部状态
// =====================================================

namespace
{

struct MotorPidInternal
{
    MotorSpeedState state;

    float previousError;
    float previousActual;
    float filteredDerivative;
    float pwmOutput;
};

MotorPidInternal motorPid[MOTOR_COUNT] = {};

int32_t previousEncoderCount[MOTOR_COUNT] = {};

uint32_t lastUpdateTime = 0;

float lastSampleIntervalMs = 0.0f;

bool encoderBaselineValid = false;

bool initialized = false;

// =====================================================
// 2. 数值处理
// =====================================================

/*
 * @description : 浮点数限幅
 * @param value : 输入数值
 * @param minimum : 最小值
 * @param maximum : 最大值
 * @return      : 限幅后的数值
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

/*
 * @description : RPM 转换为 mm/s
 * @param rpm   : 电机转速
 * @return      : 车轮线速度
 */
float rpmToMmps(float rpm)
{
    return rpm * RPM_TO_MMPS;
}

/*
 * @description : mm/s 转换为 RPM
 * @param mmps  : 车轮线速度
 * @return      : 电机转速
 */
float mmpsToRpm(float mmps)
{
    return mmps / RPM_TO_MMPS;
}

/*
 * @description : 计算编码器增量并处理计数回绕
 * @param current  : 当前累计计数
 * @param previous : 上一次累计计数
 * @return      : 有符号计数增量
 */
int32_t calculateEncoderDelta(
    int32_t current,
    int32_t previous
)
{
    uint32_t delta =
        static_cast<uint32_t>(current) -
        static_cast<uint32_t>(previous);

    int64_t signedDelta = delta;

    if (delta > 0x7FFFFFFFUL)
    {
        signedDelta -= 0x100000000LL;
    }

    return static_cast<int32_t>(signedDelta);
}

// =====================================================
// 3. PID 状态管理
// =====================================================

/*
 * @description : 清除指定电机 PID 历史状态
 * @param motor : 电机编号
 */
void resetController(uint8_t motor)
{
    MotorPidInternal &pid = motorPid[motor];

    pid.previousError = 0.0f;
    pid.previousActual = pid.state.actualMmps;
    pid.filteredDerivative = 0.0f;
    pid.pwmOutput = 0.0f;
}

/*
 * @description : 同步 mm/s 与 RPM 速度状态
 * @param state : 电机速度状态
 */
void synchronizeSpeedState(MotorSpeedState &state)
{
    state.targetRpm =
        mmpsToRpm(state.targetMmps);

    state.actualRpm =
        mmpsToRpm(state.actualMmps);

    state.errorMmps =
        state.mode == SpeedControlMode::PID
        ? state.targetMmps - state.actualMmps
        : 0.0f;

    state.errorRpm =
        mmpsToRpm(state.errorMmps);
}

/*
 * @description : 停止电机并关闭驱动器
 */
void safetyStop()
{
    appSpeedPidStopAll();

    bspMotorDisable();
}

}

// =====================================================
// 4. 模块初始化
// =====================================================

/*
 * @description : 初始化编码器采样和双轮 PID
 * @return      : true 表示初始化成功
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
        MotorPidInternal &pid = motorPid[i];

        pid.state = {};

        pid.state.mode = SpeedControlMode::STOP;

        pid.state.kp = SPEED_PID_DEFAULT_KP;
        pid.state.ki = SPEED_PID_DEFAULT_KI;
        pid.state.kd = SPEED_PID_DEFAULT_KD;

        resetController(i);
    }

    lastUpdateTime = micros();

    lastSampleIntervalMs = 0.0f;

    encoderBaselineValid = true;

    initialized = true;

    return true;
}

// =====================================================
// 5. 设置目标线速度
// =====================================================

/*
 * @description : 设置指定电机目标线速度
 * @param motor : 电机编号
 * @param targetMmps : 目标速度，单位 mm/s
 * @return      : true 表示设置成功
 */
bool appSpeedPidSetTargetMMPS(
    uint8_t motor,
    float targetMmps
)
{
    if (!initialized || motor >= MOTOR_COUNT)
    {
        return false;
    }

    if (
        !isfinite(targetMmps) ||
        fabsf(targetMmps) > SPEED_PID_MAX_TARGET_MMPS
    )
    {
        return false;
    }

    if (fabsf(targetMmps) < 0.001f)
    {
        appSpeedPidStop(motor);
        return true;
    }

    if (
        !bspMotorIsEnabled() ||
        bspMotorFaultActive() ||
        !encoderBaselineValid
    )
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    // 禁止闭环控制过程中直接反向
    if (
        pid.state.mode == SpeedControlMode::PID &&
        pid.state.targetMmps * targetMmps < 0.0f
    )
    {
        return false;
    }

    // 只有切换控制模式时才清除 PID 历史状态
    if (pid.state.mode != SpeedControlMode::PID)
    {
        resetController(motor);

        pid.state.pwm = 0;

        bspMotorSetPWM(motor, 0);
    }

    pid.state.mode = SpeedControlMode::PID;

    pid.state.targetMmps = targetMmps;

    synchronizeSpeedState(pid.state);

    return true;
}

// =====================================================
// 6. RPM 兼容接口
// =====================================================

/*
 * @description : 设置指定电机目标转速
 * @param motor : 电机编号
 * @param targetRpm : 目标转速，单位 RPM
 * @return      : true 表示设置成功
 */
bool appSpeedPidSetTargetRPM(
    uint8_t motor,
    float targetRpm
)
{
    if (
        !isfinite(targetRpm) ||
        fabsf(targetRpm) > SPEED_PID_MAX_TARGET_RPM
    )
    {
        return false;
    }

    return appSpeedPidSetTargetMMPS(
        motor,
        rpmToMmps(targetRpm)
    );
}

// =====================================================
// 7. PID 参数设置
// =====================================================

/*
 * @description : 更新指定电机 PID 参数
 * @param motor : 电机编号
 * @param kp    : 比例系数
 * @param ki    : 积分系数
 * @param kd    : 微分系数
 * @return      : true 表示设置成功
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
        kp < 0.0f || kp > SPEED_PID_MAX_KP ||
        ki < 0.0f || ki > SPEED_PID_MAX_KI ||
        kd < 0.0f || kd > SPEED_PID_MAX_KD
    )
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.kp = kp;
    pid.state.ki = ki;
    pid.state.kd = kd;

    pid.previousError = pid.state.errorMmps;
    pid.previousActual = pid.state.actualMmps;
    pid.filteredDerivative = 0.0f;

    return true;
}

// =====================================================
// 8. 开环 PWM 控制
// =====================================================

/*
 * @description : 设置电机开环 PWM
 * @param motor : 电机编号
 * @param pwm   : 有符号 PWM
 * @return      : true 表示设置成功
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

    if (pwm == 0)
    {
        appSpeedPidStop(motor);
        return true;
    }

    if (
        !bspMotorIsEnabled() ||
        bspMotorFaultActive() ||
        !encoderBaselineValid
    )
    {
        return false;
    }

    MotorPidInternal &pid = motorPid[motor];

    resetController(motor);

    pid.state.mode = SpeedControlMode::PWM;

    pid.state.targetMmps = 0.0f;

    pid.state.pwm = pwm;

    synchronizeSpeedState(pid.state);

    bspMotorSetPWM(motor, pwm);

    return true;
}

// =====================================================
// 9. 电机停止
// =====================================================

/*
 * @description : 停止指定电机
 * @param motor : 电机编号
 */
void appSpeedPidStop(uint8_t motor)
{
    if (motor >= MOTOR_COUNT)
    {
        return;
    }

    MotorPidInternal &pid = motorPid[motor];

    pid.state.mode = SpeedControlMode::STOP;

    pid.state.targetMmps = 0.0f;

    pid.state.pwm = 0;

    resetController(motor);

    synchronizeSpeedState(pid.state);

    bspMotorSetPWM(motor, 0);
}

/*
 * @description : 停止全部电机
 */
void appSpeedPidStopAll()
{
    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        appSpeedPidStop(i);
    }
}

// =====================================================
// 10. 编码器速度计算
// =====================================================

/*
 * @description : 根据编码器增量计算车轮速度
 * @param motor : 电机编号
 * @param deltaCount : 编码器增量
 * @param dt    : 实际采样间隔，单位 s
 */
static void updateMotorSpeed(
    uint8_t motor,
    int32_t deltaCount,
    float dt
)
{
    MotorSpeedState &state = motorPid[motor].state;

    float rawSpeed =
        static_cast<float>(deltaCount) *
        ENCODER_DISTANCE_MM / dt;

    // 一阶低通滤波
    state.actualMmps +=
        SPEED_PID_FILTER_ALPHA *
        (rawSpeed - state.actualMmps);

    synchronizeSpeedState(state);
}

// =====================================================
// 11. 增量式 PID
// =====================================================

/*
 * @description : 执行指定电机增量式速度 PID
 * @param motor : 电机编号
 * @param dt    : 实际控制周期，单位 s
 */
static void calculateIncrementalPID(
    uint8_t motor,
    float dt
)
{
    MotorPidInternal &pid = motorPid[motor];

    MotorSpeedState &state = pid.state;

    if (state.mode != SpeedControlMode::PID)
    {
        return;
    }

    const float error = state.errorMmps;

    // 保留原有 PID 系数定义
    const float deltaP =
        state.kp *
        (error - pid.previousError) /
        RPM_TO_MMPS;

    const float deltaI =
        state.ki * error * dt /
        RPM_TO_MMPS;

    // 对测量值进行微分，避免目标阶跃冲击
    const float derivative =
        (state.actualMmps - pid.previousActual) / dt;

    const float previousDerivative =
        pid.filteredDerivative;

    pid.filteredDerivative +=
        SPEED_PID_DERIVATIVE_ALPHA *
        (derivative - pid.filteredDerivative);

    const float deltaD =
        -state.kd *
        (pid.filteredDerivative - previousDerivative) /
        RPM_TO_MMPS;

    // 增量式 PID 累计输出
    const float output =
        pid.pwmOutput +
        deltaP +
        deltaI +
        deltaD;

    // 当前阶段不允许 PID 输出反向制动
    const float minimum =
        state.targetMmps > 0.0f
        ? 0.0f
        : -SPEED_PID_PWM_LIMIT;

    const float maximum =
        state.targetMmps > 0.0f
        ? SPEED_PID_PWM_LIMIT
        : 0.0f;

    pid.pwmOutput = clampFloat(
        output,
        minimum,
        maximum
    );

    state.pwm = static_cast<int16_t>(
        lroundf(pid.pwmOutput)
    );

    pid.previousError = error;

    pid.previousActual = state.actualMmps;

    bspMotorSetPWM(motor, state.pwm);
}

// =====================================================
// 12. 周期性速度控制
// =====================================================

/*
 * @description : 更新编码器、轮速反馈和闭环控制
 */
void appSpeedPidUpdate()
{
    if (!initialized)
    {
        return;
    }

    const uint32_t currentTime = micros();

    const uint32_t elapsedUs =
        currentTime - lastUpdateTime;

    if (elapsedUs < SPEED_PID_INTERVAL_US)
    {
        return;
    }

    lastUpdateTime = currentTime;

    const float dt = elapsedUs / 1000000.0f;

    lastSampleIntervalMs = dt * 1000.0f;

    int32_t currentCount[MOTOR_COUNT] = {};

    if (!bspEncoderGetCounts(
        currentCount[0],
        currentCount[1]
    ))
    {
        encoderBaselineValid = false;

        safetyStop();

        return;
    }

    // 编码器异常恢复后重新建立基准
    if (!encoderBaselineValid)
    {
        for (uint8_t i = 0; i < MOTOR_COUNT; i++)
        {
            previousEncoderCount[i] = currentCount[i];

            motorPid[i].state.actualMmps = 0.0f;

            synchronizeSpeedState(motorPid[i].state);
        }

        encoderBaselineValid = true;

        return;
    }

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        const int32_t deltaCount =
            calculateEncoderDelta(
                currentCount[i],
                previousEncoderCount[i]
            );

        previousEncoderCount[i] = currentCount[i];

        updateMotorSpeed(i, deltaCount, dt);
    }

    if (
        elapsedUs > SPEED_PID_MAX_INTERVAL_US ||
        bspMotorFaultActive()
    )
    {
        safetyStop();

        return;
    }

    if (!bspMotorIsEnabled())
    {
        appSpeedPidStopAll();

        return;
    }

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        calculateIncrementalPID(i, dt);
    }
}

// =====================================================
// 13. 状态读取
// =====================================================

/*
 * @description : 获取指定电机实时状态
 * @param motor : 电机编号
 * @param state : 输出状态
 * @return      : true 表示读取成功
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
// 14. RPC V4 速度快照
// =====================================================

/*
 * @description : 获取双轮速度状态
 *                1 个采样周期 + 每个电机 11 个字段
 * @return      : 23 字段 CSV 字符串
 */
String appSpeedPidGetSnapshot()
{
    if (!appSpeedPidIsReady())
    {
        return "";
    }

    String payload;

    payload.reserve(384);

    payload += String(lastSampleIntervalMs, 3);

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        const MotorSpeedState &state =
            motorPid[i].state;

        // 控制模式
        payload += ",";
        payload += String(
            static_cast<uint8_t>(state.mode)
        );

        // 主要速度指标：mm/s
        payload += ",";
        payload += String(state.targetMmps, 3);

        payload += ",";
        payload += String(state.actualMmps, 3);

        payload += ",";
        payload += String(state.errorMmps, 3);

        // 辅助速度指标：RPM
        payload += ",";
        payload += String(state.targetRpm, 3);

        payload += ",";
        payload += String(state.actualRpm, 3);

        payload += ",";
        payload += String(state.errorRpm, 3);

        // PWM
        payload += ",";
        payload += String(state.pwm);

        // PID 参数
        payload += ",";
        payload += String(state.kp, 4);

        payload += ",";
        payload += String(state.ki, 4);

        payload += ",";
        payload += String(state.kd, 4);
    }

    return payload;
}

// =====================================================
// 15. 模块状态
// =====================================================

/*
 * @description : 检查速度 PID 模块是否就绪
 * @return      : true 表示已经就绪
 */
bool appSpeedPidIsReady()
{
    return initialized && encoderBaselineValid;
}