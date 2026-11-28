/*
 * @description : Motor PID Lab 应用入口
 *                负责模块初始化及运动控制生命周期管理
 */

import {

    APP_CONFIG,

    COMMUNICATION_CONFIG,

    MCU_STATUS,

    SAFETY_CONFIG,

    ROUTE_CONFIG

} from "./config.js";

import {

    getState,

    subscribe,

    setAppInitialized

} from "./core/store.js";

import {

    initializeRouter

} from "./core/router.js";

import {

    sendMessage,

    isSocketConnected

} from "./core/socket.js";

import {

    initializeMCUService

} from "./services/mcu-service.js";

import {

    initializeConnectionPage

} from "./pages/connection.js";

import {

    initializeMotorPage

} from "./pages/motor.js";

import {

    initializePIDPage

} from "./pages/pid.js";


// =====================================================
// 1. 应用运行状态
// =====================================================

const appState = {

    initialized: false,

    heartbeatTimer: null,

    currentRoute: null

};


// =====================================================
// 2. DOM 检查
// =====================================================

/*
 * @description : 验证应用基础 DOM
 * @return      : true 表示检查通过
 */

function validateDOM() {

    const requiredElements = [

        "app",

        "app-sidebar",

        "main-content",

        "page-container"

    ];

    return requiredElements.every((id) => {

        if (!document.getElementById(id)) {

            console.error(
                `[PID Lab] Missing DOM element: ${id}`
            );

            return false;

        }

        return true;

    });

}


// =====================================================
// 3. 应用信息初始化
// =====================================================

/*
 * @description : 初始化网页标题及应用信息
 */

function initializeAppInfo() {

    document.title =
        `${APP_CONFIG.name} | ${APP_CONFIG.platform}`;

    const root = document.getElementById("app");

    root.dataset.appName = APP_CONFIG.name;

    root.dataset.appVersion = APP_CONFIG.version;

    root.dataset.platform = APP_CONFIG.platform;

}


// =====================================================
// 4. 全局异常处理
// =====================================================

/*
 * @description : 注册前端全局异常监听
 */

function initializeErrorHandler() {

    window.addEventListener("error", (event) => {

        console.error(
            "[PID Lab] Runtime error:",
            event.message
        );

    });

    window.addEventListener(
        "unhandledrejection",
        (event) => {

            console.error(
                "[PID Lab] Promise rejection:",
                event.reason
            );

        }
    );

}


// =====================================================
// 5. 运动控制页面检查
// =====================================================

/*
 * @description : 检查页面是否允许持续运动控制
 * @param route : 当前页面路由
 * @return      : true 表示运动控制页面
 */

function isMotionPage(route) {

    return [

        ROUTE_CONFIG.MOTOR,

        ROUTE_CONFIG.PID

    ].includes(route);

}


// =====================================================
// 6. 控制心跳
// =====================================================

/*
 * @description : 向 Python 服务端发送控制心跳
 */

function sendMotionHeartbeat() {

    if (

        document.visibilityState !== "visible" ||

        !isSocketConnected() ||

        !isMotionPage(
            getState().app.currentPage
        ) ||

        getState().connection.mcu.status !==
            MCU_STATUS.CONNECTED

    ) {

        return;

    }

    try {

        sendMessage({

            version:
                COMMUNICATION_CONFIG.socketio.protocolVersion,

            type: "motion.heartbeat",

            timestamp: Date.now(),

            payload: {}

        });

    } catch (error) {

        console.debug(
            "[PID Lab] Heartbeat unavailable:",
            error.message
        );

    }

}


// =====================================================
// 7. 释放运动控制权
// =====================================================

/*
 * @description : 请求停止电机并释放客户端控制权
 */

function releaseMotionControl() {

    if (!isSocketConnected()) {

        return;

    }

    try {

        sendMessage({

            version:
                COMMUNICATION_CONFIG.socketio.protocolVersion,

            type: "motion.release",

            timestamp: Date.now(),

            payload: {}

        });

    } catch (error) {

        console.warn(
            "[PID Lab] Motion release failed:",
            error.message
        );

    }

}


// =====================================================
// 8. 运动安全初始化
// =====================================================

/*
 * @description : 初始化控制心跳和页面生命周期监听
 */

function initializeMotionSafety() {

    appState.currentRoute =
        getState().app.currentPage;

    appState.heartbeatTimer = window.setInterval(

        sendMotionHeartbeat,

        SAFETY_CONFIG.heartbeatInterval

    );

    // 离开当前控制页面时主动释放控制权

    subscribe((state) => {

        const nextRoute = state.app.currentPage;

        const previousRoute = appState.currentRoute;

        if (nextRoute === previousRoute) {

            return;

        }

        appState.currentRoute = nextRoute;

        if (isMotionPage(previousRoute)) {

            releaseMotionControl();

        }

    });

    // 网页进入后台时停止运动控制

    document.addEventListener(
        "visibilitychange",
        () => {

            if (document.visibilityState !== "visible") {

                releaseMotionControl();

            }

        }
    );

    // 网页关闭时尝试停止电机

    window.addEventListener(
        "pagehide",
        releaseMotionControl
    );

}


// =====================================================
// 9. 应用初始化
// =====================================================

/*
 * @description : 初始化前端全部业务模块
 */

function initializeApplication() {

    if (appState.initialized) {

        return;

    }

    if (!validateDOM()) {

        return;

    }

    initializeErrorHandler();

    initializeAppInfo();

    // 必须在路由初始化前创建动态页面

    if (!initializeMotorPage()) {

        console.error(
            "[PID Lab] Motor page initialization failed."
        );

        return;

    }

    if (!initializePIDPage()) {

        console.error(
            "[PID Lab] PID page initialization failed."
        );

        return;

    }

    initializeRouter();

    initializeMCUService();

    if (!initializeConnectionPage()) {

        console.error(
            "[PID Lab] Connection page initialization failed."
        );

        return;

    }

    initializeMotionSafety();

    setAppInitialized(true);

    appState.initialized = true;

    document.documentElement.dataset.appReady = "true";

    console.log(
        `[PID Lab] v${APP_CONFIG.version} initialized.`
    );

}


// =====================================================
// 10. 应用启动
// =====================================================

/*
 * @description : 等待 DOM 加载后启动应用
 */

function bootstrap() {

    if (document.readyState === "loading") {

        document.addEventListener(

            "DOMContentLoaded",

            initializeApplication,

            { once: true }

        );

    } else {

        initializeApplication();

    }

}

bootstrap();