
/*
 * @description         : Motor PID Lab 全局配置模块
 *                      : 统一管理应用、通信、硬件及业务参数
 */


// =========================================
// 1. 应用基础配置
// =========================================

export const APP_CONFIG = Object.freeze({

    name: "Motor PID Lab",

    version: "0.1.0",

    platform: "Arduino UNO Q",

    description: "Robot Base Motor Control & PID Tuning"

});


// =========================================
// 2. 通信配置
// =========================================

/*
 * @description         : 官方 WebUI Brick 通信配置
 *                      : Socket.IO 负责实时通信
 *                      : HTTP 负责普通接口请求
 */

export const COMMUNICATION_CONFIG = Object.freeze({

    // 当前通信方式
    transport: "socket.io",


    // -------------------------------------
    // 2.1 Socket.IO 通信配置
    // -------------------------------------

    socketio: Object.freeze({

        // 使用当前网页所在服务器地址
        url: window.location.origin,

        // Socket.IO 服务路径
        path: "/socket.io",

        // Socket.IO 命名空间
        namespace: "/",

        // 底层传输方式
        transports: Object.freeze([

            "websocket"

        ]),

        // 是否自动建立连接
        autoConnect: false,

        // 是否启用自动重连
        reconnectEnabled: true,

        // 初始重连间隔，单位 ms
        reconnectInterval: 1000,

        // 最大重连间隔，单位 ms
        reconnectIntervalMax: 5000,

        // 最大重连次数
        reconnectAttempts: Infinity,

        // 单次连接超时时间，单位 ms
        connectionTimeout: 5000,

        // 应用通信协议版本
        protocolVersion: 1,

        // Socket.IO 业务事件
        events: Object.freeze({

            // Browser -> Python
            command: "pid.command",

            // Python -> Browser
            message: "pid.message"

        })

    }),


    // -------------------------------------
    // 2.2 HTTP API 配置
    // -------------------------------------

    http: Object.freeze({

        // 使用当前 WebUI 服务地址
        baseUrl: "",

        // HTTP 请求超时时间，单位 ms
        timeout: 5000,

        // HTTP API 路径
        endpoints: Object.freeze({

            // 服务健康状态查询
            health: "/api/health"

        })

    })

});


// =========================================
// 3. MCU 连接状态
// =========================================

/*
 * @description         : MCU 业务通信状态定义
 */

export const MCU_STATUS = Object.freeze({

    DISCONNECTED: "disconnected",

    CONNECTING: "connecting",

    CONNECTED: "connected",

    ERROR: "error"

});


// =========================================
// 4. 电机配置
// =========================================

/*
 * @description         : 电机编号与底盘物理位置映射
 */

export const MOTOR_CONFIG = Object.freeze({

    // M1 右轮
    M1: Object.freeze({

        id: "M1",

        index: 0,

        side: "right",

        label: "右轮"

    }),

    // M2 左轮
    M2: Object.freeze({

        id: "M2",

        index: 1,

        side: "left",

        label: "左轮"

    })

});


// =========================================
// 5. 电机列表
// =========================================

/*
 * @description         : 统一管理左右轮电机配置
 */

export const MOTOR_LIST = Object.freeze([

    MOTOR_CONFIG.M1,

    MOTOR_CONFIG.M2

]);


// =========================================
// 6. 硬件参数配置
// =========================================

/*
 * @description         : 电机、差速底盘及编码器参数
 */

export const HARDWARE_CONFIG = Object.freeze({

    // -------------------------------------
    // 6.1 电机参数
    // -------------------------------------

    motor: Object.freeze({

        // 电机额定电压，单位 V
        ratedVoltage: 12,

        // 电机参考空载转速，单位 RPM
        noLoadRPM: 136,

        // 电机减速比
        gearRatio: 118

    }),


    // -------------------------------------
    // 6.2 差速底盘参数
    // -------------------------------------

    chassis: Object.freeze({

        // 车轮直径，单位 mm
        wheelDiameter: 65,

        // 左右轮中心距离，单位 mm
        wheelBase: 153.5

    }),


    // -------------------------------------
    // 6.3 编码器参数
    // -------------------------------------

    encoder: Object.freeze({

        // 理论参考 CPR
        referenceCPR: 3304,

        // 是否已经完成实测标定
        calibrated: false

    })

});


// =========================================
// 7. PWM 配置
// =========================================

/*
 * @description         : 电机 PWM 输出范围及默认测试值
 */

export const PWM_CONFIG = Object.freeze({

    // 最小 PWM
    min: 0,

    // 最大 PWM
    max: 255,

    // 默认测试 PWM
    default: 64

});


// =========================================
// 8. 编码器标定配置
// =========================================

/*
 * @description         : 编码器 CPR 标定参数
 */

export const CALIBRATION_CONFIG = Object.freeze({

    // 默认标定圈数
    defaultRevolutions: 20,

    // 最小标定圈数
    minRevolutions: 1,

    // 最大标定圈数
    maxRevolutions: 500,

    // 标定超时时间，单位 ms
    timeout: 60000,

    // 默认标定 PWM
    defaultPWM: 64

});


// =========================================
// 9. 实时遥测配置
// =========================================

/*
 * @description         : 实时数据监控及图表配置
 */

export const TELEMETRY_CONFIG = Object.freeze({

    // 目标数据刷新间隔，单位 ms
    refreshInterval: 100,

    // 图表最大数据点数量
    maxDataPoints: 300,

    // 是否启用实时图表
    chartEnabled: true

});


// =========================================
// 10. 页面路由配置
// =========================================

/*
 * @description         : Motor PID Lab 页面路由定义
 */

export const ROUTE_CONFIG = Object.freeze({

    // 系统总览
    DASHBOARD: "dashboard",

    // 电机控制
    MOTOR: "motor",

    // 编码器标定
    CALIBRATION: "calibration",

    // PID 调试
    PID: "pid",

    // 系统日志
    LOGS: "logs",

    // 通信测试
    CONNECTION: "connection"

});
