#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/bsp/bsp_motor.h"
#ifndef BSP_MOTOR_H
#define BSP_MOTOR_H

#include <Arduino.h>

/*
 * @description         : 初始化 AT8833CQ 电机驱动
 *                      : 初始化后默认保持 nSLEEP 为 LOW
 * @return              : void，无返回值
 */
void bspMotorInit();

/*
 * @description         : 唤醒 AT8833CQ 电机驱动
 *                      : 检查 nFAULT 后使能驱动器
 * @return              : true 表示使能成功
 */
bool bspMotorEnable();

/*
 * @description         : 停止全部电机并使驱动器进入休眠
 * @return              : void，无返回值
 */
void bspMotorDisable();

/*
 * @description         : 停止左右两个电机
 * @return              : void，无返回值
 */
void bspMotorStopAll();

/*
 * @description         : 设置指定电机 PWM
 * @param - motor       : 0 为 M1 右轮，1 为 M2 左轮
 * @param - pwm         : PWM 范围 -255～255
 * @return              : void，无返回值
 */
void bspMotorSetPWM(uint8_t motor, int16_t pwm);

/*
 * @description         : 查询驱动器是否已经使能
 * @return              : true 表示已经使能
 */
bool bspMotorIsEnabled();

/*
 * @description         : 查询 AT8833CQ 是否报告故障
 *                      : nFAULT 为低电平时表示故障
 * @return              : true 表示检测到故障
 */
bool bspMotorFaultActive();

#endif