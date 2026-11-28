/*
 * @description         : Motor PID Lab 前端应用入口
 *                      : 负责应用初始化、模块启动及全局生命周期管理
 */

// =========================================
// 1. 导入基础模块
// =========================================

import {
    initializeRouter
} from "./core/router.js";

import {
    setAppInitialized
} from "./core/store.js";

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
    APP_CONFIG
} from "./config.js";


// =========================================
// 2. 应用运行状态
// =========================================

const appState = {

    initialized: false,

    version: APP_CONFIG.version

};


// =========================================
// 3. DOM 初始化检查
// =========================================

/*
 * @description         : 检查应用所需的 DOM 元素
 * @return              : true 表示正常，false 表示异常
 */

function validateDOM() {

    const requiredElements = [

        "app",

        "app-sidebar",

        "main-content",

        "page-container"

    ];

    for (const id of requiredElements) {

        const element = document.getElementById(id);

        if (!element) {

            console.error(
                `[PID Lab] Missing DOM element: #${id}`
            );

            return false;

        }

    }

    return true;

}


// =========================================
// 4. 应用基础信息初始化
// =========================================

/*
 * @description         : 初始化应用基础信息
 * @return              : void，无返回值
 */

function initializeAppInfo() {

    document.title =
        `${APP_CONFIG.name} | ${APP_CONFIG.platform}`;

    const appRoot = document.getElementById("app");

    appRoot.dataset.appName = APP_CONFIG.name;

    appRoot.dataset.appVersion = APP_CONFIG.version;

    appRoot.dataset.platform = APP_CONFIG.platform;

}


// =========================================
// 5. 全局异常监听
// =========================================

/*
 * @description         : 注册全局 JavaScript 异常监听
 * @return              : void，无返回值
 */

function initializeErrorHandler() {

    window.addEventListener("error", (event) => {

        console.error(
            "[PID Lab] Runtime Error:",
            event.message,
            event.filename,
            event.lineno
        );

    });

    window.addEventListener("unhandledrejection", (event) => {

        console.error(
            "[PID Lab] Unhandled Promise Rejection:",
            event.reason
        );

    });

}


// =========================================
// 6. 初始化前端基础模块
// =========================================

/*
 * @description         : 初始化前端基础模块
 *                      : 必须先创建业务页面，再初始化路由
 * @return              : true 表示初始化成功
 */

function initializeCoreModules() {

    initializeErrorHandler();

    // 首先创建 Motor 页面 DOM
    // 避免用户直接通过 #motor 进入时路由找不到页面

    const motorInitialized = initializeMotorPage();

    if (!motorInitialized) {

        console.error(
            "[PID Lab] Motor Control initialization failed."
        );

        return false;

    }

    // 初始化路由
    initializeRouter();

    // 初始化 MCU 通信服务
    initializeMCUService();

    console.log(
        "[PID Lab] Core modules initialized."
    );

    return true;

}


// =========================================
// 7. 初始化业务页面
// =========================================

/*
 * @description         : 初始化其他业务页面
 * @return              : true 表示初始化成功
 */

function initializePages() {

    // 初始化 Connection Lab
    const connectionInitialized =
        initializeConnectionPage();

    if (!connectionInitialized) {

        console.error(
            "[PID Lab] Connection Lab initialization failed."
        );

        return false;

    }

    console.log(
        "[PID Lab] Connection Lab initialized."
    );

    return true;

}


// =========================================
// 8. 应用初始化
// =========================================

/*
 * @description         : 执行 Motor PID Lab 应用初始化
 * @return              : void，无返回值
 */

function initializeApplication() {

    console.log("================================");

    console.log(" MOTOR PID LAB");

    console.log(" Application Initializing");

    console.log("================================");

    // 防止重复初始化
    if (appState.initialized) {

        console.warn(
            "[PID Lab] Application already initialized."
        );

        return;

    }

    // 检查页面 DOM
    if (!validateDOM()) {

        console.error(
            "[PID Lab] Application initialization failed."
        );

        return;

    }

    // 初始化应用信息
    initializeAppInfo();

    // 初始化前端基础模块
    const coreInitialized = initializeCoreModules();

    if (!coreInitialized) {

        return;

    }

    // 初始化业务页面
    const pagesInitialized = initializePages();

    if (!pagesInitialized) {

        console.error(
            "[PID Lab] Application page initialization failed."
        );

        return;

    }

    // 更新全局应用状态
    setAppInitialized(true);

    appState.initialized = true;

    // 设置应用就绪状态
    document.documentElement.dataset.appReady = "true";

    console.log("[PID Lab] DOM validated.");

    console.log("[PID Lab] Router initialized.");

    console.log("[PID Lab] MCU Service initialized.");

    console.log("[PID Lab] Motor Control initialized.");

    console.log("[PID Lab] Application initialized.");

    console.log(
        `[PID Lab] Version: ${appState.version}`
    );

    console.log("================================");

}


// =========================================
// 9. 前端启动入口
// =========================================

/*
 * @description         : 等待 DOM 加载完成后启动应用
 * @return              : void，无返回值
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


// =========================================
// 10. 启动前端应用
// =========================================

bootstrap();