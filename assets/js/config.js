/*
 * @description : Motor PID Lab 全局配置
 */

// =====================================================
// 1. 应用配置
// =====================================================

export const APP_CONFIG = Object.freeze({

    name: "Motor PID Lab",

    version: "0.2.0",

    platform: "Arduino UNO Q",

    description: "Robot Base Motor Control & PID Tuning"

});


// =====================================================
// 2. 通信配置
// =====================================================

export const COMMUNICATION_CONFIG = Object.freeze({

    transport: "socket.io",

    socketio: Object.freeze({

        url: window.location.origin,

        path: "/socket.io",

        namespace: "/",

        transports: Object.freeze([
            "websocket"
        ]),

        autoConnect: false,

        reconnectEnabled: true,

        reconnectInterval: 1000,

        reconnectIntervalMax: 5000,

        reconnectAttempts: Infinity,

        connectionTimeout: 5000,

        protocolVersion: 1,

        events: Object.freeze({

            command: "pid.command",

            message: "pid.message"

        })

    }),

    http: Object.freeze({

        baseUrl: "",

        timeout: 5000,

        endpoints: Object.freeze({

            health: "/api/health"

        })

    })

});


// =====================================================
// 3. MCU 状态
// =====================================================

export const MCU_STATUS = Object.freeze({

    DISCONNECTED: "disconnected",

    CONNECTING: "connecting",

    CONNECTED: "connected",

    ERROR: "error"

});


// =====================================================
// 4. 电机配置
// =====================================================

export const MOTOR_CONFIG = Object.freeze({

    M1: Object.freeze({

        id: "M1",

        index: 0,

        side: "right",

        label: "右轮"

    }),

    M2: Object.freeze({

        id: "M2",

        index: 1,

        side: "left",

        label: "左轮"

    })

});


export const MOTOR_LIST = Object.freeze([

    MOTOR_CONFIG.M1,

    MOTOR_CONFIG.M2

]);


// =====================================================
// 5. 硬件配置
// =====================================================

export const HARDWARE_CONFIG = Object.freeze({

    motor: Object.freeze({

        ratedVoltage: 12,

        noLoadRPM: 136,

        gearRatio: 118

    }),

    chassis: Object.freeze({

        wheelDiameter: 65,

        wheelBase: 153.5

    }),

    encoder: Object.freeze({

        cpr: 3304

    })

});


// =====================================================
// 6. PWM 配置
// =====================================================

export const PWM_CONFIG = Object.freeze({

    min: 0,

    max: 255,

    default: 64

});


// =====================================================
// 7. PID 配置
// =====================================================

export const PID_CONFIG = Object.freeze({

    // MCU 控制周期，单位 ms

    controlInterval: 10,

    // 目标转速范围

    minTargetRPM: -120,

    maxTargetRPM: 120,

    defaultTargetRPM: 30,

    // 默认 PID 参数

    defaultKp: 3.0,

    defaultKi: 0.5,

    defaultKd: 0.0,

    // PID 参数上限

    maxKp: 50,

    maxKi: 100,

    maxKd: 10,

    // 控制指令确认超时

    commandTimeout: 3000,

    // 曲线显示时间，单位 ms

    chartWindow: 30000

});


// =====================================================
// 8. 运动安全配置
// =====================================================

export const SAFETY_CONFIG = Object.freeze({

    heartbeatInterval: 200,

    controlTimeout: 800

});


// =====================================================
// 9. 编码器实验页面兼容配置
// =====================================================

export const CALIBRATION_CONFIG = Object.freeze({

    defaultRevolutions: 20,

    minRevolutions: 1,

    maxRevolutions: 500,

    timeout: 60000,

    defaultPWM: 64

});


// =====================================================
// 10. 遥测配置
// =====================================================

export const TELEMETRY_CONFIG = Object.freeze({

    refreshInterval: 100,

    maxDataPoints: 300,

    chartEnabled: true

});


// =====================================================
// 11. 页面路由
// =====================================================

export const ROUTE_CONFIG = Object.freeze({

    DASHBOARD: "dashboard",

    MOTOR: "motor",

    CALIBRATION: "calibration",

    PID: "pid",

    LOGS: "logs",

    CONNECTION: "connection"

});