#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/app/app_chassis.cpp"
#include "app_chassis.h"

#include "app_speed_pid.h"

#include "../config.h"
#include "../bsp/bsp_motor.h"

#include <math.h>


// =====================================================
// 1. 底盘内部状态
// =====================================================

namespace
{

// M1 右轮，M2 左轮
constexpr uint8_t RIGHT_MOTOR = 0;

constexpr uint8_t LEFT_MOTOR = 1;

// 目标速度零值判断阈值
constexpr float TARGET_EPSILON_MMPS = 0.001f;

// 换向前允许的最大残余轮速
constexpr float STOP_SPEED_MMPS = 15.0f;

// 双轮低速状态持续时间
constexpr uint32_t STOP_STABLE_MS = 100UL;

// 底盘状态
ChassisState chassisState = {};

bool initialized = false;

// 停止状态计时
bool stationaryTiming = false;

uint32_t stationarySinceMs = 0;


// =====================================================
// 2. 底盘状态管理
// =====================================================

/*
 * @description : 清除底盘目标运动状态
 */
void clearTargetState()
{
    chassisState.active = false;

    chassisState.limited = false;

    chassisState.requestedLinearMmps = 0.0f;
    chassisState.requestedAngularRadps = 0.0f;

    chassisState.targetLinearMmps = 0.0f;
    chassisState.targetAngularRadps = 0.0f;

    chassisState.targetRightMmps = 0.0f;
    chassisState.targetLeftMmps = 0.0f;

    chassisState.rampedRightMmps = 0.0f;
    chassisState.rampedLeftMmps = 0.0f;
}


/*
 * @description : 进入等待双轮停止状态
 */
void beginStopWait()
{
    chassisState.waitingForStop = true;

    stationaryTiming = false;

    stationarySinceMs = 0;
}


/*
 * @description : 根据双轮实际速度更新停止等待状态
 */
void updateStopWait()
{
    if (!chassisState.waitingForStop)
    {
        return;
    }

    const bool stationary =
        fabsf(chassisState.actualRightMmps) <= STOP_SPEED_MMPS &&
        fabsf(chassisState.actualLeftMmps) <= STOP_SPEED_MMPS;

    if (!stationary)
    {
        stationaryTiming = false;

        return;
    }

    const uint32_t now = millis();

    if (!stationaryTiming)
    {
        stationaryTiming = true;

        stationarySinceMs = now;

        return;
    }

    if (now - stationarySinceMs >= STOP_STABLE_MS)
    {
        chassisState.waitingForStop = false;

        stationaryTiming = false;
    }
}


// =====================================================
// 3. 运动学正解
// =====================================================

/*
 * @description : 根据双轮速度计算车体运动速度
 * @param rightMmps : 右轮线速度
 * @param leftMmps : 左轮线速度
 * @param linearMmps : 输出车体线速度
 * @param angularRadps : 输出车体角速度
 */
void calculateChassisVelocity(
    float rightMmps,
    float leftMmps,
    float &linearMmps,
    float &angularRadps
)
{
    linearMmps =
        (rightMmps + leftMmps) * 0.5f;

    angularRadps =
        (rightMmps - leftMmps) / WHEEL_BASE_MM;
}


/*
 * @description : 根据双轮 PID 状态更新底盘实际速度
 * @param rightState : M1 右轮状态
 * @param leftState : M2 左轮状态
 */
void updateActualVelocity(
    const MotorSpeedState &rightState,
    const MotorSpeedState &leftState
)
{
    chassisState.actualRightMmps =
        rightState.actualMmps;

    chassisState.actualLeftMmps =
        leftState.actualMmps;

    chassisState.rampedRightMmps =
        rightState.targetMmps;

    chassisState.rampedLeftMmps =
        leftState.targetMmps;

    calculateChassisVelocity(
        chassisState.actualRightMmps,
        chassisState.actualLeftMmps,
        chassisState.actualLinearMmps,
        chassisState.actualAngularRadps
    );
}


/*
 * @description : 获取双轮 PID 状态
 * @param rightState : 输出右轮状态
 * @param leftState : 输出左轮状态
 * @return : true 表示读取成功
 */
bool readWheelStates(
    MotorSpeedState &rightState,
    MotorSpeedState &leftState
)
{
    if (
        !appSpeedPidGetState(RIGHT_MOTOR, rightState) ||
        !appSpeedPidGetState(LEFT_MOTOR, leftState)
    )
    {
        return false;
    }

    if (
        !isfinite(rightState.actualMmps) ||
        !isfinite(leftState.actualMmps) ||
        !isfinite(rightState.targetMmps) ||
        !isfinite(leftState.targetMmps)
    )
    {
        return false;
    }

    return true;
}


// =====================================================
// 4. 运动方向判断
// =====================================================

/*
 * @description : 判断两个非零速度是否方向相反
 * @param current : 当前速度
 * @param target : 目标速度
 * @return : true 表示方向相反
 */
bool isOppositeDirection(
    float current,
    float target
)
{
    if (
        fabsf(current) < TARGET_EPSILON_MMPS ||
        fabsf(target) < TARGET_EPSILON_MMPS
    )
    {
        return false;
    }

    return
        (current > 0.0f && target < 0.0f) ||
        (current < 0.0f && target > 0.0f);
}


/*
 * @description : 检查指定车轮是否需要先停止再换向
 * @param state : 当前轮速 PID 状态
 * @param previousTarget : 上一次底盘目标轮速
 * @param newTarget : 新的目标轮速
 * @return : true 表示需要停止后换向
 */
bool requiresDirectionChange(
    const MotorSpeedState &state,
    float previousTarget,
    float newTarget
)
{
    // 检查底盘之前下发的最终目标
    if (
        isOppositeDirection(
            previousTarget,
            newTarget
        )
    )
    {
        return true;
    }

    // 检查 PID 内部斜坡目标
    if (
        isOppositeDirection(
            state.targetMmps,
            newTarget
        )
    )
    {
        return true;
    }

    // 检查车轮实际运动方向
    if (
        fabsf(state.actualMmps) > STOP_SPEED_MMPS &&
        isOppositeDirection(
            state.actualMmps,
            newTarget
        )
    )
    {
        return true;
    }

    return false;
}


/*
 * @description : 检查轮速控制模式是否符合底盘目标
 * @param state : 当前电机状态
 * @param targetMmps : 底盘最终目标轮速
 * @return : true 表示控制模式一致
 */
bool isWheelModeValid(
    const MotorSpeedState &state,
    float targetMmps
)
{
    if (fabsf(targetMmps) < TARGET_EPSILON_MMPS)
    {
        return state.mode == SpeedControlMode::STOP;
    }

    return state.mode == SpeedControlMode::PID;
}

}


// =====================================================
// 5. 模块初始化
// =====================================================

/*
 * @description : 初始化差速底盘控制模块
 * @return : true 表示初始化成功
 */
bool appChassisInit()
{
    if (initialized)
    {
        return true;
    }

    if (!appSpeedPidIsReady())
    {
        return false;
    }

    chassisState = {};

    stationaryTiming = false;

    stationarySinceMs = 0;

    initialized = true;

    return true;
}


// =====================================================
// 6. 运动学逆解与速度限幅
// =====================================================

/*
 * @description : 根据车体速度计算双轮目标速度
 *                超出单轮速度上限时等比例缩放
 * @param linearMmps : 车体线速度
 * @param angularRadps : 车体角速度
 * @param rightMmps : 输出右轮速度
 * @param leftMmps : 输出左轮速度
 * @param limited : 是否发生速度限幅
 * @return : true 表示解算成功
 */
bool appChassisCalculateWheelTargets(
    float linearMmps,
    float angularRadps,
    float &rightMmps,
    float &leftMmps,
    bool &limited
)
{
    rightMmps = 0.0f;

    leftMmps = 0.0f;

    limited = false;

    if (
        !isfinite(linearMmps) ||
        !isfinite(angularRadps)
    )
    {
        return false;
    }

    // 车体转向速度在车轮处的分量
    const float rotationMmps =
        angularRadps * WHEEL_BASE_MM * 0.5f;

    // 双轮差速运动学
    float right =
        linearMmps + rotationMmps;

    float left =
        linearMmps - rotationMmps;

    if (
        !isfinite(right) ||
        !isfinite(left)
    )
    {
        return false;
    }

    // 获取左右轮中的最大绝对速度
    const float maximum =
        fmaxf(
            fabsf(right),
            fabsf(left)
        );

    // 双轮等比例限幅，保持运动曲率
    if (maximum > SPEED_PID_MAX_TARGET_MMPS)
    {
        const float scale =
            SPEED_PID_MAX_TARGET_MMPS / maximum;

        right *= scale;

        left *= scale;

        limited = true;
    }

    // 防止浮点计算误差超出轮速上限
    right = constrain(
        right,
        -SPEED_PID_MAX_TARGET_MMPS,
        SPEED_PID_MAX_TARGET_MMPS
    );

    left = constrain(
        left,
        -SPEED_PID_MAX_TARGET_MMPS,
        SPEED_PID_MAX_TARGET_MMPS
    );

    // 将极小的速度归零
    rightMmps =
        fabsf(right) < TARGET_EPSILON_MMPS
        ? 0.0f
        : right;

    leftMmps =
        fabsf(left) < TARGET_EPSILON_MMPS
        ? 0.0f
        : left;

    return true;
}


// =====================================================
// 7. 底盘运动控制
// =====================================================

/*
 * @description : 设置底盘目标线速度和角速度
 * @param linearMmps : 车体线速度，单位 mm/s
 * @param angularRadps : 车体角速度，单位 rad/s
 * @return : true 表示双轮目标设置成功
 */
bool appChassisSetVelocity(
    float linearMmps,
    float angularRadps
)
{
    if (!initialized)
    {
        return false;
    }

    float rightMmps = 0.0f;

    float leftMmps = 0.0f;

    bool limited = false;

    // 先完成完整运动学解算
    if (
        !appChassisCalculateWheelTargets(
            linearMmps,
            angularRadps,
            rightMmps,
            leftMmps,
            limited
        )
    )
    {
        appChassisStop();

        return false;
    }

    // 零速度指令始终允许停止
    if (
        rightMmps == 0.0f &&
        leftMmps == 0.0f
    )
    {
        appChassisStop();

        return true;
    }

    // 检查轮速控制模块和驱动器
    if (
        !appSpeedPidIsReady() ||
        !bspMotorIsEnabled() ||
        bspMotorFaultActive()
    )
    {
        appChassisStop();

        return false;
    }

    MotorSpeedState rightState = {};

    MotorSpeedState leftState = {};

    if (!readWheelStates(rightState, leftState))
    {
        appChassisStop();

        return false;
    }

    updateActualVelocity(
        rightState,
        leftState
    );

    updateStopWait();

    // 双轮尚未完成停止过程
    if (chassisState.waitingForStop)
    {
        return false;
    }

    // 禁止直接接管正在运行的单轮调试模式
    if (
        !chassisState.active &&
        (
            rightState.mode != SpeedControlMode::STOP ||
            leftState.mode != SpeedControlMode::STOP
        )
    )
    {
        appChassisStop();

        return false;
    }

    // 防止底盘与单轮控制模式混用
    if (
        chassisState.active &&
        (
            !isWheelModeValid(
                rightState,
                chassisState.targetRightMmps
            ) ||
            !isWheelModeValid(
                leftState,
                chassisState.targetLeftMmps
            )
        )
    )
    {
        appChassisStop();

        return false;
    }

    // 任一车轮需要换向时，先停止双轮
    if (
        requiresDirectionChange(
            rightState,
            chassisState.targetRightMmps,
            rightMmps
        ) ||
        requiresDirectionChange(
            leftState,
            chassisState.targetLeftMmps,
            leftMmps
        )
    )
    {
        appChassisStop();

        return false;
    }

    // 下发 M1 右轮目标速度
    const bool rightAccepted =
        appSpeedPidSetTargetMMPS(
            RIGHT_MOTOR,
            rightMmps
        );

    // 右轮设置失败时停止双轮
    if (!rightAccepted)
    {
        appChassisStop();

        return false;
    }

    // 下发 M2 左轮目标速度
    const bool leftAccepted =
        appSpeedPidSetTargetMMPS(
            LEFT_MOTOR,
            leftMmps
        );

    // 左轮设置失败时撤销双轮目标
    if (
        !leftAccepted ||
        !bspMotorIsEnabled() ||
        bspMotorFaultActive()
    )
    {
        appChassisStop();

        return false;
    }

    // 双轮目标全部接受后更新底盘状态
    chassisState.active = true;

    chassisState.limited = limited;

    chassisState.requestedLinearMmps =
        linearMmps;

    chassisState.requestedAngularRadps =
        angularRadps;

    chassisState.targetRightMmps =
        rightMmps;

    chassisState.targetLeftMmps =
        leftMmps;

    // 更新限幅后的车体目标速度
    calculateChassisVelocity(
        rightMmps,
        leftMmps,
        chassisState.targetLinearMmps,
        chassisState.targetAngularRadps
    );

    return true;
}


// =====================================================
// 8. 底盘停止
// =====================================================

/*
 * @description : 停止底盘双轮并清除目标状态
 */
void appChassisStop()
{
    appSpeedPidStopAll();

    clearTargetState();

    if (initialized)
    {
        beginStopWait();
    }
}


// =====================================================
// 9. 周期性状态更新
// =====================================================

/*
 * @description : 更新底盘实际速度及运动状态
 */
void appChassisUpdate()
{
    if (!initialized)
    {
        return;
    }

    if (!appSpeedPidIsReady())
    {
        if (chassisState.active)
        {
            appChassisStop();
        }

        // 编码器状态无效时不能确认已经停止
        if (chassisState.waitingForStop)
        {
            stationaryTiming = false;
        }

        return;
    }

    MotorSpeedState rightState = {};

    MotorSpeedState leftState = {};

    if (!readWheelStates(rightState, leftState))
    {
        if (chassisState.active)
        {
            appChassisStop();
        }

        stationaryTiming = false;

        return;
    }

    // 运动学正解
    updateActualVelocity(
        rightState,
        leftState
    );

    // 底盘运动过程中检测驱动器状态
    if (
        chassisState.active &&
        (
            !bspMotorIsEnabled() ||
            bspMotorFaultActive()
        )
    )
    {
        appChassisStop();

        return;
    }

    // 防止其他控制接口改变某一车轮的控制模式
    if (
        chassisState.active &&
        (
            !isWheelModeValid(
                rightState,
                chassisState.targetRightMmps
            ) ||
            !isWheelModeValid(
                leftState,
                chassisState.targetLeftMmps
            )
        )
    )
    {
        appChassisStop();

        return;
    }

    // 更新换向等待状态，不自动恢复运动
    updateStopWait();
}


// =====================================================
// 10. 底盘状态读取
// =====================================================

/*
 * @description : 获取底盘实时运动状态
 * @param state : 输出底盘状态
 * @return : true 表示读取成功
 */
bool appChassisGetState(
    ChassisState &state
)
{
    if (!appChassisIsReady())
    {
        return false;
    }

    state = chassisState;

    return true;
}


/*
 * @description : 检查底盘运动模块是否就绪
 * @return : true 表示已经就绪
 */
bool appChassisIsReady()
{
    return
        initialized &&
        appSpeedPidIsReady();
}