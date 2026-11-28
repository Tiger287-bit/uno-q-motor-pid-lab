/*
 * @description : 双轮增量式 PID 调试页面
 */

import {
    MCU_STATUS,
    MOTOR_LIST,
    PID_CONFIG,
    PWM_CONFIG,
    TELEMETRY_CONFIG,
    HARDWARE_CONFIG,
    COMMUNICATION_CONFIG
} from "../config.js";

import {
    getState,
    setPIDState,
    subscribe
} from "../core/store.js";

import {
    sendMessage,
    isSocketConnected
} from "../core/socket.js";

import {
    rpmToMmps,
    mmpsToRpm,
    getWheelSpeed,
    formatMetric
} from "../core/speed.js";

import {
    sendMCUCommand,
    stopMotor,
    stopAllMotors,
    subscribeMCUEvent,
    MCU_EVENTS
} from "../services/mcu-service.js";


// =====================================================
// 1. 页面配置
// =====================================================

const MAX_SPEED_MMPS = Math.floor(
    rpmToMmps(PID_CONFIG.maxTargetRPM)
);

const MODE_LABELS = {
    stop: "停止",
    pwm: "开环 PWM",
    pid: "增量式 PID"
};

const CHART_COLORS = {
    target: "#f59e0b",
    actual: "#39c5bb",
    pwm: "#60a5fa",
    grid: "#303b4b",
    text: "#94a3b8"
};


// =====================================================
// 2. 页面状态
// =====================================================

const pageState = {

    root: null,

    telemetry: null,

    lastTelemetryAt: 0,

    samples: {
        M1: [],
        M2: []
    },

    gainsInitialized: {
        M1: false,
        M2: false
    },

    pending: new Map()

};


// =====================================================
// 3. 页面组件
// =====================================================

/*
 * @description : 创建实时指标
 * @return      : HTML 字符串
 */
function metric(id, label, unit) {

    return `
        <div class="pid-metric">

            <span class="pid-metric-label">
                ${label}
            </span>

            <div class="pid-metric-content">
                <strong id="${id}">--</strong>
                <span>${unit}</span>
            </div>

        </div>
    `;

}

/*
 * @description : 创建 PID 参数输入框
 * @return      : HTML 字符串
 */
function gainInput(id, name, value, maximum) {

    return `
        <label class="pid-input-field">

            <span>${name.toUpperCase()}</span>

            <input type="number"
                   id="${id}-${name}"
                   data-gain="${id}"
                   min="0"
                   max="${maximum}"
                   step="0.01"
                   value="${value}">

        </label>
    `;

}

/*
 * @description : 创建单轮 PID 调试卡片
 * @param motor : 电机配置
 * @return      : HTML 字符串
 */
function createMotorCard(motor) {

    const id = motor.id;

    return `
        <article class="pid-motor-card">

            <header class="pid-card-header">

                <div>
                    <span class="pid-card-eyebrow">
                        ${motor.side.toUpperCase()} WHEEL
                    </span>
                    <h3>${id} · ${motor.label}</h3>
                </div>

                <span id="${id}-mode"
                      class="pid-mode-badge">--</span>

            </header>

            <section class="pid-metrics">

                ${metric(`${id}-target-mmps`, "目标速度", "mm/s")}

                ${metric(`${id}-actual-mmps`, "实际速度", "mm/s")}

                ${metric(`${id}-error-mmps`, "速度误差", "mm/s")}

                ${metric(`${id}-pwm`, "输出 PWM", "/ 255")}

                ${metric(`${id}-target-rpm`, "目标转速", "RPM")}

                ${metric(`${id}-actual-rpm`, "实际转速", "RPM")}

            </section>


            <section class="pid-control-section">

                <div class="pid-section-heading">

                    <h4>目标线速度</h4>

                    <span>Target Speed</span>

                </div>

                <div class="pid-target-row">

                    <label class="pid-input-field">

                        <span>目标速度 / mm/s</span>

                        <input type="number"
                               id="${id}-target"
                               data-target="${id}"
                               min="${-MAX_SPEED_MMPS}"
                               max="${MAX_SPEED_MMPS}"
                               step="1"
                               value="100">

                    </label>

                    <button class="motor-control-button is-primary"
                            data-action="set-target"
                            data-motor="${id}">
                        应用目标速度
                    </button>

                </div>

                <p class="pid-field-note">

                    对应转速：
                    <strong id="${id}-rpm-preview">29.38</strong>
                    RPM。反向调试前请先停止电机。

                </p>

            </section>


            <section class="pid-control-section">

                <div class="pid-section-heading">
                    <h4>增量式 PID 参数</h4>
                    <span>Controller Gains</span>
                </div>

                <div class="pid-gain-grid">

                    ${gainInput(
                        id, "kp",
                        PID_CONFIG.defaultKp,
                        PID_CONFIG.maxKp
                    )}

                    ${gainInput(
                        id, "ki",
                        PID_CONFIG.defaultKi,
                        PID_CONFIG.maxKi
                    )}

                    ${gainInput(
                        id, "kd",
                        PID_CONFIG.defaultKd,
                        PID_CONFIG.maxKd
                    )}

                </div>

                <div id="${id}-active-gains"
                     class="pid-active-gains">
                    MCU 当前参数：--
                </div>

                <div class="pid-card-actions">

                    <button class="motor-control-button is-primary"
                            data-action="set-gains"
                            data-motor="${id}">
                        应用 PID 参数
                    </button>

                    <button class="motor-control-button"
                            data-action="load-gains"
                            data-motor="${id}">
                        读取当前参数
                    </button>

                    <button class="motor-control-button"
                            data-action="stop"
                            data-motor="${id}">
                        停止电机
                    </button>

                </div>

            </section>


            <section class="pid-chart-section">

                <div class="pid-section-heading">
                    <h4>线速度响应曲线</h4>
                    <span>mm/s</span>
                </div>

                <div class="pid-chart-legend">
                    <span class="pid-legend-target">
                        目标速度
                    </span>
                    <span class="pid-legend-actual">
                        实际速度
                    </span>
                </div>

                <canvas id="${id}-speed-chart"
                        class="pid-chart">
                </canvas>

            </section>


            <section class="pid-chart-section">

                <div class="pid-section-heading">
                    <h4>PWM 输出曲线</h4>
                    <span>PWM</span>
                </div>

                <div class="pid-chart-legend">
                    <span class="pid-legend-pwm">
                        输出 PWM
                    </span>
                </div>

                <canvas id="${id}-pwm-chart"
                        class="pid-chart pid-chart-small">
                </canvas>

            </section>

        </article>
    `;

}

/*
 * @description : 创建 PID 调试页面
 * @return      : HTML 字符串
 */
function createPage() {

    return `
        <section id="page-pid"
                 class="page-view pid-page"
                 data-page="pid"
                 hidden
                 aria-hidden="true">

            <div class="page-header">

                <div class="page-header-info">

                    <span class="page-eyebrow">
                        CONTROL SYSTEM / INCREMENTAL PID
                    </span>

                    <h2 class="page-title">
                        双轮速度 PID 调试
                    </h2>

                    <p class="page-description">
                        基于编码器线速度反馈的双轮增量式 PID 控制。
                    </p>

                </div>

            </div>

            <div class="page-body pid-page-body">

                <section class="pid-toolbar">

                    <div class="pid-toolbar-header">

                        <div>
                            <h3>速度控制管理</h3>
                            <p>Dual Wheel Speed Controller</p>
                        </div>

                        <div class="pid-status-group">

                            <span id="pid-link"
                                  class="motor-status-badge">
                                MCU 未连接
                            </span>

                            <span id="pid-driver"
                                  class="motor-status-badge">
                                状态未知
                            </span>

                        </div>

                    </div>

                    <div class="pid-toolbar-actions">

                        <button class="motor-control-button is-primary"
                                data-action="enable">
                            使能驱动器
                        </button>

                        <button class="motor-control-button"
                                data-action="stop-all">
                            双轮停止
                        </button>

                        <button class="motor-control-button is-danger"
                                data-action="disable">
                            紧急停止
                        </button>

                        <button class="motor-control-button"
                                data-action="clear">
                            清空曲线
                        </button>

                    </div>

                    <div class="pid-system-metrics">

                        <span>
                            轮径
                            <strong>
                                ${HARDWARE_CONFIG.chassis.wheelDiameter} mm
                            </strong>
                        </span>

                        <span>
                            CPR
                            <strong>
                                ${HARDWARE_CONFIG.encoder.cpr}
                            </strong>
                        </span>

                        <span>
                            目标速度限制
                            <strong>
                                ±${MAX_SPEED_MMPS} mm/s
                            </strong>
                        </span>

                        <span>
                            MCU 控制周期
                            <strong id="pid-interval">--</strong>
                        </span>

                        <span>
                            RPC 延迟
                            <strong id="pid-latency">--</strong>
                        </span>

                    </div>

                </section>

                <section class="pid-wheel-grid">
                    ${MOTOR_LIST.map(createMotorCard).join("")}
                </section>

                <section class="pid-toolbar">

                    <div id="pid-feedback"
                         class="motor-command-status"
                         data-level="info">
                        等待操作
                    </div>

                    <p class="pid-safety-note">
                        首次调试请保持机器人架空。
                        调节参数前建议先停止对应电机。
                    </p>

                </section>

            </div>

        </section>
    `;

}


// =====================================================
// 4. 页面辅助接口
// =====================================================

/*
 * @description : 查询页面元素
 * @return      : DOM 元素
 */
function query(selector) {

    return pageState.root.querySelector(selector);

}

/*
 * @description : 判断遥测状态
 * @return      : true 表示数据有效
 */
function isReady() {

    return isSocketConnected() &&
        getState().connection.mcu.status === MCU_STATUS.CONNECTED &&
        pageState.telemetry !== null &&
        performance.now() - pageState.lastTelemetryAt < 1000;

}

/*
 * @description : 判断 PID 页面是否可见
 * @return      : true 表示页面可见
 */
function isVisible() {

    return !pageState.root.hidden &&
        document.visibilityState === "visible";

}

/*
 * @description : 更新控制台反馈
 */
function feedback(message, level = "info") {

    const element = query("#pid-feedback");

    element.textContent = message;

    element.dataset.level = level;

}

/*
 * @description : 读取并验证数值输入
 * @return      : 输入数值
 */
function readNumber(selector, min, max) {

    const value = query(selector).valueAsNumber;

    if (
        !Number.isFinite(value) ||
        value < min ||
        value > max
    ) {

        throw new RangeError(
            `输入值必须位于 ${min} 至 ${max} 之间`
        );

    }

    return value;

}


// =====================================================
// 5. PID 控制指令
// =====================================================

/*
 * @description : 设置指定电机目标线速度
 * @param id    : 电机编号
 * @return      : 请求 ID
 */
function setTargetSpeed(id) {

    const speed = readNumber(
        `#${id}-target`,
        -MAX_SPEED_MMPS,
        MAX_SPEED_MMPS
    );

    if (speed === 0) {

        return stopMotor(id);

    }

    return sendMCUCommand(
        "pid.set_target",
        {
            motor_id: id,

            // 兼容原 RPC 接口
            target_rpm: mmpsToRpm(speed)
        }
    );

}

/*
 * @description : 设置指定电机 PID 参数
 * @param id    : 电机编号
 * @return      : 请求 ID
 */
function setGains(id) {

    return sendMCUCommand(
        "pid.set_gains",
        {
            motor_id: id,

            kp: readNumber(
                `#${id}-kp`,
                0,
                PID_CONFIG.maxKp
            ),

            ki: readNumber(
                `#${id}-ki`,
                0,
                PID_CONFIG.maxKi
            ),

            kd: readNumber(
                `#${id}-kd`,
                0,
                PID_CONFIG.maxKd
            )
        }
    );

}

/*
 * @description : 读取 MCU 当前 PID 参数
 */
function loadGains(id) {

    const data = pageState.telemetry?.motors?.[id];

    if (!data) return;

    for (const name of ["kp", "ki", "kd"]) {

        if (Number.isFinite(data[name])) {

            query(`#${id}-${name}`).value = data[name];

        }

    }

    pageState.gainsInitialized[id] = true;

}

/*
 * @description : 关闭驱动器
 * @return      : 请求 ID
 */
function disableDriver() {

    const id =
        `pid-disable-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    sendMessage({
        version: COMMUNICATION_CONFIG.socketio.protocolVersion,
        type: "command",
        command: "motor.disable",
        request_id: id,
        timestamp: Date.now(),
        payload: {}
    });

    return id;

}

/*
 * @description : 执行指令并等待确认
 */
function execute(action) {

    try {

        const id = action();

        const timer = setTimeout(() => {

            pageState.pending.delete(id);

            feedback("指令确认超时", "error");

        }, PID_CONFIG.commandTimeout);

        pageState.pending.set(id, timer);

        feedback("等待 MCU 确认", "pending");

    } catch (error) {

        feedback(error.message, "error");

    }

}

/*
 * @description : 处理指令确认
 */
function handleAck(message) {

    const id = message.request_id;

    if (!pageState.pending.has(id)) return;

    clearTimeout(pageState.pending.get(id));

    pageState.pending.delete(id);

    const payload = message.payload ?? {};

    feedback(
        payload.success
            ? `MCU 已确认：${payload.command}`
            : payload.message ?? "指令执行失败",
        payload.success ? "success" : "error"
    );

}


// =====================================================
// 6. 遥测数据处理
// =====================================================

/*
 * @description : 记录速度和 PWM 曲线采样
 */
function recordSample(id, data) {

    const speed = getWheelSpeed(data);

    if (![
        speed.targetMMPS,
        speed.actualMMPS,
        data.pwm
    ].every(Number.isFinite)) {

        return;

    }

    const now = performance.now();

    const samples = pageState.samples[id];

    samples.push({
        time: now,
        target: speed.targetMMPS,
        actual: speed.actualMMPS,
        pwm: data.pwm
    });

    while (
        samples.length > TELEMETRY_CONFIG.maxDataPoints ||
        samples[0]?.time < now - PID_CONFIG.chartWindow
    ) {

        samples.shift();

    }

}

/*
 * @description : 接收双轮速度 PID 遥测
 */
function handleTelemetry(event) {

    const payload = event?.payload ?? event;

    if (!payload?.motors) return;

    pageState.telemetry = payload;

    pageState.lastTelemetryAt = performance.now();

    for (const id of ["M1", "M2"]) {

        const data = payload.motors[id];

        if (!data || !Object.hasOwn(MODE_LABELS, data.mode)) {

            continue;

        }

        const speed = getWheelSpeed(data);

        try {

            setPIDState(id, {
                enabled:
                    data.mode === "pid" &&
                    payload.driver_enabled === true,

                mode: data.mode,

                targetRPM: speed.targetRPM,

                actualRPM: speed.actualRPM,

                errorRPM: speed.errorRPM,

                outputPWM: data.pwm,

                kp: data.kp,

                ki: data.ki,

                kd: data.kd
            });

        } catch (error) {

            console.warn(
                "[PID Page] Invalid state:",
                error
            );

        }

        if (!pageState.gainsInitialized[id]) {

            loadGains(id);

        }

        if (isVisible()) {

            recordSample(id, data);

        }

    }

    render();

}

/*
 * @description : 处理 MCU 通信状态变化
 */
function handleStatus(event) {

    if (event.status !== MCU_STATUS.CONNECTED) {

        pageState.telemetry = null;

        pageState.gainsInitialized.M1 = false;

        pageState.gainsInitialized.M2 = false;

        for (const timer of pageState.pending.values()) {

            clearTimeout(timer);

        }

        pageState.pending.clear();

        feedback("MCU 未连接，运动状态无法确认", "warning");

    }

    render();

}


// =====================================================
// 7. 实时曲线
// =====================================================

/*
 * @description : 绘制指定电机速度或 PWM 曲线
 * @param id    : 电机编号
 * @param type  : speed 或 pwm
 */
function drawChart(id, type) {

    const canvas = query(`#${id}-${type}-chart`);

    const width = canvas.clientWidth;

    const height = canvas.clientHeight;

    if (width < 80 || height < 60) return;

    const ratio = window.devicePixelRatio || 1;

    const pixelWidth = Math.round(width * ratio);

    const pixelHeight = Math.round(height * ratio);

    if (
        canvas.width !== pixelWidth ||
        canvas.height !== pixelHeight
    ) {

        canvas.width = pixelWidth;

        canvas.height = pixelHeight;

    }

    const ctx = canvas.getContext("2d");

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    ctx.clearRect(0, 0, width, height);

    const now = performance.now();

    const duration = PID_CONFIG.chartWindow;

    const samples = pageState.samples[id].filter(
        sample => sample.time >= now - duration
    );

    const plot = {

        left: 48,

        right: width - 18,

        top: 12,

        bottom: height - 27

    };

    const plotWidth = plot.right - plot.left;

    const plotHeight = plot.bottom - plot.top;

    // 速度坐标轴自动适配数据
    let limit = PWM_CONFIG.max;

    if (type === "speed") {

        const maximum = Math.max(
            50,
            ...samples.flatMap(sample => [
                Math.abs(sample.target),
                Math.abs(sample.actual)
            ])
        );

        limit = Math.ceil(maximum / 50) * 50;

    }

    const x = timestamp =>
        plot.left +
        (timestamp - now + duration) /
        duration * plotWidth;

    const y = value =>
        plot.bottom -
        (value + limit) /
        (2 * limit) * plotHeight;

    // 绘制纵轴网格
    ctx.font = "11px monospace";

    for (let i = 0; i <= 4; i++) {

        const value = limit - i * limit / 2;

        const py = y(value);

        ctx.strokeStyle = CHART_COLORS.grid;

        ctx.beginPath();

        ctx.moveTo(plot.left, py);

        ctx.lineTo(plot.right, py);

        ctx.stroke();

        ctx.fillStyle = CHART_COLORS.text;

        ctx.textAlign = "right";

        ctx.textBaseline = "middle";

        ctx.fillText(
            value.toFixed(0),
            plot.left - 6,
            py
        );

    }

    // 绘制时间轴网格
    for (let i = 0; i <= 6; i++) {

        const px = plot.left + plotWidth * i / 6;

        const seconds = -(duration / 1000) * (1 - i / 6);

        ctx.strokeStyle = CHART_COLORS.grid;

        ctx.beginPath();

        ctx.moveTo(px, plot.top);

        ctx.lineTo(px, plot.bottom);

        ctx.stroke();

        ctx.fillStyle = CHART_COLORS.text;

        ctx.textAlign = "center";

        ctx.textBaseline = "top";

        ctx.fillText(
            `${seconds.toFixed(0)}s`,
            px,
            plot.bottom + 8
        );

    }

    // 限制曲线绘制区域
    ctx.save();

    ctx.beginPath();

    ctx.rect(
        plot.left,
        plot.top,
        plotWidth,
        plotHeight
    );

    ctx.clip();

    const series = type === "speed"
        ? ["target", "actual"]
        : ["pwm"];

    for (const key of series) {

        ctx.strokeStyle = CHART_COLORS[key];

        ctx.lineWidth = 1.8;

        ctx.beginPath();

        let previous = null;

        for (const sample of samples) {

            const px = x(sample.time);

            const py = y(sample[key]);

            if (
                previous === null ||
                sample.time - previous > 500
            ) {

                ctx.moveTo(px, py);

            } else {

                ctx.lineTo(px, py);

            }

            previous = sample.time;

        }

        ctx.stroke();

    }

    ctx.restore();

}

/*
 * @description : 刷新双轮曲线
 */
function renderCharts() {

    if (!isVisible()) return;

    for (const id of ["M1", "M2"]) {

        drawChart(id, "speed");

        drawChart(id, "pwm");

    }

}


// =====================================================
// 8. 页面渲染
// =====================================================

/*
 * @description : 刷新单轮速度指标
 */
function renderMotor(id, ready) {

    const data = ready
        ? pageState.telemetry.motors[id] ?? {}
        : {};

    const speed = getWheelSpeed(data);

    const values = {

        [`${id}-target-mmps`]: speed.targetMMPS,

        [`${id}-actual-mmps`]: speed.actualMMPS,

        [`${id}-error-mmps`]: speed.errorMMPS,

        [`${id}-target-rpm`]: speed.targetRPM,

        [`${id}-actual-rpm`]: speed.actualRPM

    };

    for (const [elementId, value] of Object.entries(values)) {

        query(`#${elementId}`).textContent =
            formatMetric(value);

    }

    query(`#${id}-pwm`).textContent =
        formatMetric(data.pwm, 0);

    const mode = query(`#${id}-mode`);

    mode.textContent = MODE_LABELS[data.mode] ?? "--";

    mode.dataset.mode = data.mode ?? "unknown";

    query(`#${id}-active-gains`).textContent =
        `MCU 当前参数：` +
        `Kp=${formatMetric(data.kp, 3)} / ` +
        `Ki=${formatMetric(data.ki, 3)} / ` +
        `Kd=${formatMetric(data.kd, 3)}`;

}

/*
 * @description : 刷新 PID 页面状态
 */
function render() {

    if (!pageState.root) return;

    const ready = isReady();

    const enabled =
        ready && pageState.telemetry.driver_enabled === true;

    const fault =
        ready && pageState.telemetry.driver_fault === true;

    const link = query("#pid-link");

    link.textContent =
        ready ? "MCU 已连接" : "等待遥测";

    link.className =
        `motor-status-badge ${ready ? "is-online" : "is-offline"}`;

    const driver = query("#pid-driver");

    driver.textContent =
        !ready ? "状态未知" :
        fault ? "驱动器故障" :
        enabled ? "驱动器已使能" : "驱动器休眠";

    driver.className =
        `motor-status-badge ${
            fault ? "is-fault" :
            enabled ? "is-online" : "is-idle"
        }`;

    query("#pid-interval").textContent =
        `${formatMetric(
            ready ? pageState.telemetry.pid_sample_interval_ms : null
        )} ms`;

    query("#pid-latency").textContent =
        `${formatMetric(
            ready ? pageState.telemetry.pid_rpc_latency_ms : null
        )} ms`;

    query('[data-action="enable"]').disabled =
        !ready || enabled || fault;

    pageState.root.querySelectorAll(
        '[data-action="set-target"]'
    ).forEach(button => {

        button.disabled = !enabled || fault;

    });

    pageState.root.querySelectorAll(
        '[data-action="set-gains"],[data-action="load-gains"]'
    ).forEach(button => {

        button.disabled = !ready || fault;

    });

    pageState.root.querySelectorAll(
        '[data-action="stop"],' +
        '[data-action="stop-all"],' +
        '[data-action="disable"]'
    ).forEach(button => {

        button.disabled = !isSocketConnected();

    });

    renderMotor("M1", ready);

    renderMotor("M2", ready);

    renderCharts();

}


// =====================================================
// 9. 页面交互
// =====================================================

/*
 * @description : 处理 PID 控制按钮
 */
function handleClick(event) {

    const button = event.target.closest("[data-action]");

    if (!button || button.disabled) return;

    const id = button.dataset.motor;

    switch (button.dataset.action) {

        case "enable":
            execute(() => sendMCUCommand("motor.enable"));
            break;

        case "disable":
            execute(disableDriver);
            break;

        case "stop-all":
            execute(stopAllMotors);
            break;

        case "stop":
            execute(() => stopMotor(id));
            break;

        case "set-target":
            execute(() => setTargetSpeed(id));
            break;

        case "set-gains":
            execute(() => setGains(id));
            break;

        case "load-gains":
            loadGains(id);
            break;

        case "clear":
            pageState.samples.M1 = [];
            pageState.samples.M2 = [];
            renderCharts();
            break;

    }

}

/*
 * @description : 更新 RPM 换算预览
 */
function handleInput(event) {

    const input = event.target;

    const targetId = input.dataset.target;

    const gainId = input.dataset.gain;

    if (targetId) {

        query(`#${targetId}-rpm-preview`).textContent =
            formatMetric(
                mmpsToRpm(input.valueAsNumber)
            );

    }

    if (gainId) {

        pageState.gainsInitialized[gainId] = true;

    }

}


// =====================================================
// 10. 页面初始化
// =====================================================

/*
 * @description : 初始化 PID 调试页面
 * @return      : true 表示初始化成功
 */
export function initializePIDPage() {

    if (pageState.root) return true;

    const container = document.getElementById("page-container");

    if (!container) return false;

    const link = document.createElement("link");

    link.rel = "stylesheet";

    link.href = new URL(
        "../../css/pages/pid.css",
        import.meta.url
    ).href;

    document.head.appendChild(link);

    const wrapper = document.createElement("div");

    wrapper.innerHTML = createPage();

    pageState.root = wrapper.firstElementChild;

    container.appendChild(pageState.root);

    const navigation =
        document.querySelector('[data-route="pid"]');

    navigation?.removeAttribute("disabled");

    navigation?.removeAttribute("aria-disabled");

    pageState.root.addEventListener("click", handleClick);

    pageState.root.addEventListener("input", handleInput);

    subscribeMCUEvent(
        MCU_EVENTS.TELEMETRY,
        handleTelemetry
    );

    subscribeMCUEvent(
        MCU_EVENTS.ACK,
        handleAck
    );

    subscribeMCUEvent(
        MCU_EVENTS.STATUS,
        handleStatus
    );

    subscribeMCUEvent(
        MCU_EVENTS.TRANSPORT_ERROR,
        error => {

            feedback(error.message ?? "通信异常", "error");

            render();

        }
    );

    subscribe((state, previousState) => {

        if (
            state.app.currentPage !== previousState.app.currentPage
        ) {

            requestAnimationFrame(render);

        }

    });

    window.addEventListener("resize", renderCharts);

    setInterval(() => {

        if (isVisible()) render();

    }, 250);

    render();

    return true;

}