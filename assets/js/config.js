/*
 * @description : Motor PID Lab 全局配置
 */

// =====================================================
// 1. 应用配置
// =====================================================

export const APP_CONFIG = Object.freeze({

    name: "Motor PID Lab",

    version: "0.3.0",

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

    // 默认目标速度
    defaultTargetRPM: 300 * 60 / (Math.PI * 65),

    defaultTargetMMPS: 300,

    // 目标速度变化率限制
    accelerationMMPS2: 300,

    // 前馈完整投入速度
    feedforwardRampMMPS: 300,

    // 闭环实际 PWM 上限
    outputLimit: 160,

    // 默认 PID 参数
    defaultKp: 1.5,

    defaultKi: 0.5,

    defaultKd: 0.0,

    // PID 参数上限
    maxKp: 50,

    maxKi: 100,

    maxKd: 10,

    // 控制指令确认超时
    commandTimeout: 3000,

    // 曲线显示时间
    chartWindow: 30000

});


// =====================================================
// 8. 死区前馈配置
// =====================================================

export const FEEDFORWARD_CONFIG = Object.freeze({

    // M1 右轮
    M1: 45,

    // M2 左轮
    M2: 40,

    min: 0,

    max: 100,

    step: 1

});


// =====================================================
// 9. 运动安全配置
// =====================================================

export const SAFETY_CONFIG = Object.freeze({

    heartbeatInterval: 200,

    controlTimeout: 800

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

    PID: "pid",

    LOGS: "logs",

    CONNECTION: "connection"

});