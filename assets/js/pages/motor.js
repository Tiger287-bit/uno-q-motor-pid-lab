
/*
 * @description         : Motor PID Lab 电机控制页面
 *                      : 负责双轮 PWM 控制、驱动器管理及实时遥测
 */

// =========================================
// 1. 导入基础模块
// =========================================

import {
    MCU_STATUS,
    PWM_CONFIG,
    HARDWARE_CONFIG
} from "../config.js";

import {
    getState,
    subscribe
} from "../core/store.js";

import {
    sendMCUCommand,
    sendMotorPWM,
    stopMotor,
    stopAllMotors,
    requestTelemetry,
    subscribeMCUEvent,
    MCU_EVENTS
} from "../services/mcu-service.js";


// =========================================
// 2. 页面运行状态
// =========================================

const pageState = {

    initialized: false,

    root: null,

    driverEnabled: null,

    driverFault: false,

    direction: {
        M1: "forward",
        M2: "forward"
    },

    draftPWM: {
        M1: PWM_CONFIG.default,
        M2: PWM_CONFIG.default
    },

    telemetry: {
        motors: {
            M1: {},
            M2: {}
        }
    },

    unsubscribers: []

};


// =========================================
// 3. 页面模板
// =========================================

/*
 * @description         : 创建单个电机控制卡片
 * @param motorId       : M1 或 M2
 * @param subtitle      : 英文副标题
 * @param label         : 电机中文名称
 * @return              : string，电机卡片 HTML
 */

function createMotorCard(motorId, subtitle, label) {

    const prefix = motorId.toLowerCase();

    return `

        <article class="motor-wheel-card"
                 data-motor-card="${motorId}">

            <header class="motor-wheel-header">

                <div>

                    <p class="motor-wheel-subtitle">
                        ${subtitle}
                    </p>

                    <h3>${motorId} · ${label}</h3>

                </div>

                <span class="motor-wheel-state"
                      id="${prefix}-state">
                    待机
                </span>

            </header>

            <div class="motor-wheel-metrics">

                <div class="motor-metric">

                    <span class="motor-metric-label">
                        实际 PWM
                    </span>

                    <strong class="motor-metric-value"
                            id="${prefix}-pwm">
                        0
                    </strong>

                    <span class="motor-metric-unit">
                        / 255
                    </span>

                </div>

                <div class="motor-metric">

                    <span class="motor-metric-label">
                        编码器频率
                    </span>

                    <strong class="motor-metric-value"
                            id="${prefix}-cps">
                        --
                    </strong>

                    <span class="motor-metric-unit">
                        CPS
                    </span>

                </div>

                <div class="motor-metric">

                    <span class="motor-metric-label">
                        转速估算
                    </span>

                    <strong class="motor-metric-value"
                            id="${prefix}-rpm">
                        --
                    </strong>

                    <span class="motor-metric-unit">
                        RPM
                    </span>

                </div>

                <div class="motor-metric">

                    <span class="motor-metric-label">
                        累计编码器计数
                    </span>

                    <strong class="motor-metric-value"
                            id="${prefix}-count">
                        --
                    </strong>

                </div>

            </div>

            <div class="motor-control-section">

                <label class="motor-control-label">
                    电机旋转方向
                </label>

                <div class="motor-direction-group">

                    <button type="button"
                            class="motor-direction-button is-active"
                            data-action="set-direction"
                            data-motor="${motorId}"
                            data-direction="forward">

                        <span>↑</span>
                        正转

                    </button>

                    <button type="button"
                            class="motor-direction-button"
                            data-action="set-direction"
                            data-motor="${motorId}"
                            data-direction="reverse">

                        <span>↓</span>
                        反转

                    </button>

                </div>

            </div>

            <div class="motor-control-section">

                <div class="motor-pwm-header">

                    <label class="motor-control-label">
                        PWM 输出
                    </label>

                    <strong class="motor-pwm-value"
                            id="${prefix}-pwm-value">
                        ${PWM_CONFIG.default}
                    </strong>

                </div>

                <input type="range"
                       class="motor-pwm-slider"
                       min="${PWM_CONFIG.min}"
                       max="${PWM_CONFIG.max}"
                       step="1"
                       value="${PWM_CONFIG.default}"
                       data-pwm-slider="${motorId}">

                <div class="motor-pwm-scale">

                    <span>0</span>
                    <span>64</span>
                    <span>128</span>
                    <span>192</span>
                    <span>255</span>

                </div>

                <input type="number"
                       class="motor-pwm-number"
                       min="${PWM_CONFIG.min}"
                       max="${PWM_CONFIG.max}"
                       step="1"
                       value="${PWM_CONFIG.default}"
                       data-pwm-number="${motorId}">

            </div>

            <div class="motor-wheel-actions">

                <button type="button"
                        class="motor-control-button is-primary"
                        data-action="apply-pwm"
                        data-motor="${motorId}">
                    应用 PWM
                </button>

                <button type="button"
                        class="motor-control-button"
                        data-action="stop-motor"
                        data-motor="${motorId}">
                    停止${label}
                </button>

            </div>

        </article>

    `;

}


/*
 * @description         : 创建完整电机页面
 * @return              : string，页面 HTML
 */

function createMotorPageHTML() {

    return `

        <section class="page-view motor-page"
                 id="page-motor"
                 data-page="motor"
                 hidden
                 aria-hidden="true">

            <div class="page-header">

                <div class="page-header-info">

                    <span class="page-eyebrow">
                        MOTOR CONTROL / PWM
                    </span>

                    <h2 class="page-title">
                        双轮电机控制
                    </h2>

                    <p class="page-description">
                        独立控制左右轮 PWM、方向及驱动器状态。
                    </p>

                </div>

            </div>

            <div class="page-body motor-control-body">

                <section class="motor-control-toolbar">

                    <div class="motor-control-toolbar-header">

                        <div>

                            <h3>驱动器管理</h3>

                            <p>AT8833CQ / Dual Motor Driver</p>

                        </div>

                        <div class="motor-control-statuses">

                            <span id="motor-page-mcu-status"
                                  class="motor-status-badge is-offline">
                                MCU 未连接
                            </span>

                            <span id="motor-page-driver-status"
                                  class="motor-status-badge is-idle">
                                驱动器休眠
                            </span>

                        </div>

                    </div>

                    <div class="motor-control-actions">

                        <button type="button"
                                class="motor-control-button is-primary"
                                data-action="enable-driver">
                            使能驱动器
                        </button>

                        <button type="button"
                                class="motor-control-button"
                                data-action="disable-driver">
                            关闭驱动器
                        </button>

                        <button type="button"
                                class="motor-control-button"
                                data-action="stop-all">
                            双轮停止
                        </button>

                        <button type="button"
                                class="motor-control-button is-danger"
                                data-action="emergency-stop">
                            紧急停止
                        </button>

                        <button type="button"
                                class="motor-control-button"
                                data-action="refresh-telemetry">
                            刷新数据
                        </button>

                    </div>

                    <div class="motor-telemetry-meta">

                        <span>
                            采样频率

                            <strong id="motor-sample-rate">--</strong>
                            Hz
                        </span>

                        <span>
                            RPC 延迟

                            <strong id="motor-rpc-latency">--</strong>
                            ms
                        </span>

                        <span>
                            参考 CPR

                            <strong id="motor-reference-cpr">
                                ${HARDWARE_CONFIG.encoder.referenceCPR}
                            </strong>

                        </span>

                    </div>

                </section>

                <section class="motor-wheel-grid">

                    ${createMotorCard(
                        "M1",
                        "RIGHT WHEEL",
                        "右轮"
                    )}

                    ${createMotorCard(
                        "M2",
                        "LEFT WHEEL",
                        "左轮"
                    )}

                </section>

                <section class="motor-control-toolbar">

                    <div class="motor-console-header">

                        <h3>控制台反馈</h3>

                        <span class="motor-console-indicator">
                            LIVE
                        </span>

                    </div>

                    <div id="motor-command-status"
                         class="motor-command-status"
                         data-level="info">
                        等待操作
                    </div>

                    <div id="motor-fault-warning"
                         class="motor-fault-warning"
                         hidden>

                        <span>驱动器故障</span>

                        <p>
                            AT8833CQ 检测到 nFAULT 异常。
                            驱动器已进入安全关闭状态。
                            请检查硬件后重新使能。
                        </p>

                    </div>

                    <p class="motor-safety-note">
                        首次测试建议将机器人架空。
                        确认电机方向、驱动器状态和编码器反馈后再进行地面测试。
                    </p>

                </section>

            </div>

        </section>

    `;

}


// =========================================
// 4. 页面样式加载
// =========================================

/*
 * @description         : 动态加载电机页面 CSS
 * @return              : void，无返回值
 */

function loadMotorStyles() {

    if (
        document.querySelector(
            'link[data-module="motor-page"]'
        )
    ) {

        return;

    }

    const link = document.createElement("link");

    link.rel = "stylesheet";

    link.dataset.module = "motor-page";

    link.href = new URL(
        "../../css/pages/motor.css",
        import.meta.url
    ).href;

    document.head.appendChild(link);

}


// =========================================
// 5. 页面状态辅助函数
// =========================================

/*
 * @description         : 判断 MCU 是否已经连接
 * @return              : bool，连接状态
 */

function isMCUConnected() {

    return (
        getState().connection.mcu.status ===
        MCU_STATUS.CONNECTED
    );

}


/*
 * @description         : 判断驱动器是否已经使能
 * @return              : bool，驱动器状态
 */

function isDriverEnabled() {

    return pageState.driverEnabled === true;

}


/*
 * @description         : 格式化数值
 * @param value         : 原始数值
 * @param digits        : 小数位数
 * @return              : string，格式化结果
 */

function formatMetric(value, digits = 1) {

    if (
        value === null ||
        value === undefined ||
        !Number.isFinite(Number(value))
    ) {

        return "--";

    }

    return Number(value).toFixed(digits);

}


/*
 * @description         : 根据 CPS 计算电机转速
 * @param cps           : 编码器每秒计数
 * @return              : number 或 null，带方向的 RPM
 */

function calculateRPM(cps) {

    const cpr = Number(
        HARDWARE_CONFIG.encoder.referenceCPR
    );

    if (
        cps === null ||
        cps === undefined ||
        !Number.isFinite(Number(cps)) ||
        !Number.isFinite(cpr) ||
        cpr <= 0
    ) {

        return null;

    }

    return Number(cps) * 60 / cpr;

}


/*
 * @description         : 更新控制台反馈
 * @param message       : 提示信息
 * @param level         : 提示级别
 * @return              : void，无返回值
 */

function setCommandStatus(message, level = "info") {

    const element = pageState.root?.querySelector(
        "#motor-command-status"
    );

    if (!element) return;

    element.textContent = message;

    element.dataset.level = level;

}


// =========================================
// 6. PWM 输入管理
// =========================================

/*
 * @description         : 更新指定电机 PWM 目标值
 * @param motorId       : M1 或 M2
 * @param value         : PWM 数值
 * @return              : void，无返回值
 */

function updateDraftPWM(motorId, value) {

    if (!["M1", "M2"].includes(motorId)) return;

    const pwm = Number.parseInt(value, 10);

    if (!Number.isFinite(pwm)) return;

    const normalized = Math.max(
        PWM_CONFIG.min,
        Math.min(PWM_CONFIG.max, pwm)
    );

    pageState.draftPWM[motorId] = normalized;

    const root = pageState.root;

    const slider = root.querySelector(
        `[data-pwm-slider="${motorId}"]`
    );

    const number = root.querySelector(
        `[data-pwm-number="${motorId}"]`
    );

    const valueElement = root.querySelector(
        `#${motorId.toLowerCase()}-pwm-value`
    );

    if (slider) slider.value = normalized;

    if (number) number.value = normalized;

    if (valueElement) {

        valueElement.textContent = normalized;

    }

}


/*
 * @description         : 处理 PWM 输入事件
 * @param event         : 浏览器输入事件
 * @return              : void，无返回值
 */

function handlePWMInput(event) {

    const target = event.target;

    const motorId =
        target.dataset.pwmSlider ||
        target.dataset.pwmNumber;

    if (!motorId) return;

    updateDraftPWM(
        motorId,
        target.value
    );

}


// =========================================
// 7. 遥测数据处理
// =========================================

/*
 * @description         : 合并单个电机遥测数据
 * @param motorId       : M1 或 M2
 * @param incoming      : MCU 返回的电机遥测数据
 * @return              : object，合并后的电机状态
 */

function mergeMotorTelemetry(motorId, incoming) {

    const current =
        pageState.telemetry.motors[motorId] ?? {};

    const encoderCount =
        incoming.encoder_count ??
        incoming.count ??
        current.encoder_count ??
        current.count ??
        null;

    const merged = {

        ...current,

        ...incoming,

        encoder_count: encoderCount,

        count: encoderCount

    };

    // 后端暂未提供 PWM 时，保留 ACK 中的实际 PWM
    if (
        typeof incoming.pwm !== "number" ||
        !Number.isFinite(incoming.pwm)
    ) {

        merged.pwm = current.pwm ?? 0;

    }

    // 后端暂未提供运行状态时，保留 ACK 中的状态
    if (typeof incoming.enabled !== "boolean") {

        merged.enabled = current.enabled ?? false;

    }

    // 后端暂未提供方向时，保留原有方向
    if (
        !["forward", "reverse", "stopped"].includes(
            incoming.direction
        )
    ) {

        merged.direction =
            current.direction ?? "stopped";

    }

    return merged;

}


/*
 * @description         : 处理 MCU 实时遥测事件
 * @param event         : MCU Service 遥测事件
 * @return              : void，无返回值
 */

function handleTelemetry(event) {

    // MCU Service 统一事件结构：
    // { payload, timestamp, receivedAt }

    const payload =
        event?.payload ?? event;

    if (
        !payload ||
        typeof payload !== "object" ||
        !payload.motors ||
        typeof payload.motors !== "object" ||
        Array.isArray(payload.motors)
    ) {

        return;

    }

    const motors = {

        ...pageState.telemetry.motors

    };

    ["M1", "M2"].forEach((motorId) => {

        const incoming = payload.motors[motorId];

        if (
            !incoming ||
            typeof incoming !== "object" ||
            Array.isArray(incoming)
        ) {

            return;

        }

        motors[motorId] = mergeMotorTelemetry(
            motorId,
            incoming
        );

        if (
            ["forward", "reverse"].includes(
                incoming.direction
            )
        ) {

            pageState.direction[motorId] =
                incoming.direction;

        }

    });

    // 合并顶层遥测信息，不覆盖已有电机状态
    pageState.telemetry = {

        ...pageState.telemetry,

        ...payload,

        motors

    };

    if (typeof payload.driver_enabled === "boolean") {

        pageState.driverEnabled =
            payload.driver_enabled;

    }

    if (typeof payload.driver_fault === "boolean") {

        pageState.driverFault =
            payload.driver_fault;

    }

    renderMotorPage();

}


/*
 * @description         : 获取单个电机遥测数据
 * @param motorId       : M1 或 M2
 * @return              : object，电机数据
 */

function getMotorTelemetry(motorId) {

    return (
        pageState.telemetry.motors?.[motorId] ?? {}
    );

}


// =========================================
// 8. 电机数据渲染
// =========================================

/*
 * @description         : 更新单个电机的实时数据显示
 * @param motorId       : M1 或 M2
 * @return              : void，无返回值
 */

function renderMotor(motorId) {

    const data = getMotorTelemetry(motorId);

    const prefix = motorId.toLowerCase();

    const rpm =
        data.rpm ??
        calculateRPM(data.cps);

    const values = {

        [`${prefix}-pwm`]:
            formatMetric(
                Math.abs(Number(data.pwm ?? 0)),
                0
            ),

        [`${prefix}-cps`]:
            formatMetric(data.cps, 1),

        [`${prefix}-rpm`]:
            formatMetric(rpm, 1),

        [`${prefix}-count`]:
            data.encoder_count ??
            data.count ??
            "--"

    };

    Object.entries(values).forEach(([id, value]) => {

        const element = pageState.root.querySelector(
            `#${id}`
        );

        if (element) {

            element.textContent = value;

        }

    });

    const stateElement = pageState.root.querySelector(
        `#${prefix}-state`
    );

    if (stateElement) {

        const running =
            data.enabled === true ||
            Math.abs(Number(data.pwm ?? 0)) > 0;

        stateElement.textContent = running
            ? "运行中"
            : "待机";

    }

    pageState.root.querySelectorAll(
        `[data-action="set-direction"][data-motor="${motorId}"]`
    ).forEach((button) => {

        button.classList.toggle(
            "is-active",
            button.dataset.direction ===
            pageState.direction[motorId]
        );

    });

}


// =========================================
// 9. 页面整体渲染
// =========================================

/*
 * @description         : 刷新整个电机控制页面
 * @return              : void，无返回值
 */

function renderMotorPage() {

    if (!pageState.root) return;

    const connected = isMCUConnected();

    const enabled = isDriverEnabled();

    const mcuStatus = pageState.root.querySelector(
        "#motor-page-mcu-status"
    );

    const driverStatus = pageState.root.querySelector(
        "#motor-page-driver-status"
    );

    const faultWarning = pageState.root.querySelector(
        "#motor-fault-warning"
    );

    // MCU 状态
    mcuStatus.textContent = connected
        ? "MCU 已连接"
        : "MCU 未连接";

    mcuStatus.className = connected
        ? "motor-status-badge is-online"
        : "motor-status-badge is-offline";

    // 驱动器状态
    if (pageState.driverFault) {

        driverStatus.textContent = "驱动器故障";

        driverStatus.className =
            "motor-status-badge is-fault";

    } else if (enabled) {

        driverStatus.textContent = "驱动器已使能";

        driverStatus.className =
            "motor-status-badge is-online";

    } else {

        driverStatus.textContent = "驱动器休眠";

        driverStatus.className =
            "motor-status-badge is-idle";

    }

    faultWarning.hidden = !pageState.driverFault;

    // 采样频率
    pageState.root.querySelector(
        "#motor-sample-rate"
    ).textContent = formatMetric(
        pageState.telemetry.sample_rate_hz,
        1
    );

    // RPC 延迟
    pageState.root.querySelector(
        "#motor-rpc-latency"
    ).textContent = formatMetric(
        pageState.telemetry.rpc_latency_ms,
        2
    );

    // 驱动器控制权限
    const enableButton = pageState.root.querySelector(
        '[data-action="enable-driver"]'
    );

    const disableButton = pageState.root.querySelector(
        '[data-action="disable-driver"]'
    );

    enableButton.disabled =
        !connected || enabled || pageState.driverFault;

    disableButton.disabled =
        !connected || !enabled;

    // 连接相关操作
    [
        '[data-action="stop-all"]',
        '[data-action="emergency-stop"]',
        '[data-action="refresh-telemetry"]',
        '[data-action="stop-motor"]'
    ].forEach((selector) => {

        pageState.root.querySelectorAll(selector).forEach(
            (element) => {

                element.disabled = !connected;

            }
        );

    });

    // 需要驱动器使能的操作
    [
        '[data-action="set-direction"]',
        '[data-action="apply-pwm"]',
        "[data-pwm-slider]",
        "[data-pwm-number]"
    ].forEach((selector) => {

        pageState.root.querySelectorAll(selector).forEach(
            (element) => {

                element.disabled = !connected || !enabled;

            }
        );

    });

    renderMotor("M1");

    renderMotor("M2");

}


// =========================================
// 10. MCU 连接事件
// =========================================

/*
 * @description         : 处理 MCU 连接状态变化
 * @param event         : MCU 状态事件
 * @return              : void，无返回值
 */

function handleMCUStatus(event) {

    const status =
        event?.status ??
        getState().connection.mcu.status;

    if (status !== MCU_STATUS.CONNECTED) {

        pageState.driverEnabled = false;

        pageState.driverFault = false;

    } else {

        try {

            requestTelemetry();

        } catch (error) {

            console.warn(
                "[Motor Page] Telemetry request failed:",
                error
            );

        }

    }

    renderMotorPage();

}


// =========================================
// 11. MCU 指令确认事件
// =========================================

/*
 * @description         : 处理 MCU 指令确认
 * @param message       : 标准 ACK 报文
 * @return              : void，无返回值
 */

function handleCommandAck(message) {

    const payload = message?.payload ?? {};

    const command = payload.command;

    const result = payload.result ?? {};

    if (payload.success !== true) {

        setCommandStatus(
            `${command ?? "指令"}执行失败：${payload.message ?? "未知错误"}`,
            "error"
        );

        return;

    }

    // 驱动器使能
    if (command === "motor.enable") {

        pageState.driverEnabled =
            result.enabled === true;

    }

    // 驱动器关闭
    if (command === "motor.disable") {

        pageState.driverEnabled = false;

        ["M1", "M2"].forEach((motorId) => {

            const current =
                pageState.telemetry.motors[motorId] ?? {};

            pageState.telemetry.motors[motorId] = {

                ...current,

                pwm: 0,

                enabled: false,

                direction: "stopped"

            };

        });

    }

    // 设置单轮 PWM
    if (command === "motor.set_pwm") {

        const motorId = result.motor_id;

        if (["M1", "M2"].includes(motorId)) {

            const current =
                pageState.telemetry.motors[motorId] ?? {};

            const signedPWM =
                Number(result.signed_pwm ?? 0);

            const direction =
                result.direction;

            pageState.telemetry.motors[motorId] = {

                ...current,

                pwm: signedPWM,

                enabled: signedPWM !== 0,

                direction

            };

            if (
                ["forward", "reverse"].includes(direction)
            ) {

                pageState.direction[motorId] = direction;

            }

        }

    }

    // 停止单轮
    if (command === "motor.stop") {

        const motorId = result.motor_id;

        if (["M1", "M2"].includes(motorId)) {

            const current =
                pageState.telemetry.motors[motorId] ?? {};

            pageState.telemetry.motors[motorId] = {

                ...current,

                pwm: 0,

                enabled: false,

                direction: "stopped"

            };

        }

    }

    // 双轮停止
    if (command === "motor.stop_all") {

        ["M1", "M2"].forEach((motorId) => {

            const current =
                pageState.telemetry.motors[motorId] ?? {};

            pageState.telemetry.motors[motorId] = {

                ...current,

                pwm: 0,

                enabled: false,

                direction: "stopped"

            };

        });

    }

    // 遥测请求
    if (command === "telemetry.request") {

        pageState.driverEnabled =
            result.driver_enabled === true;

        pageState.driverFault =
            result.driver_fault === true;

        if (result.motors) {

            const motors = {

                ...pageState.telemetry.motors

            };

            ["M1", "M2"].forEach((motorId) => {

                const incoming = result.motors[motorId];

                if (
                    !incoming ||
                    typeof incoming !== "object" ||
                    Array.isArray(incoming)
                ) {

                    return;

                }

                motors[motorId] = mergeMotorTelemetry(
                    motorId,
                    incoming
                );

            });

            pageState.telemetry = {

                ...pageState.telemetry,

                driver_enabled: result.driver_enabled,

                driver_fault: result.driver_fault,

                motors

            };

        }

    }

    setCommandStatus(
        `MCU 已确认执行：${command}`,
        "success"
    );

    renderMotorPage();

}


/*
 * @description         : 处理 MCU 业务异常
 * @param message       : 异常报文
 * @return              : void，无返回值
 */

function handleMCUError(message) {

    setCommandStatus(
        message?.payload?.message ?? "MCU 业务指令异常",
        "error"
    );

}


/*
 * @description         : 处理通信层异常
 * @param error         : 通信异常对象
 * @return              : void，无返回值
 */

function handleTransportError(error) {

    setCommandStatus(
        error?.message ?? "MCU 通信异常",
        "error"
    );

}


// =========================================
// 12. 指令执行封装
// =========================================

/*
 * @description         : 安全发送 MCU 控制指令
 * @param action        : 指令执行函数
 * @param label         : 操作说明
 * @return              : void，无返回值
 */

function executeCommand(action, label) {

    try {

        const requestId = action();

        setCommandStatus(
            `${label}已发送，等待 MCU 确认`,
            "pending"
        );

        console.debug(
            "[Motor Page] Request ID:",
            requestId
        );

    } catch (error) {

        setCommandStatus(
            error.message,
            "error"
        );

    }

}


// =========================================
// 13. 驱动器控制
// =========================================

/*
 * @description         : 使能 AT8833CQ 驱动器
 * @return              : void，无返回值
 */

function enableDriver() {

    if (pageState.driverFault) {

        setCommandStatus(
            "驱动器存在故障，请先检查 nFAULT。",
            "warning"
        );

        return;

    }

    executeCommand(

        () => sendMCUCommand(
            "motor.enable",
            {}
        ),

        "驱动器使能指令"

    );

}


/*
 * @description         : 关闭 AT8833CQ 驱动器
 * @return              : void，无返回值
 */

function disableDriver() {

    executeCommand(

        () => sendMCUCommand(
            "motor.disable",
            {}
        ),

        "驱动器关闭指令"

    );

}


/*
 * @description         : 紧急停止并关闭驱动器
 * @return              : void，无返回值
 */

function emergencyStop() {

    executeCommand(

        () => sendMCUCommand(
            "motor.disable",
            {}
        ),

        "紧急停止"

    );

}


// =========================================
// 14. 电机控制
// =========================================

/*
 * @description         : 设置指定电机 PWM
 * @param motorId       : M1 或 M2
 * @return              : void，无返回值
 */

function applyMotorPWM(motorId) {

    if (!isDriverEnabled()) {

        setCommandStatus(
            "请先使能电机驱动器。",
            "warning"
        );

        return;

    }

    executeCommand(

        () => sendMotorPWM(

            motorId,

            pageState.draftPWM[motorId],

            pageState.direction[motorId]

        ),

        `${motorId} PWM 设置指令`

    );

}


/*
 * @description         : 停止指定电机
 * @param motorId       : M1 或 M2
 * @return              : void，无返回值
 */

function stopSingleMotor(motorId) {

    executeCommand(

        () => stopMotor(motorId),

        `${motorId} 停止指令`

    );

}


/*
 * @description         : 停止全部电机
 * @return              : void，无返回值
 */

function stopAll() {

    executeCommand(

        () => stopAllMotors(),

        "双轮停止指令"

    );

}


/*
 * @description         : 请求刷新实时遥测
 * @return              : void，无返回值
 */

function refreshTelemetry() {

    executeCommand(

        () => requestTelemetry(),

        "遥测刷新请求"

    );

}


// =========================================
// 15. 页面交互事件
// =========================================

/*
 * @description         : 处理页面按钮点击
 * @param event         : 浏览器点击事件
 * @return              : void，无返回值
 */

function handleMotorClick(event) {

    const button = event.target.closest("[data-action]");

    if (!button || button.disabled) return;

    const action = button.dataset.action;

    const motorId = button.dataset.motor;

    switch (action) {

        case "enable-driver":

            enableDriver();
            break;

        case "disable-driver":

            disableDriver();
            break;

        case "emergency-stop":

            emergencyStop();
            break;

        case "stop-all":

            stopAll();
            break;

        case "refresh-telemetry":

            refreshTelemetry();
            break;

        case "set-direction":

            if (!["M1", "M2"].includes(motorId)) return;

            pageState.direction[motorId] =
                button.dataset.direction;

            renderMotorPage();
            break;

        case "apply-pwm":

            applyMotorPWM(motorId);
            break;

        case "stop-motor":

            stopSingleMotor(motorId);
            break;

        default:

            break;

    }

}


// =========================================
// 16. 页面初始化
// =========================================

/*
 * @description         : 初始化 Motor Control 页面
 * @return              : bool，初始化结果
 */

export function initializeMotorPage() {

    if (pageState.initialized) {

        return true;

    }

    const container = document.getElementById(
        "page-container"
    );

    if (!container) {

        console.error(
            "[Motor Page] Missing #page-container."
        );

        return false;

    }

    // 加载样式
    loadMotorStyles();

    // 创建页面
    const wrapper = document.createElement("div");

    wrapper.innerHTML = createMotorPageHTML();

    const root = wrapper.firstElementChild;

    if (!root) {

        return false;

    }

    container.appendChild(root);

    pageState.root = root;

    // 开放侧边栏导航
    const navigation = document.querySelector(
        '[data-route="motor"]'
    );

    if (navigation) {

        navigation.removeAttribute("disabled");

        navigation.removeAttribute("aria-disabled");

    }

    // 注册页面交互
    root.addEventListener(
        "click",
        handleMotorClick
    );

    root.addEventListener(
        "input",
        handlePWMInput
    );

    // Store 状态监听
    pageState.unsubscribers.push(

        subscribe(renderMotorPage)

    );

    // MCU 业务事件
    pageState.unsubscribers.push(

        subscribeMCUEvent(
            MCU_EVENTS.STATUS,
            handleMCUStatus
        ),

        subscribeMCUEvent(
            MCU_EVENTS.ACK,
            handleCommandAck
        ),

        subscribeMCUEvent(
            MCU_EVENTS.TELEMETRY,
            handleTelemetry
        ),

        subscribeMCUEvent(
            MCU_EVENTS.ERROR,
            handleMCUError
        ),

        subscribeMCUEvent(
            MCU_EVENTS.TRANSPORT_ERROR,
            handleTransportError
        )

    );

    pageState.initialized = true;

    renderMotorPage();

    // 已连接时请求一次遥测
    if (isMCUConnected()) {

        try {

            requestTelemetry();

        } catch (error) {

            console.warn(
                "[Motor Page] Initial telemetry request failed:",
                error
            );

        }

    }

    console.log(
        "[Motor Page] Initialized successfully."
    );

    return true;

}
