
/*
 * @description         : Motor PID Lab 全局状态管理模块
 *                      : 统一管理应用、通信、电机、编码器及 PID 状态
 */


import {
    MCU_STATUS,
    MOTOR_CONFIG,
    MOTOR_LIST,
    PWM_CONFIG,
    CALIBRATION_CONFIG,
    ROUTE_CONFIG
} from "../config.js";


// =========================================
// 1. 状态常量定义
// =========================================

/*
 * @description         : Socket.IO 连接状态定义
 * @return              : Socket.IO 状态常量
 */

export const SOCKET_STATUS = Object.freeze({

    DISCONNECTED: "disconnected",

    CONNECTING: "connecting",

    CONNECTED: "connected",

    ERROR: "error"

});


/*
 * @description         : CPR 标定状态定义
 * @return              : 标定状态常量
 */

export const CALIBRATION_STATUS = Object.freeze({

    IDLE: "idle",

    RUNNING: "running",

    COMPLETED: "completed",

    CANCELLED: "cancelled",

    ERROR: "error"

});


// =========================================
// 2. 内部辅助函数
// =========================================

/*
 * @description         : 递归冻结对象，防止外部直接修改状态
 * @param - value       : 需要冻结的对象或数组
 * @return              : 冻结后的对象
 */

function deepFreeze(value) {

    if (
        value === null ||
        typeof value !== "object" ||
        Object.isFrozen(value)
    ) {
        return value;
    }

    Object.values(value).forEach((item) => {

        deepFreeze(item);

    });

    return Object.freeze(value);

}


/*
 * @description         : 验证电机编号是否有效
 * @param - motorId     : 电机编号 M1 或 M2
 * @return              : void，无返回值；无效时抛出异常
 */

function validateMotorId(motorId) {

    if (!Object.prototype.hasOwnProperty.call(MOTOR_CONFIG, motorId)) {

        throw new Error(
            `[Store] Invalid motor ID: ${motorId}`
        );

    }

}


/*
 * @description         : 验证数值是否为有效有限数字
 * @param - value       : 待验证数值
 * @param - fieldName   : 参数名称
 * @return              : void，无返回值；无效时抛出异常
 */

function validateFiniteNumber(value, fieldName) {

    if (typeof value !== "number" || !Number.isFinite(value)) {

        throw new TypeError(
            `[Store] Invalid number: ${fieldName}`
        );

    }

}


/*
 * @description         : 验证数值是否为整数或 null
 * @param - value       : 待验证数值
 * @param - fieldName   : 参数名称
 * @return              : void，无返回值
 */

function validateIntegerOrNull(value, fieldName) {

    if (value === null) {
        return;
    }

    if (!Number.isInteger(value)) {

        throw new TypeError(
            `[Store] Invalid integer: ${fieldName}`
        );

    }

}


// =========================================
// 3. 初始电机状态
// =========================================

/*
 * @description         : 创建单个电机的初始状态
 * @param - motor       : 电机硬件配置
 * @return              : 电机初始状态对象
 */

function createMotorState(motor) {

    return {

        id: motor.id,

        index: motor.index,

        side: motor.side,

        label: motor.label,

        // 当前 PWM 输出
        pwm: 0,

        // 编码器累计计数
        encoderCount: null,

        // 编码器每秒计数
        cps: null,

        // 实际转速
        rpm: null,

        // 电机方向
        direction: "stopped",

        // 电机运行状态
        enabled: false

    };

}


/*
 * @description         : 创建左右轮统一初始状态
 * @return              : M1 和 M2 电机状态集合
 */

function createInitialMotors() {

    return Object.fromEntries(

        MOTOR_LIST.map((motor) => [

            motor.id,

            createMotorState(motor)

        ])

    );

}


// =========================================
// 4. 初始 PID 状态
// =========================================

/*
 * @description         : 创建单个电机的 PID 初始状态
 * @param - motor       : 电机硬件配置
 * @return              : PID 初始状态对象
 */

function createPIDState(motor) {

    return {

        id: motor.id,

        // PID 是否启用
        enabled: false,

        // 目标转速 RPM
        targetRPM: 0,

        // 比例系数
        kp: null,

        // 积分系数
        ki: null,

        // 微分系数
        kd: null,

        // PID 输出 PWM
        outputPWM: 0

    };

}


/*
 * @description         : 创建左右轮 PID 初始状态
 * @return              : 左右轮 PID 状态集合
 */

function createInitialPID() {

    return Object.fromEntries(

        MOTOR_LIST.map((motor) => [

            motor.id,

            createPIDState(motor)

        ])

    );

}


// =========================================
// 5. 全局初始状态
// =========================================

/*
 * @description         : 创建应用全局初始状态
 * @return              : 完整的应用状态对象
 */

function createInitialState() {

    return {

        // 应用状态
        app: {

            initialized: false,

            currentPage: ROUTE_CONFIG.DASHBOARD

        },


        // 通信状态
        connection: {

            socketio: {

                status: SOCKET_STATUS.DISCONNECTED,

                lastConnectedAt: null,

                lastMessageAt: null,

                reconnectAttempts: 0

            },

            mcu: {

                status: MCU_STATUS.DISCONNECTED,

                lastHeartbeatAt: null

            }

        },


        // 左右轮电机状态
        motors: createInitialMotors(),


        // CPR 标定状态
        calibration: {

            status: CALIBRATION_STATUS.IDLE,

            motorId: null,

            targetRevolutions:
                CALIBRATION_CONFIG.defaultRevolutions,

            pwm: CALIBRATION_CONFIG.defaultPWM,

            startCount: null,

            endCount: null,

            deltaCount: null,

            measuredCPR: null,

            startedAt: null,

            completedAt: null,

            error: null

        },


        // 左右轮 PID 状态
        pid: createInitialPID(),


        // 实时数据状态
        telemetry: {

            lastUpdatedAt: null,

            sampleCount: 0

        }

    };

}


// =========================================
// 6. Store 核心状态
// =========================================

/*
 * @description         : 保存全局状态及订阅者集合
 * @return              : 内部状态管理对象
 */

let state = deepFreeze(createInitialState());

const listeners = new Set();


// =========================================
// 7. 状态更新核心函数
// =========================================

/*
 * @description         : 提交新的全局状态并通知所有订阅者
 * @param - updater     : 根据旧状态生成新状态的函数
 * @return              : void，无返回值
 */

function updateState(updater) {

    const previousState = state;

    const nextState = updater(previousState);

    if (nextState === previousState) {
        return;
    }

    // 冻结新状态，防止外部直接修改
    state = deepFreeze(nextState);

    // 通知所有订阅者
    listeners.forEach((listener) => {

        try {

            listener(state, previousState);

        } catch (error) {

            console.error(
                "[Store] Subscriber error:",
                error
            );

        }

    });

}


// =========================================
// 8. 获取当前状态
// =========================================

/*
 * @description         : 获取当前全局状态快照
 * @return              : 当前只读状态对象
 */

export function getState() {

    return state;

}


// =========================================
// 9. 订阅状态变化
// =========================================

/*
 * @description         : 注册全局状态变化监听器
 * @param - listener    : 状态变化回调函数
 * @return              : 取消订阅的函数
 */

export function subscribe(listener) {

    if (typeof listener !== "function") {

        throw new TypeError(
            "[Store] Listener must be a function."
        );

    }

    listeners.add(listener);

    // 返回取消订阅函数
    return function unsubscribe() {

        listeners.delete(listener);

    };

}


// =========================================
// 10. 更新应用状态
// =========================================

/*
 * @description         : 设置应用初始化状态
 * @param - initialized : 是否完成初始化
 * @return              : void，无返回值
 */

export function setAppInitialized(initialized) {

    if (typeof initialized !== "boolean") {

        throw new TypeError(
            "[Store] initialized must be boolean."
        );

    }

    updateState((current) => ({

        ...current,

        app: {

            ...current.app,

            initialized

        }

    }));

}


/*
 * @description         : 更新当前页面
 * @param - page        : 页面路由名称
 * @return              : void，无返回值
 */

export function setCurrentPage(page) {

    const validRoutes = Object.values(ROUTE_CONFIG);

    if (!validRoutes.includes(page)) {

        throw new Error(
            `[Store] Invalid page route: ${page}`
        );

    }

    updateState((current) => ({

        ...current,

        app: {

            ...current.app,

            currentPage: page

        }

    }));

}


// =========================================
// 11. 更新通信状态
// =========================================

/*
 * @description         : 更新 Socket.IO 连接状态
 * @param - status      : Socket.IO 连接状态
 * @return              : void，无返回值
 */

export function setSocketIOStatus(status) {

    if (!Object.values(SOCKET_STATUS).includes(status)) {

        throw new Error(
            `[Store] Invalid Socket.IO status: ${status}`
        );

    }

    updateState((current) => ({

        ...current,

        connection: {

            ...current.connection,

            socketio: {

                ...current.connection.socketio,

                status,

                lastConnectedAt:
                    status === SOCKET_STATUS.CONNECTED
                        ? Date.now()
                        : current.connection.socketio.lastConnectedAt

            }

        }

    }));

}


/*
 * @description         : 更新 MCU 连接状态
 * @param - status      : MCU 连接状态
 * @return              : void，无返回值
 */

export function setMCUStatus(status) {

    if (!Object.values(MCU_STATUS).includes(status)) {

        throw new Error(
            `[Store] Invalid MCU status: ${status}`
        );

    }

    updateState((current) => ({

        ...current,

        connection: {

            ...current.connection,

            mcu: {

                ...current.connection.mcu,

                status

            }

        }

    }));

}


/*
 * @description         : 更新 Socket.IO 最近一次接收数据的时间
 * @param - timestamp   : 数据接收时间，默认当前时间
 * @return              : void，无返回值
 */

export function markSocketIOMessageReceived(
    timestamp = Date.now()
) {

    validateFiniteNumber(timestamp, "timestamp");

    updateState((current) => ({

        ...current,

        connection: {

            ...current.connection,

            socketio: {

                ...current.connection.socketio,

                lastMessageAt: timestamp

            }

        }

    }));

}


/*
 * @description         : 更新 MCU 最近一次心跳时间
 * @param - timestamp   : 心跳时间，默认当前时间
 * @return              : void，无返回值
 */

export function setMCUHeartbeat(timestamp = Date.now()) {

    validateFiniteNumber(timestamp, "timestamp");

    updateState((current) => ({

        ...current,

        connection: {

            ...current.connection,

            mcu: {

                ...current.connection.mcu,

                lastHeartbeatAt: timestamp

            }

        }

    }));

}


// =========================================
// 12. 更新电机及编码器状态
// =========================================

/*
 * @description         : 更新指定电机的实时状态
 * @param - motorId     : 电机编号 M1 或 M2
 * @param - values      : 需要更新的电机数据
 * @return              : void，无返回值
 */

export function setMotorTelemetry(motorId, values) {

    validateMotorId(motorId);

    if (
        values === null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {

        throw new TypeError(
            "[Store] Motor telemetry must be an object."
        );

    }

    const allowedFields = [

        "pwm",

        "encoderCount",

        "cps",

        "rpm",

        "direction",

        "enabled"

    ];

    for (const [key, value] of Object.entries(values)) {

        if (!allowedFields.includes(key)) {

            throw new Error(
                `[Store] Unsupported motor field: ${key}`
            );

        }

        if (key === "pwm") {

            if (
                !Number.isInteger(value) ||
                value < PWM_CONFIG.min ||
                value > PWM_CONFIG.max
            ) {

                throw new RangeError(
                    "[Store] PWM out of range."
                );

            }

        } else if (key === "encoderCount") {

            validateIntegerOrNull(value, key);

        } else if (key === "cps" || key === "rpm") {

            if (value !== null) {
                validateFiniteNumber(value, key);
            }

        } else if (key === "direction") {

            if (
                !["forward", "reverse", "stopped", "unknown"].includes(value)
            ) {

                throw new Error(
                    "[Store] Invalid motor direction."
                );

            }

        } else if (key === "enabled") {

            if (typeof value !== "boolean") {

                throw new TypeError(
                    "[Store] enabled must be boolean."
                );

            }

        }

    }

    updateState((current) => ({

        ...current,

        motors: {

            ...current.motors,

            [motorId]: {

                ...current.motors[motorId],

                ...values

            }

        },

        telemetry: {

            lastUpdatedAt: Date.now(),

            sampleCount: current.telemetry.sampleCount + 1

        }

    }));

}


// =========================================
// 13. 更新 CPR 标定状态
// =========================================

/*
 * @description         : 更新编码器 CPR 标定状态
 * @param - values      : 标定状态及结果数据
 * @return              : void，无返回值
 */

export function setCalibrationState(values) {

    if (
        values === null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {

        throw new TypeError(
            "[Store] Calibration state must be an object."
        );

    }

    const allowedFields = [

        "status",

        "motorId",

        "targetRevolutions",

        "pwm",

        "startCount",

        "endCount",

        "deltaCount",

        "measuredCPR",

        "startedAt",

        "completedAt",

        "error"

    ];

    for (const [key, value] of Object.entries(values)) {

        if (!allowedFields.includes(key)) {

            throw new Error(
                `[Store] Unsupported calibration field: ${key}`
            );

        }

        if (key === "status") {

            if (!Object.values(CALIBRATION_STATUS).includes(value)) {

                throw new Error(
                    "[Store] Invalid calibration status."
                );

            }

        } else if (key === "motorId") {

            if (value !== null) {
                validateMotorId(value);
            }

        } else if (key === "targetRevolutions") {

            if (
                !Number.isInteger(value) ||
                value < CALIBRATION_CONFIG.minRevolutions ||
                value > CALIBRATION_CONFIG.maxRevolutions
            ) {

                throw new RangeError(
                    "[Store] Invalid calibration revolutions."
                );

            }

        } else if (key === "pwm") {

            if (
                !Number.isInteger(value) ||
                value < PWM_CONFIG.min ||
                value > PWM_CONFIG.max
            ) {

                throw new RangeError(
                    "[Store] Calibration PWM out of range."
                );

            }

        } else if (
            key === "startCount" ||
            key === "endCount" ||
            key === "deltaCount"
        ) {

            validateIntegerOrNull(value, key);

        } else if (key === "measuredCPR") {

            if (value !== null) {

                validateFiniteNumber(value, key);

                if (value <= 0) {

                    throw new RangeError(
                        "[Store] CPR must be greater than zero."
                    );

                }

            }

        } else if (key === "startedAt" || key === "completedAt") {

            if (value !== null) {
                validateFiniteNumber(value, key);
            }

        } else if (key === "error") {

            if (value !== null && typeof value !== "string") {

                throw new TypeError(
                    "[Store] Calibration error must be a string or null."
                );

            }

        }

    }

    updateState((current) => ({

        ...current,

        calibration: {

            ...current.calibration,

            ...values

        }

    }));

}


// =========================================
// 14. 更新 PID 状态
// =========================================

/*
 * @description         : 更新指定电机的 PID 参数和运行状态
 * @param - motorId     : 电机编号 M1 或 M2
 * @param - values      : PID 参数及输出状态
 * @return              : void，无返回值
 */

export function setPIDState(motorId, values) {

    validateMotorId(motorId);

    if (
        values === null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {

        throw new TypeError(
            "[Store] PID state must be an object."
        );

    }

    const allowedFields = [

        "enabled",

        "targetRPM",

        "kp",

        "ki",

        "kd",

        "outputPWM"

    ];

    for (const [key, value] of Object.entries(values)) {

        if (!allowedFields.includes(key)) {

            throw new Error(
                `[Store] Unsupported PID field: ${key}`
            );

        }

        if (key === "enabled") {

            if (typeof value !== "boolean") {

                throw new TypeError(
                    "[Store] PID enabled must be boolean."
                );

            }

        } else if (key === "outputPWM") {

            if (
                !Number.isInteger(value) ||
                value < PWM_CONFIG.min ||
                value > PWM_CONFIG.max
            ) {

                throw new RangeError(
                    "[Store] PID output PWM out of range."
                );

            }

        } else {

            if (value !== null) {

                validateFiniteNumber(value, key);

                if (value < 0) {

                    throw new RangeError(
                        `[Store] ${key} cannot be negative.`
                    );

                }

            }

        }

    }

    updateState((current) => ({

        ...current,

        pid: {

            ...current.pid,

            [motorId]: {

                ...current.pid[motorId],

                ...values

            }

        }

    }));

}


// =========================================
// 15. 重置全局状态
// =========================================

/*
 * @description         : 重置所有全局状态为初始值
 *                      : 仅用于应用重置或开发调试
 * @return              : void，无返回值
 */

export function resetStore() {

    const previousState = state;

    state = deepFreeze(createInitialState());

    listeners.forEach((listener) => {

        try {

            listener(state, previousState);

        } catch (error) {

            console.error(
                "[Store] Subscriber error:",
                error
            );

        }

    });

}
