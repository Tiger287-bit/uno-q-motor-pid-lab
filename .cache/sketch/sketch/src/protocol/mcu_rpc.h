#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/protocol/mcu_rpc.h"
#ifndef MOTOR_PID_LAB_MCU_RPC_H
#define MOTOR_PID_LAB_MCU_RPC_H

#include <Arduino.h>

// =====================================================
// 1. RPC 协议版本
// =====================================================

constexpr uint32_t MCU_RPC_VERSION = 2;

// =====================================================
// 2. RPC 接口
// =====================================================

/*
 * @description         : 初始化 Arduino Router Bridge
 *                      : 注册电机、编码器及 PID RPC
 * @return              : true 表示初始化成功
 */
bool mcuRpcInit();

/*
 * @description         : 执行 MCU 本地硬件安全检查
 *                      : 检查 nFAULT 并执行安全关闭
 * @return              : void，无返回值
 */
void mcuRpcUpdate();

#endif