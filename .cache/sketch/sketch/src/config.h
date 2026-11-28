#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/config.h"
#ifndef MOTOR_PID_LAB_CONFIG_H
#define MOTOR_PID_LAB_CONFIG_H

#include <Arduino.h>

// =====================================================
// 1. 电机驱动引脚
// =====================================================

// M1 电机：右轮
#define MOTOR1_IN1_PIN       12
#define MOTOR1_IN2_PIN       13

// M2 电机：左轮
#define MOTOR2_IN1_PIN       9
#define MOTOR2_IN2_PIN       10

// AT8833CQ
#define MOTOR_SLEEP_PIN      7
#define MOTOR_FAULT_PIN      8

#define MOTOR_COUNT          2

// =====================================================
// 2. 编码器引脚
// =====================================================

// M1 右轮
#define ENCODER1_A_PIN       A0
#define ENCODER1_B_PIN       2

// M2 左轮
#define ENCODER2_A_PIN       A1
#define ENCODER2_B_PIN       A2

// 编码器每圈计数
#define ENCODER_CPR          3304

// =====================================================
// 3. 电机参数
// =====================================================

#define MOTOR_RATED_VOLTAGE  12.0f
#define MOTOR_GEAR_RATIO     118.0f
#define MOTOR_NO_LOAD_RPM    136.0f

// =====================================================
// 4. 底盘参数
// =====================================================

#define WHEEL_DIAMETER       0.065f
#define WHEEL_RADIUS         0.0325f
#define WHEEL_BASE           0.1535f
#define CHASSIS_WIDTH        0.120f

// =====================================================
// 5. PWM 参数
// =====================================================

#define MOTOR_PWM_FREQUENCY  500
#define MOTOR_PWM_MAX        255

#define SERIAL_BAUDRATE      115200

// =====================================================
// 6. 电机方向修正
// =====================================================

// true 表示反转电机输出方向
#define MOTOR1_DIRECTION_INVERTED  true
#define MOTOR2_DIRECTION_INVERTED  false

// =====================================================
// 7. 编码器方向修正
// =====================================================

// true 表示反转编码器计数方向
#define ENCODER1_DIRECTION_INVERTED  true
#define ENCODER2_DIRECTION_INVERTED  false

// =====================================================
// 8. 速度 PID 参数
// =====================================================

// PID 控制周期：10 ms
#define SPEED_PID_INTERVAL_US       10000UL

// 目标速度限制
#define SPEED_PID_MAX_TARGET_RPM    120.0f

// 默认 PID 参数
#define SPEED_PID_DEFAULT_KP        3.0f
#define SPEED_PID_DEFAULT_KI        0.5f
#define SPEED_PID_DEFAULT_KD        0.0f

// PID 参数范围
#define SPEED_PID_MAX_KP            50.0f
#define SPEED_PID_MAX_KI            100.0f
#define SPEED_PID_MAX_KD            10.0f

// 积分限幅
#define SPEED_PID_MAX_INTEGRAL      255.0f

// 微分滤波系数
#define SPEED_PID_DERIVATIVE_ALPHA  0.2f

#endif