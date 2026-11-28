#line 1 "/home/arduino/ArduinoApps/pid_test/sketch/src/bsp/bsp_motor.cpp"
#include "bsp_motor.h"
#include "../config.h"

// =====================================================
// 1. 内部运行状态
// =====================================================

namespace
{

bool motorInitialized = false;

bool motorEnabled = false;


/*
 * @description         : 设置指定电机的底层 PWM 输出
 * @param - motor       : 0 为 M1，1 为 M2
 * @param - pwm         : PWM 控制量
 * @return              : void，无返回值
 */
void writeMotorPWM(uint8_t motor, int16_t pwm)
{
    uint8_t in1;
    uint8_t in2;

    if (motor == 0)
    {
        in1 = MOTOR1_IN1_PIN;
        in2 = MOTOR1_IN2_PIN;
    }
    else
    {
        in1 = MOTOR2_IN1_PIN;
        in2 = MOTOR2_IN2_PIN;
    }

    pwm = constrain(
        pwm,
        -MOTOR_PWM_MAX,
        MOTOR_PWM_MAX
    );

    if (pwm > 0)
    {
        analogWrite(in2, 0);
        analogWrite(in1, pwm);
    }
    else if (pwm < 0)
    {
        analogWrite(in1, 0);
        analogWrite(in2, -pwm);
    }
    else
    {
        analogWrite(in1, 0);
        analogWrite(in2, 0);
    }
}

}


// =====================================================
// 2. 电机初始化
// =====================================================

/*
 * @description         : 初始化 AT8833CQ 电机驱动
 *                      : 默认保持驱动器休眠
 * @return              : void，无返回值
 */
void bspMotorInit()
{
    // 预置 nSLEEP 为低电平
    digitalWrite(MOTOR_SLEEP_PIN, LOW);

    pinMode(MOTOR_SLEEP_PIN, OUTPUT);

    digitalWrite(MOTOR_SLEEP_PIN, LOW);

    // 初始化 M1
    pinMode(MOTOR1_IN1_PIN, OUTPUT);
    pinMode(MOTOR1_IN2_PIN, OUTPUT);

    // 初始化 M2
    pinMode(MOTOR2_IN1_PIN, OUTPUT);
    pinMode(MOTOR2_IN2_PIN, OUTPUT);

    // 初始化故障检测引脚
    pinMode(MOTOR_FAULT_PIN, INPUT);

    // 初始化 PWM 输出
    writeMotorPWM(0, 0);
    writeMotorPWM(1, 0);

    motorInitialized = true;
    motorEnabled = false;
}


// =====================================================
// 3. 故障检测
// =====================================================

/*
 * @description         : 检测 AT8833CQ 故障输出
 * @return              : true 表示检测到故障
 */
bool bspMotorFaultActive()
{
    if (!motorInitialized)
    {
        return true;
    }

    return digitalRead(MOTOR_FAULT_PIN) == LOW;
}


// =====================================================
// 4. 驱动器使能
// =====================================================

/*
 * @description         : 唤醒 AT8833CQ
 *                      : 唤醒前后均检查故障状态
 * @return              : true 表示成功
 */
bool bspMotorEnable()
{
    if (!motorInitialized)
    {
        return false;
    }

    // 唤醒前确保 PWM 为零
    bspMotorStopAll();

    if (bspMotorFaultActive())
    {
        return false;
    }

    // 唤醒驱动器
    digitalWrite(MOTOR_SLEEP_PIN, HIGH);

    delay(2);

    // 再次检查故障
    if (bspMotorFaultActive())
    {
        bspMotorDisable();
        return false;
    }

    motorEnabled = true;

    return true;
}


// =====================================================
// 5. 驱动器关闭
// =====================================================

/*
 * @description         : 停止电机并关闭驱动器
 * @return              : void，无返回值
 */
void bspMotorDisable()
{
    if (motorInitialized)
    {
        bspMotorStopAll();
    }

    digitalWrite(MOTOR_SLEEP_PIN, LOW);

    motorEnabled = false;
}


// =====================================================
// 6. 双轮停止
// =====================================================

/*
 * @description         : 停止左右两个电机
 * @return              : void，无返回值
 */
void bspMotorStopAll()
{
    if (!motorInitialized)
    {
        return;
    }

    writeMotorPWM(0, 0);
    writeMotorPWM(1, 0);
}


// =====================================================
// 7. 单轮 PWM 控制
// =====================================================

/*
 * @description         : 设置指定电机 PWM
 * @param - motor       : 0 为 M1 右轮，1 为 M2 左轮
 * @param - pwm         : PWM 范围 -255～255
 * @return              : void，无返回值
 */
void bspMotorSetPWM(uint8_t motor, int16_t pwm)
{
    if (!motorInitialized || motor >= MOTOR_COUNT)
    {
        return;
    }

    // 对 PWM 控制量进行限幅
    pwm = constrain(pwm, -MOTOR_PWM_MAX, MOTOR_PWM_MAX);
    
    // 根据硬件安装方向修正电机输出方向
    if (motor == 0 && MOTOR1_DIRECTION_INVERTED)
    {
        pwm = -pwm;
    }
    
    if (motor == 1 && MOTOR2_DIRECTION_INVERTED)
    {
        pwm = -pwm;
    }

    if (pwm == 0)
    {
        writeMotorPWM(motor, 0);
        return;
    }

    if (!motorEnabled)
    {
        return;
    }

    if (bspMotorFaultActive())
    {
        bspMotorDisable();
        return;
    }

    writeMotorPWM(motor, pwm);
}


// =====================================================
// 8. 驱动器状态
// =====================================================

/*
 * @description         : 获取驱动器使能状态
 * @return              : true 表示已使能
 */
bool bspMotorIsEnabled()
{
    return motorEnabled;
}