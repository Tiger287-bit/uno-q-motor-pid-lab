#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/sketch.ino"
#include <Arduino.h>

#include "src/config.h"

#include "src/bsp/bsp_motor.h"
#include "src/bsp/bsp_encoder.h"

#include "src/app/app_speed_pid.h"

#include "src/protocol/mcu_rpc.h"


// =====================================================
// 1. 系统状态
// =====================================================

static bool encoderReady = false;

static bool speedPidReady = false;

static bool rpcReady = false;


// =====================================================
// 2. 固件初始化
// =====================================================

/*
 * @description         : 初始化 Motor PID Lab
 * @return              : void，无返回值
 */
#line 32 "/home/arduino/ArduinoApps/pid_test/sketch/sketch.ino"
void setup();
#line 170 "/home/arduino/ArduinoApps/pid_test/sketch/sketch.ino"
void loop();
#line 32 "/home/arduino/ArduinoApps/pid_test/sketch/sketch.ino"
void setup()
{
    // -------------------------------------
    // 2.1 初始化串口
    // -------------------------------------

    Serial.begin(SERIAL_BAUDRATE);

    Serial.println();

    Serial.println("================================");
    Serial.println(" MOTOR PID LAB");
    Serial.println(" Arduino UNO Q");
    Serial.println("================================");


    // -------------------------------------
    // 2.2 初始化电机驱动
    // -------------------------------------

    bspMotorInit();

    Serial.println(
        "[Motor] Driver initialized."
    );

    Serial.println(
        "[Motor] Driver remains in sleep mode."
    );


    // -------------------------------------
    // 2.3 初始化编码器
    // -------------------------------------

    encoderReady = bspEncoderInit();

    if (encoderReady)
    {
        bspEncoderResetAll();

        Serial.println(
            "[Encoder] Initialized successfully."
        );
    }
    else
    {
        Serial.println(
            "[Encoder] Initialization failed."
        );
    }


    // -------------------------------------
    // 2.4 初始化速度 PID
    // -------------------------------------

    if (encoderReady)
    {
        speedPidReady = appSpeedPidInit();
    }

    if (speedPidReady)
    {
        Serial.println(
            "[PID] Dual wheel speed controller initialized."
        );

        Serial.println(
            "[PID] Control period: 10 ms."
        );
    }
    else
    {
        Serial.println(
            "[PID] Speed controller initialization failed."
        );
    }


    // -------------------------------------
    // 2.5 初始化 Router Bridge
    // -------------------------------------

    rpcReady = mcuRpcInit();

    if (rpcReady)
    {
        Serial.println(
            "[RPC] Initialized successfully."
        );

        Serial.print(
            "[RPC] Protocol version: "
        );

        Serial.println(
            MCU_RPC_VERSION
        );

        Serial.println(
            "[RPC] Motor control interfaces registered."
        );

        Serial.println(
            "[RPC] Speed PID interfaces registered."
        );
    }
    else
    {
        Serial.println(
            "[RPC] Initialization failed."
        );
    }


    // -------------------------------------
    // 2.6 系统状态
    // -------------------------------------

    Serial.println(
        "[System] Motor control service ready."
    );

    Serial.println(
        "[System] Driver remains disabled."
    );
}


// =====================================================
// 3. MCU 主循环
// =====================================================

/*
 * @description         : 执行 MCU 安全检查及速度 PID 控制
 * @return              : void，无返回值
 */
void loop()
{
    // -------------------------------------
    // 3.1 MCU 本地安全检查
    // -------------------------------------

    if (rpcReady)
    {
        mcuRpcUpdate();
    }


    // -------------------------------------
    // 3.2 双轮速度 PID
    // -------------------------------------

    if (speedPidReady)
    {
        appSpeedPidUpdate();
    }


    // -------------------------------------
    // 3.3 让出执行时间
    // -------------------------------------

    delay(1);
}
