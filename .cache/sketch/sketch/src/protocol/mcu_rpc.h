#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/protocol/mcu_rpc.h"
#ifndef MOTOR_PID_LAB_MCU_RPC_H
#define MOTOR_PID_LAB_MCU_RPC_H

#include <Arduino.h>

// =====================================================
// 1. RPC 协议配置
// =====================================================

constexpr uint32_t MCU_RPC_VERSION = 3;

// 运动控制心跳超时时间
constexpr uint32_t MCU_CONTROL_TIMEOUT_MS = 800;

// =====================================================
// 2. RPC 接口
// =====================================================

/*
 * @description : 初始化 Arduino Router Bridge
 *                注册电机、编码器、PID 及安全控制接口
 * @return      : true 表示初始化成功
 */
bool mcuRpcInit();

/*
 * @description : 执行 MCU 本地安全检查
 *                检查驱动器故障及控制心跳超时
 */
void mcuRpcUpdate();

#endif