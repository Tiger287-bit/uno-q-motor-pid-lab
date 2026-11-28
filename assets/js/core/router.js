
/*
 * @description         : Motor PID Lab 前端路由管理模块
 *                      : 负责页面导航、路由切换及页面状态同步
 */

import { ROUTE_CONFIG } from "../config.js";

import {
    getState,
    setCurrentPage
} from "./store.js";


// =========================================
// 1. 页面路由元数据
// =========================================

/*
 * @description         : 定义各页面的标题及所属导航分组
 * @return              : 页面路由元数据
 */

const ROUTE_META = Object.freeze({

    [ROUTE_CONFIG.DASHBOARD]: {
        eyebrow: "WORKSPACE",
        title: "系统总览"
    },

    [ROUTE_CONFIG.MOTOR]: {
        eyebrow: "MOTOR CONTROL",
        title: "电机控制"
    },

    [ROUTE_CONFIG.CALIBRATION]: {
        eyebrow: "ENCODER",
        title: "编码器标定"
    },

    [ROUTE_CONFIG.PID]: {
        eyebrow: "CONTROL SYSTEM",
        title: "PID 调试"
    },

    [ROUTE_CONFIG.LOGS]: {
        eyebrow: "SYSTEM",
        title: "系统日志"
    },

    // Socket.IO 通信测试
    [ROUTE_CONFIG.CONNECTION]: {
        eyebrow: "SYSTEM",
        title: "通信测试"
    }

});


// =========================================
// 2. 路由运行状态
// =========================================

/*
 * @description         : 保存路由模块运行状态
 * @return              : 路由运行状态对象
 */

const routerState = {

    initialized: false,

    currentRoute: null

};


// =========================================
// 3. 检查路由是否合法
// =========================================

/*
 * @description         : 验证路由是否存在于全局配置
 * @param - route       : 待验证的路由名称
 * @return              : true 表示合法，false 表示非法
 */

function isValidRoute(route) {

    return Object.values(ROUTE_CONFIG).includes(route);

}


// =========================================
// 4. 获取页面 DOM
// =========================================

/*
 * @description         : 根据路由名称查找对应页面
 * @param - route       : 页面路由名称
 * @return              : 对应的 DOM 元素，不存在时返回 null
 */

function getPageElement(route) {

    const pages = document.querySelectorAll("[data-page]");

    for (const page of pages) {

        if (page.dataset.page === route) {

            return page;

        }

    }

    return null;

}


// =========================================
// 5. 读取当前 URL 路由
// =========================================

/*
 * @description         : 从浏览器 URL Hash 中获取路由
 * @return              : 当前路由名称
 */

function getRouteFromHash() {

    return window.location.hash.replace(/^#/, "");

}


// =========================================
// 6. 更新导航栏状态
// =========================================

/*
 * @description         : 根据当前路由更新导航栏选中状态
 * @param - route       : 当前激活的路由名称
 * @return              : void，无返回值
 */

function updateNavigation(route) {

    const navigationItems = document.querySelectorAll(
        "[data-route]"
    );

    navigationItems.forEach((item) => {

        const isActive = item.dataset.route === route;

        // 更新选中样式
        item.classList.toggle("is-active", isActive);

        // 更新无障碍属性
        if (isActive) {

            item.setAttribute("aria-current", "page");

        } else {

            item.removeAttribute("aria-current");

        }

    });

}


// =========================================
// 7. 更新顶部页面标题
// =========================================

/*
 * @description         : 根据当前路由更新顶部标题
 * @param - route       : 当前路由名称
 * @return              : void，无返回值
 */

function updatePageHeader(route) {

    const metadata = ROUTE_META[route];

    if (!metadata) {
        return;
    }

    const eyebrow = document.getElementById("header-eyebrow");

    const title = document.getElementById("header-title");

    if (eyebrow) {

        eyebrow.textContent = metadata.eyebrow;

    }

    if (title) {

        title.textContent = metadata.title;

    }

}


// =========================================
// 8. 渲染指定页面
// =========================================

/*
 * @description         : 根据路由显示对应页面并隐藏其他页面
 * @param - route       : 目标页面路由
 * @return              : true 表示切换成功，false 表示切换失败
 */

function renderRoute(route) {

    // 检查路由是否合法
    if (!isValidRoute(route)) {

        console.warn(
            `[Router] Invalid route: ${route}`
        );

        return false;

    }

    // 查找目标页面
    const targetPage = getPageElement(route);

    if (!targetPage) {

        console.warn(
            `[Router] Page not implemented: ${route}`
        );

        return false;

    }

    // 获取所有页面
    const pages = document.querySelectorAll("[data-page]");

    // 显示目标页面，隐藏其他页面
    pages.forEach((page) => {

        const isActive = page === targetPage;

        page.hidden = !isActive;

        page.setAttribute(
            "aria-hidden",
            String(!isActive)
        );

    });

    // 更新导航栏
    updateNavigation(route);

    // 更新顶部标题
    updatePageHeader(route);

    // 同步全局 Store
    if (getState().app.currentPage !== route) {

        setCurrentPage(route);

    }

    // 更新路由运行状态
    routerState.currentRoute = route;

    console.log(
        `[Router] Page switched: ${route}`
    );

    return true;

}


// =========================================
// 9. 页面导航接口
// =========================================

/*
 * @description         : 导航到指定页面
 * @param - route       : 目标页面路由名称
 * @return              : true 表示导航成功，false 表示失败
 */

export function navigateTo(route) {

    // 检查路由是否合法
    if (!isValidRoute(route)) {

        console.warn(
            `[Router] Unknown route: ${route}`
        );

        return false;

    }

    // 检查页面是否已经实现
    if (!getPageElement(route)) {

        console.warn(
            `[Router] Page not available: ${route}`
        );

        return false;

    }

    // 更新浏览器 URL
    const targetHash = `#${route}`;

    if (window.location.hash !== targetHash) {

        window.location.hash = route;

    }

    // 执行页面切换
    return renderRoute(route);

}


// =========================================
// 10. 处理导航点击事件
// =========================================

/*
 * @description         : 监听侧边栏导航点击事件
 * @param - event       : 浏览器点击事件
 * @return              : void，无返回值
 */

function handleNavigationClick(event) {

    const target = event.target.closest("[data-route]");

    if (!target) {
        return;
    }

    // 忽略尚未开放的导航项目
    if (
        target.hasAttribute("disabled") ||
        target.getAttribute("aria-disabled") === "true"
    ) {

        return;

    }

    const route = target.dataset.route;

    if (!route) {
        return;
    }

    // 阻止浏览器默认跳转
    event.preventDefault();

    navigateTo(route);

}


// =========================================
// 11. 处理 URL 路由变化
// =========================================

/*
 * @description         : 监听浏览器 Hash 变化
 *                      : 支持浏览器前进、后退和手动修改 URL
 * @return              : void，无返回值
 */

function handleHashChange() {

    const route = getRouteFromHash();

    // 检查目标路由
    if (
        !isValidRoute(route) ||
        !getPageElement(route)
    ) {

        console.warn(
            `[Router] Route unavailable: ${route}`
        );

        // 返回默认 Dashboard
        const defaultRoute = ROUTE_CONFIG.DASHBOARD;

        window.history.replaceState(
            null,
            "",
            `#${defaultRoute}`
        );

        renderRoute(defaultRoute);

        return;

    }

    renderRoute(route);

}


// =========================================
// 12. 初始化路由
// =========================================

/*
 * @description         : 初始化前端路由管理器
 *                      : 注册导航事件并恢复当前页面
 * @return              : void，无返回值
 */

export function initializeRouter() {

    // 防止重复初始化
    if (routerState.initialized) {

        console.warn(
            "[Router] Router already initialized."
        );

        return;

    }

    // 注册导航点击事件
    document.addEventListener(
        "click",
        handleNavigationClick
    );

    // 注册 URL Hash 变化事件
    window.addEventListener(
        "hashchange",
        handleHashChange
    );

    // 获取当前 URL 路由
    let initialRoute = getRouteFromHash();

    // 检查当前路由是否有效
    if (
        !isValidRoute(initialRoute) ||
        !getPageElement(initialRoute)
    ) {

        initialRoute = ROUTE_CONFIG.DASHBOARD;

        // 修正浏览器 URL
        window.history.replaceState(
            null,
            "",
            `#${initialRoute}`
        );

    }

    // 显示初始页面
    renderRoute(initialRoute);

    // 标记路由初始化完成
    routerState.initialized = true;

    console.log("[Router] Router initialized.");

}
