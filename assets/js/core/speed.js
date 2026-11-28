/*
 * @description : 轮速单位转换工具
 */

import {
    HARDWARE_CONFIG
} from "../config.js";


// =====================================================
// 1. 轮速转换参数
// =====================================================

export const WHEEL_CIRCUMFERENCE_MM =
    Math.PI * HARDWARE_CONFIG.chassis.wheelDiameter;

export const RPM_TO_MMPS =
    WHEEL_CIRCUMFERENCE_MM / 60;


// =====================================================
// 2. RPM 转 mm/s
// =====================================================

/*
 * @description : 将电机转速转换为车轮线速度
 * @param rpm   : 电机转速
 * @return      : 线速度，单位 mm/s
 */
export function rpmToMmps(rpm) {

    if (!Number.isFinite(rpm)) {
        return null;
    }

    return rpm * RPM_TO_MMPS;

}


// =====================================================
// 3. mm/s 转 RPM
// =====================================================

/*
 * @description : 将车轮线速度转换为电机转速
 * @param mmps  : 线速度
 * @return      : 电机转速，单位 RPM
 */
export function mmpsToRpm(mmps) {

    if (!Number.isFinite(mmps)) {
        return null;
    }

    return mmps / RPM_TO_MMPS;

}


// =====================================================
// 4. 统一速度数据
// =====================================================

/*
 * @description : 转换 MCU 速度遥测数据
 * @param data  : 单轮遥测对象
 * @return      : 双单位速度数据
 */
export function getWheelSpeed(data = {}) {

    const targetRPM =
        data.target_rpm ?? null;

    const actualRPM =
        data.actual_rpm ?? data.rpm ?? null;

    const errorRPM =
        data.error_rpm ?? null;

    return {

        targetRPM,

        actualRPM,

        errorRPM,

        targetMMPS: rpmToMmps(targetRPM),

        actualMMPS: rpmToMmps(actualRPM),

        errorMMPS: rpmToMmps(errorRPM)

    };

}


// =====================================================
// 5. 数值格式化
// =====================================================

/*
 * @description : 格式化速度及控制指标
 * @param value : 输入数值
 * @param digits : 小数位数
 * @return      : 格式化字符串
 */
export function formatMetric(value, digits = 2) {

    return Number.isFinite(value)

        ? value.toFixed(digits)

        : "--";

}