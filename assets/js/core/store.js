/*
 * @description : Motor PID Lab 全局状态管理
 */

import {

    MCU_STATUS,

    MOTOR_CONFIG,

    MOTOR_LIST,

    PWM_CONFIG,

    PID_CONFIG,

    CALIBRATION_CONFIG,

    ROUTE_CONFIG

} from "../config.js";


// =====================================================
// 1. 状态定义
// =====================================================

export const SOCKET_STATUS = Object.freeze({

    DISCONNECTED: "disconnected",

    CONNECTING: "connecting",

    CONNECTED: "connected",

    ERROR: "error"

});

export const CALIBRATION_STATUS = Object.freeze({

    IDLE: "idle",

    RUNNING: "running",

    COMPLETED: "completed",

    CANCELLED: "cancelled",

    ERROR: "error"

});


// =====================================================
// 2. 数据验证
// =====================================================

/*
 * @description : 递归冻结状态对象
 * @return      : 冻结后的对象
 */
function deepFreeze(value) {

    if (
        value === null ||
        typeof value !== "object" ||
        Object.isFrozen(value)
    ) {

        return value;

    }

    Object.values(value).forEach(deepFreeze);

    return Object.freeze(value);

}


/*
 * @description : 验证电机编号
 */
function validateMotorId(motorId) {

    if (!Object.prototype.hasOwnProperty.call(
        MOTOR_CONFIG,
        motorId
    )) {

        throw new Error(
            `[Store] Invalid motor ID: ${motorId}`
        );

    }

}


/*
 * @description : 验证有限数值
 */
function validateFiniteNumber(value, fieldName) {

    if (
        typeof value !== "number" ||
        !Number.isFinite(value)
    ) {

        throw new TypeError(
            `[Store] Invalid number: ${fieldName}`
        );

    }

}


/*
 * @description : 验证整数或空值
 */
function validateIntegerOrNull(value, fieldName) {

    if (value !== null && !Number.isInteger(value)) {

        throw new TypeError(
            `[Store] Invalid integer: ${fieldName}`
        );

    }

}


/*
 * @description : 验证有符号 PWM
 */
function validateSignedPWM(value) {

    if (
        !Number.isInteger(value) ||
        Math.abs(value) > PWM_CONFIG.max
    ) {

        throw new RangeError(
            "[Store] Signed PWM out of range."
        );

    }

}


/*
 * @description : 验证对象类型
 */
function validateObject(value, name) {

    if (
        value === null ||
        typeof value !== "object" ||
        Array.isArray(value)
    ) {

        throw new TypeError(
            `[Store] Invalid object: ${name}`
        );

    }

}


// =====================================================
// 3. 电机初始状态
// =====================================================

/*
 * @description : 创建电机状态
 * @return      : 电机状态对象
 */
function createMotorState(motor) {

    return {

        id: motor.id,

        index: motor.index,

        side: motor.side,

        label: motor.label,

        pwm: 0,

        encoderCount: null,

        cps: null,

        rpm: null,

        direction: "stopped",

        enabled: false

    };

}


/*
 * @description : 创建双轮初始状态
 * @return      : 双轮状态集合
 */
function createInitialMotors() {

    return Object.fromEntries(

        MOTOR_LIST.map((motor) => [

            motor.id,

            createMotorState(motor)

        ])

    );

}


// =====================================================
// 4. PID 初始状态
// =====================================================

/*
 * @description : 创建指定电机 PID 状态
 * @return      : PID 状态对象
 */
function createPIDState(motor) {

    return {

        id: motor.id,

        enabled: false,

        mode: "stop",

        targetRPM: 0,

        actualRPM: null,

        errorRPM: null,

        kp: null,

        ki: null,

        kd: null,

        outputPWM: 0

    };

}


/*
 * @description : 创建双轮 PID 初始状态
 * @return      : 双轮 PID 状态集合
 */
function createInitialPID() {

    return Object.fromEntries(

        MOTOR_LIST.map((motor) => [

            motor.id,

            createPIDState(motor)

        ])

    );

}


// =====================================================
// 5. 应用初始状态
// =====================================================

/*
 * @description : 创建全局初始状态
 * @return      : 应用状态对象
 */
function createInitialState() {

    return {

        app: {

            initialized: false,

            currentPage: ROUTE_CONFIG.DASHBOARD

        },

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

        motors: createInitialMotors(),

        // 保留旧实验页面兼容状态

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

        pid: createInitialPID(),

        telemetry: {

            lastUpdatedAt: null,

            sampleCount: 0

        }

    };

}


let state = deepFreeze(createInitialState());

const listeners = new Set();


// =====================================================
// 6. Store 核心接口
// =====================================================

/*
 * @description : 向订阅者广播状态变化
 */
function notifyListeners(previousState) {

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


/*
 * @description : 更新全局状态
 */
function updateState(updater) {

    const previousState = state;

    const nextState = updater(previousState);

    if (nextState === previousState) {

        return;

    }

    state = deepFreeze(nextState);

    notifyListeners(previousState);

}


/*
 * @description : 获取当前全局状态
 * @return      : 只读状态对象
 */
export function getState() {

    return state;

}


/*
 * @description : 订阅全局状态变化
 * @return      : 取消订阅函数
 */
export function subscribe(listener) {

    if (typeof listener !== "function") {

        throw new TypeError(
            "[Store] Listener must be a function."
        );

    }

    listeners.add(listener);

    return function unsubscribe() {

        listeners.delete(listener);

    };

}


// =====================================================
// 7. 应用状态
// =====================================================

/*
 * @description : 设置应用初始化状态
 */
export function setAppInitialized(initialized) {

    if (typeof initialized !== "boolean") {

        throw new TypeError(
            "[Store] Invalid initialization state."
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
 * @description : 设置当前页面
 */
export function setCurrentPage(page) {

    if (!Object.values(ROUTE_CONFIG).includes(page)) {

        throw new Error(
            `[Store] Invalid route: ${page}`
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


// =====================================================
// 8. 通信状态
// =====================================================

/*
 * @description : 更新 Socket.IO 状态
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
 * @description : 更新 MCU 连接状态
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
 * @description : 记录 Socket.IO 消息接收时间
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
 * @description : 更新 MCU 心跳时间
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


// =====================================================
// 9. 电机遥测状态
// =====================================================

/*
 * @description : 更新指定电机实时遥测
 * @param motorId : M1 或 M2
 * @param values  : 电机状态数据
 */
export function setMotorTelemetry(motorId, values) {

    validateMotorId(motorId);

    validateObject(values, "motor telemetry");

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

        switch (key) {

            case "pwm":

                validateSignedPWM(value);

                break;

            case "encoderCount":

                validateIntegerOrNull(value, key);

                break;

            case "cps":

            case "rpm":

                if (value !== null) {

                    validateFiniteNumber(value, key);

                }

                break;

            case "direction":

                if (![

                    "forward",

                    "reverse",

                    "stopped",

                    "unknown"

                ].includes(value)) {

                    throw new Error(
                        "[Store] Invalid motor direction."
                    );

                }

                break;

            case "enabled":

                if (typeof value !== "boolean") {

                    throw new TypeError(
                        "[Store] Invalid motor enabled state."
                    );

                }

                break;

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

            sampleCount:
                current.telemetry.sampleCount + 1

        }

    }));

}


// =====================================================
// 10. 编码器实验状态兼容接口
// =====================================================

/*
 * @description : 更新旧编码器实验页面状态
 */
export function setCalibrationState(values) {

    validateObject(values, "calibration state");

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

            if (!Object.values(
                CALIBRATION_STATUS
            ).includes(value)) {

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
                    "[Store] Invalid revolutions."
                );

            }

        } else if (key === "pwm") {

            if (
                !Number.isInteger(value) ||
                value < PWM_CONFIG.min ||
                value > PWM_CONFIG.max
            ) {

                throw new RangeError(
                    "[Store] Invalid experiment PWM."
                );

            }

        } else if ([

            "startCount",

            "endCount",

            "deltaCount"

        ].includes(key)) {

            validateIntegerOrNull(value, key);

        } else if (key === "measuredCPR") {

            if (value !== null) {

                validateFiniteNumber(value, key);

                if (value <= 0) {

                    throw new RangeError(
                        "[Store] CPR must be positive."
                    );

                }

            }

        } else if ([

            "startedAt",

            "completedAt"

        ].includes(key)) {

            if (value !== null) {

                validateFiniteNumber(value, key);

            }

        } else if (key === "error") {

            if (
                value !== null &&
                typeof value !== "string"
            ) {

                throw new TypeError(
                    "[Store] Invalid error message."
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


// =====================================================
// 11. PID 状态
// =====================================================

/*
 * @description : 更新指定电机 PID 实时状态
 * @param motorId : 电机编号
 * @param values  : PID 参数及运行状态
 */
export function setPIDState(motorId, values) {

    validateMotorId(motorId);

    validateObject(values, "PID state");

    const allowedFields = [

        "enabled",

        "mode",

        "targetRPM",

        "actualRPM",

        "errorRPM",

        "kp",

        "ki",

        "kd",

        "outputPWM"

    ];

    const gainLimits = {

        kp: PID_CONFIG.maxKp,

        ki: PID_CONFIG.maxKi,

        kd: PID_CONFIG.maxKd

    };

    for (const [key, value] of Object.entries(values)) {

        if (!allowedFields.includes(key)) {

            throw new Error(
                `[Store] Unsupported PID field: ${key}`
            );

        }

        if (key === "enabled") {

            if (typeof value !== "boolean") {

                throw new TypeError(
                    "[Store] Invalid PID enabled state."
                );

            }

        } else if (key === "mode") {

            if (!["stop", "pwm", "pid"].includes(value)) {

                throw new Error(
                    "[Store] Invalid control mode."
                );

            }

        } else if (key === "outputPWM") {

            validateSignedPWM(value);

        } else {

            if (value === null) {

                continue;

            }

            validateFiniteNumber(value, key);

            if (
                key === "targetRPM" &&
                (
                    value < PID_CONFIG.minTargetRPM ||
                    value > PID_CONFIG.maxTargetRPM
                )
            ) {

                throw new RangeError(
                    "[Store] Target RPM out of range."
                );

            }

            if (
                Object.prototype.hasOwnProperty.call(
                    gainLimits,
                    key
                ) &&
                (
                    value < 0 ||
                    value > gainLimits[key]
                )
            ) {

                throw new RangeError(
                    `[Store] ${key} out of range.`
                );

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


// =====================================================
// 12. Store 重置
// =====================================================

/*
 * @description : 重置全局状态
 */
export function resetStore() {

    const previousState = state;

    state = deepFreeze(createInitialState());

    notifyListeners(previousState);

}