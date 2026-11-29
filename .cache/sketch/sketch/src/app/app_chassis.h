#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/app/app_chassis.h"
#ifndef APP_CHASSIS_H
#define APP_CHASSIS_H

#include <Arduino.h>

// =====================================================
// 1. 底盘运动状态
// =====================================================

struct ChassisState
{
    // 是否处于底盘控制模式
    bool active;

    // 是否发生速度等比例限幅
    bool limited;

    // 是否正在等待双轮停止
    bool waitingForStop;

    // 用户请求的车体速度
    float requestedLinearMmps;
    float requestedAngularRadps;

    // 限幅后的车体目标速度
    float targetLinearMmps;
    float targetAngularRadps;

    // 双轮最终目标速度
    float targetRightMmps;
    float targetLeftMmps;

    // 双轮斜坡目标速度
    float rampedRightMmps;
    float rampedLeftMmps;

    // 双轮实际速度
    float actualRightMmps;
    float actualLeftMmps;

    // 车体实际速度
    float actualLinearMmps;
    float actualAngularRadps;
};


// =====================================================
// 2. 模块接口
// =====================================================

/*
 * @description : 初始化差速底盘控制模块
 * @return      : true 表示初始化成功
 */
bool appChassisInit();


/*
 * @description : 周期性更新底盘运动状态
 */
void appChassisUpdate();


/*
 * @description : 根据车体速度计算双轮目标速度
 *                仅执行运动学解算，不驱动电机
 * @param linearMmps : 车体线速度，单位 mm/s
 * @param angularRadps : 车体角速度，单位 rad/s
 * @param rightMmps : 输出右轮目标速度
 * @param leftMmps : 输出左轮目标速度
 * @param limited : 是否发生等比例限幅
 * @return : true 表示解算成功
 */
bool appChassisCalculateWheelTargets(
    float linearMmps,
    float angularRadps,
    float &rightMmps,
    float &leftMmps,
    bool &limited
);


/*
 * @description : 设置差速底盘目标运动速度
 * @param linearMmps : 车体线速度，单位 mm/s
 * @param angularRadps : 车体角速度，单位 rad/s
 * @return : true 表示双轮目标设置成功
 */
bool appChassisSetVelocity(
    float linearMmps,
    float angularRadps
);


/*
 * @description : 停止底盘双轮运动
 */
void appChassisStop();


/*
 * @description : 获取底盘实时运动状态
 * @param state : 输出底盘状态结构体
 * @return      : true 表示读取成功
 */
bool appChassisGetState(
    ChassisState &state
);


/*
 * @description : 检查底盘模块是否就绪
 * @return      : true 表示已经就绪
 */
bool appChassisIsReady();


#endif