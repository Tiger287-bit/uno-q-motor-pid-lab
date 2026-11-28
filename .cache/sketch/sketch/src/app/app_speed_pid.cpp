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

    // 上一次速度误差，单位 mm/s
    float previousError;

    // 上一次实际速度
    float previousActual;

    // 滤波后的速度微分
    float filteredDerivative;

    // 浮点 PWM 累计输出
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
 * @description : 将 RPM 转换为 mm/s
 * @return      : 车轮线速度
 */
float rpmToMmps(float rpm)
{
    return rpm * RPM_TO_MMPS;
}

/*
 * @description : 将 mm/s 转换为 RPM
 * @return      : 电机输出轴转速
 */
float mmpsToRpm(float mmps)
{
    return mmps / RPM_TO_MMPS;
}

/*
 * @description : 计算编码器计数增量
 *                处理 32 位计数回绕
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
 * @description : 更新 RPM 和 mm/s 速度指标
 * @param state : 电机速度状态
 */
void synchronizeSpeedState(MotorSpeedState &state)
{
    state.targetRpm = mmpsToRpm(
        state.targetMmps
    );

    state.actualRpm = mmpsToRpm(
        state.actualMmps
    );

    state.errorMmps =
        state.mode == SpeedControlMode::PID
        ? state.targetMmps - state.actualMmps
        : 0.0f;

    state.errorRpm = mmpsToRpm(
        state.errorMmps
    );
}

/*
 * @description : 执行硬件安全关闭
 */
void safetyStop()
{
    appSpeedPidStopAll();

    bspMotorDisable();
}

}

// =====================================================
// 4. 初始化速度控制模块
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
 * @description : 设置指定电机闭环速度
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

    // 零速度直接进入停止模式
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

    // 调试阶段禁止直接反向阶跃
    if (
        pid.state.mode == SpeedControlMode::PID &&
        pid.state.targetMmps * targetMmps < 0.0f
    )
    {
        return false;
    }

    // 切换控制模式时才清除历史状态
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
 * @param targetRpm : 目标转速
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
// 7. 设置 PID 参数
// =====================================================

/*
 * @description : 在线更新 PID 参数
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

    // 保持当前 PWM，重新建立误差及微分基准
    pid.previousError = pid.state.errorMmps;

    pid.previousActual = pid.state.actualMmps;

    pid.filteredDerivative = 0.0f;

    return true;
}

// =====================================================
// 8. 开环 PWM 控制
// =====================================================

/*
 * @description : 设置指定电机开环输出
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
 * @description : 停止双轮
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
 * @description : 更新指定电机实际速度
 * @param motor : 电机编号
 * @param deltaCount : 编码器计数增量
 * @param dt    : 实际采样时间，单位 s
 */
static void updateMotorSpeed(
    uint8_t motor,
    int32_t deltaCount,
    float dt
)
{
    MotorSpeedState &state = motorPid[motor].state;

    // 编码器增量直接转换为 mm/s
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
// 11. 增量式速度 PID
// =====================================================

/*
 * @description : 执行增量式速度 PID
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

    float error = state.errorMmps;

    // 比例增量
    float deltaP =
        state.kp *
        (error - pid.previousError) /
        RPM_TO_MMPS;

    // 积分增量
    float deltaI =
        state.ki *
        error *
        dt /
        RPM_TO_MMPS;

    // 测量值微分，避免目标速度阶跃产生微分冲击
    float derivative =
        (state.actualMmps - pid.previousActual) / dt;

    float previousDerivative = pid.filteredDerivative;

    pid.filteredDerivative +=
        SPEED_PID_DERIVATIVE_ALPHA *
        (derivative - pid.filteredDerivative);

    // 微分增量
    float deltaD =
        -state.kd *
        (pid.filteredDerivative - previousDerivative) /
        RPM_TO_MMPS;

    // 增量式 PID 输出
    float output =
        pid.pwmOutput +
        deltaP +
        deltaI +
        deltaD;

    // 当前阶段禁止 PID 自动反向制动
    float minimum =
        state.targetMmps > 0.0f
        ? 0.0f
        : -SPEED_PID_PWM_LIMIT;

    float maximum =
        state.targetMmps > 0.0f
        ? SPEED_PID_PWM_LIMIT
        : 0.0f;

    // 对累计输出限幅，防止无限累积
    pid.pwmOutput = clampFloat(
        output,
        minimum,
        maximum
    );

    state.pwm = static_cast<int16_t>(
        lroundf(pid.pwmOutput)
    );

    // 保存本次控制状态
    pid.previousError = error;

    pid.previousActual = state.actualMmps;

    // 输出电机 PWM
    bspMotorSetPWM(
        motor,
        state.pwm
    );
}

// =====================================================
// 12. 周期性更新
// =====================================================

/*
 * @description : 按周期更新编码器及速度控制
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

    if (elapsedUs < SPEED_PID_INTERVAL_US)
    {
        return;
    }

    lastUpdateTime = currentTime;

    float dt = elapsedUs / 1000000.0f;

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

    // 编码器异常恢复后重新建立采样基准
    if (!encoderBaselineValid)
    {
        for (uint8_t i = 0; i < MOTOR_COUNT; i++)
        {
            previousEncoderCount[i] = currentCount[i];
        }

        encoderBaselineValid = true;

        return;
    }

    // 更新左右轮实际速度
    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        int32_t deltaCount = calculateEncoderDelta(
            currentCount[i],
            previousEncoderCount[i]
        );

        previousEncoderCount[i] = currentCount[i];

        updateMotorSpeed(
            i,
            deltaCount,
            dt
        );
    }

    // 控制周期异常时执行安全关闭
    if (elapsedUs > SPEED_PID_MAX_INTERVAL_US)
    {
        safetyStop();

        return;
    }

    if (bspMotorFaultActive())
    {
        safetyStop();

        return;
    }

    if (!bspMotorIsEnabled())
    {
        appSpeedPidStopAll();

        return;
    }

    // 执行双轮独立增量式 PID
    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        calculateIncrementalPID(i, dt);
    }
}

// =====================================================
// 13. 获取电机状态
// =====================================================

/*
 * @description : 获取指定电机状态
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
// 14. RPC 速度状态
// =====================================================

/*
 * @description : 获取双轮速度状态
 *                保持原有 17 字段 CSV 格式
 * @return      : CSV 状态字符串
 */
String appSpeedPidGetSnapshot()
{
    String payload;

    payload.reserve(256);

    payload += String(lastSampleIntervalMs, 3);

    for (uint8_t i = 0; i < MOTOR_COUNT; i++)
    {
        const MotorSpeedState &state = motorPid[i].state;

        payload += ",";
        payload += String(static_cast<uint8_t>(state.mode));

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
// 15. 模块状态
// =====================================================

/*
 * @description : 查询速度控制模块是否就绪
 * @return      : true 表示已初始化
 */
bool appSpeedPidIsReady()
{
    return initialized && encoderBaselineValid;
}