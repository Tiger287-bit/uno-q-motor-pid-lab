/*
 * @description : 轮式里程计调试页面
 */

import {
    MCU_STATUS
} from "../config.js";

import {
    MCU_EVENTS,
    subscribeMCUEvent
} from "../services/mcu-service.js";


// =====================================================
// 1. 页面状态
// =====================================================

const MAX_POINTS = 2000;

const MIN_DISTANCE_M = 0.002;

const TELEMETRY_TIMEOUT_MS = 500;

const state = {

    root: null,

    latest: null,

    lastAt: 0,

    points: [],

    headingBaseline: null

};


function query(selector) {

    return state.root.querySelector(selector);

}


function isVisible() {

    return Boolean(state.root) &&
        !state.root.hidden &&
        document.visibilityState === "visible";

}


function format(value, digits = 3) {

    return Number.isFinite(value)
        ? value.toFixed(digits)
        : "--";

}


function normalizeAngle(angle) {

    const pi = Math.PI;

    return ((angle + pi) % (2 * pi)
        + 2 * pi) % (2 * pi) - pi;

}


// =====================================================
// 2. 页面组件
// =====================================================

function metric(id, label, unit) {

    return `
        <div class="odom-metric">

            <span>${label}</span>

            <div>
                <strong id="${id}">--</strong>
                <small>${unit}</small>
            </div>

        </div>
    `;

}


function createPage() {

    return `
        <section
            id="page-odom"
            class="page-view odom-page"
            data-page="odom"
            hidden
            aria-hidden="true">

            <div class="page-header">

                <div class="page-header-info">

                    <span class="page-eyebrow">
                        LOCALIZATION / WHEEL ODOMETRY
                    </span>

                    <h2 class="page-title">
                        轮式里程计
                    </h2>

                    <p class="page-description">
                        基于双轮编码器的差速运动学位姿估计。
                    </p>

                </div>

            </div>

            <div class="odom-workspace">

                <div class="odom-controls">

                    <section class="odom-panel">

                        <div class="odom-panel-header">

                            <h3>实时位姿</h3>

                            <span id="odom-status">
                                等待数据
                            </span>

                        </div>

                        <div class="odom-metric-grid">

                            ${metric("odom-x", "X 坐标", "m")}

                            ${metric("odom-y", "Y 坐标", "m")}

                            ${metric("odom-yaw", "航向角", "°")}

                            ${metric("odom-linear", "线速度", "m/s")}

                            ${metric("odom-angular", "角速度", "rad/s")}

                            ${metric("odom-distance", "累计路程", "m")}

                        </div>

                    </section>

                    <section class="odom-panel">

                        <h3>编码器累计位移</h3>

                        <div class="odom-metric-grid">

                            ${metric("odom-right", "M1 右轮", "m")}

                            ${metric("odom-left", "M2 左轮", "m")}

                            ${metric("odom-interval", "采样周期", "ms")}

                            ${metric("odom-age", "网页数据年龄", "ms")}

                        </div>

                    </section>

                    <section class="odom-panel">

                        <h3>航向对比</h3>

                        <div class="odom-metric-grid">

                            ${metric(
                                "odom-wheel-relative",
                                "轮式相对航向",
                                "°"
                            )}

                            ${metric(
                                "odom-imu-relative",
                                "IMU 相对航向",
                                "°"
                            )}

                            ${metric(
                                "odom-heading-error",
                                "相对航向差",
                                "°"
                            )}

                        </div>

                        <p class="odom-note">
                            以首次有效的双传感器数据作为比较基准。
                            角度差归一化至 ±180°。
                            当前仅进行对比，不进行 IMU 融合。
                        </p>

                    </section>

                    <section class="odom-panel">

                        <h3>坐标系</h3>

                        <p class="odom-note">
                            odom → base_link<br>
                            X：机器人初始前方<br>
                            Y：机器人初始左侧<br>
                            Yaw：逆时针旋转为正
                        </p>

                    </section>

                </div>

                <aside class="odom-panel odom-trajectory">

                    <div class="odom-panel-header">

                        <h3>二维运动轨迹</h3>

                        <button
                            id="odom-clear"
                            type="button"
                            class="motor-control-button">

                            清空显示轨迹

                        </button>

                    </div>

                    <canvas
                        id="odom-canvas"
                        aria-label="机器人二维运动轨迹">
                    </canvas>

                    <p
                        id="odom-chart-info"
                        class="odom-note">
                    </p>

                    <p class="odom-note">
                        清空显示不会重置 MCU 位姿或编码器。
                        坐标轴始终使用米作为单位。
                    </p>

                </aside>

            </div>

        </section>
    `;

}


// =====================================================
// 3. 遥测数据处理
// =====================================================

function clearHistory() {

    state.points.length = 0;

    state.headingBaseline = null;

}


function invalidateTelemetry() {

    state.latest = null;

    state.lastAt = 0;

    clearHistory();

}


function handleTelemetry(event) {

    const payload = event?.payload ?? event;

    const odom = payload?.chassis?.odom;

    const imu = payload?.chassis?.imu;

    const now = performance.now();

    if (
        odom?.valid !== true ||
        ![
            odom.x_m,
            odom.y_m,
            odom.yaw_rad
        ].every(Number.isFinite)
    ) {

        invalidateTelemetry();

        return;

    }

    // 通信间断后不连接新旧轨迹
    if (
        state.lastAt > 0 &&
        now - state.lastAt > TELEMETRY_TIMEOUT_MS
    ) {

        clearHistory();

    }

    state.latest = { odom, imu };

    state.lastAt = now;

    const last = state.points.at(-1);

    const point = {

        x: odom.x_m,

        y: odom.y_m

    };

    // 减少静止时重复存储轨迹点
    if (
        !last ||
        Math.hypot(
            point.x - last.x,
            point.y - last.y
        ) >= MIN_DISTANCE_M
    ) {

        state.points.push(point);

        if (state.points.length > MAX_POINTS) {

            state.points.shift();

        }

    }

    // 建立轮式航向与 IMU 的相对比较基准
    if (
        imu?.valid === true &&
        Number.isFinite(imu.continuous_yaw_rad)
    ) {

        if (!state.headingBaseline) {

            state.headingBaseline = {

                wheel: odom.yaw_rad,

                imu: imu.continuous_yaw_rad

            };

        }

    } else {

        state.headingBaseline = null;

    }

}


// =====================================================
// 4. 二维轨迹绘制
// =====================================================

function drawTrajectory(odom) {

    const canvas = query("#odom-canvas");

    const width = canvas.clientWidth;

    const height = canvas.clientHeight;

    if (width < 80 || height < 80) {

        return;

    }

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

    if (!ctx) {

        return;

    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    ctx.clearRect(0, 0, width, height);

    const points = [

        { x: 0, y: 0 },

        ...state.points

    ];

    if (odom) {

        points.push({

            x: odom.x_m,

            y: odom.y_m

        });

    }

    const minX = Math.min(...points.map(p => p.x));

    const maxX = Math.max(...points.map(p => p.x));

    const minY = Math.min(...points.map(p => p.y));

    const maxY = Math.max(...points.map(p => p.y));

    const spanX = Math.max(0.5, maxX - minX);

    const spanY = Math.max(0.5, maxY - minY);

    const centerX = (minX + maxX) / 2;

    const centerY = (minY + maxY) / 2;

    const padding = 48;

    // X、Y 使用相同缩放比例
    const scale = Math.min(

        (width - 2 * padding) / spanX,

        (height - 2 * padding) / spanY

    );

    if (scale <= 0) {

        return;

    }

    const px = x =>

        width / 2 + (x - centerX) * scale;

    const py = y =>

        height / 2 - (y - centerY) * scale;

    // -----------------------------------------
    // 4.1 自适应网格
    // -----------------------------------------

    const rawStep = 55 / scale;

    const magnitude = Math.pow(
        10,
        Math.floor(Math.log10(rawStep))
    );

    const gridStep = [1, 2, 5, 10]
        .map(v => v * magnitude)
        .find(v => v >= rawStep);

    const left = centerX - width / 2 / scale;

    const right = centerX + width / 2 / scale;

    const bottom = centerY - height / 2 / scale;

    const top = centerY + height / 2 / scale;

    ctx.strokeStyle = "#303b4b";

    ctx.lineWidth = 1;

    ctx.beginPath();

    for (
        let x = Math.ceil(left / gridStep) * gridStep;
        x <= right;
        x += gridStep
    ) {

        ctx.moveTo(px(x), 0);

        ctx.lineTo(px(x), height);

    }

    for (
        let y = Math.ceil(bottom / gridStep) * gridStep;
        y <= top;
        y += gridStep
    ) {

        ctx.moveTo(0, py(y));

        ctx.lineTo(width, py(y));

    }

    ctx.stroke();

    // -----------------------------------------
    // 4.2 坐标轴
    // -----------------------------------------

    ctx.strokeStyle = "#64748b";

    ctx.beginPath();

    ctx.moveTo(0, py(0));

    ctx.lineTo(width, py(0));

    ctx.moveTo(px(0), 0);

    ctx.lineTo(px(0), height);

    ctx.stroke();

    ctx.fillStyle = "#94a3b8";

    ctx.font = "12px monospace";

    ctx.fillText("X", width - 20, py(0) - 8);

    ctx.fillText("Y", px(0) + 8, 18);

    // 原点
    ctx.fillStyle = "#f59e0b";

    ctx.beginPath();

    ctx.arc(px(0), py(0), 4, 0, Math.PI * 2);

    ctx.fill();

    // -----------------------------------------
    // 4.3 运动轨迹
    // -----------------------------------------

    ctx.strokeStyle = "#39c5bb";

    ctx.lineWidth = 2;

    ctx.beginPath();

    state.points.forEach((point, index) => {

        if (index === 0) {

            ctx.moveTo(px(point.x), py(point.y));

        } else {

            ctx.lineTo(px(point.x), py(point.y));

        }

    });

    if (odom && state.points.length) {

        ctx.lineTo(px(odom.x_m), py(odom.y_m));

    }

    ctx.stroke();

    // -----------------------------------------
    // 4.4 机器人当前位姿
    // -----------------------------------------

    if (odom) {

        ctx.save();

        ctx.translate(

            px(odom.x_m),

            py(odom.y_m)

        );

        // Canvas Y 轴向下，航向需要反号
        ctx.rotate(-odom.yaw_rad);

        ctx.fillStyle = "#39c5bb";

        ctx.beginPath();

        ctx.moveTo(17, 0);

        ctx.lineTo(-10, -10);

        ctx.lineTo(-6, 0);

        ctx.lineTo(-10, 10);

        ctx.closePath();

        ctx.fill();

        ctx.restore();

    }

    // -----------------------------------------
    // 4.5 比例尺
    // -----------------------------------------

    const ruler = gridStep * scale;

    ctx.strokeStyle = "#94a3b8";

    ctx.beginPath();

    ctx.moveTo(18, height - 20);

    ctx.lineTo(18 + ruler, height - 20);

    ctx.stroke();

    ctx.fillStyle = "#94a3b8";

    ctx.fillText(

        `${Number(gridStep.toPrecision(3))} m`,

        18,

        height - 27

    );

}


// =====================================================
// 5. 页面渲染
// =====================================================

function render() {

    if (!isVisible()) {

        return;

    }

    const age = performance.now() - state.lastAt;

    const ready = Boolean(

        state.latest &&
        age <= TELEMETRY_TIMEOUT_MS

    );

    const odom = ready
        ? state.latest.odom
        : null;

    const imu = ready
        ? state.latest.imu
        : null;

    const status = query("#odom-status");

    status.textContent = ready
        ? "数据有效"
        : "等待有效数据";

    status.dataset.valid = String(ready);

    const values = {

        "odom-x": odom?.x_m,

        "odom-y": odom?.y_m,

        "odom-yaw": odom?.yaw_deg,

        "odom-linear": odom?.linear_mps,

        "odom-angular": odom?.angular_radps,

        "odom-distance": odom?.total_distance_m,

        "odom-right": odom?.right_distance_m,

        "odom-left": odom?.left_distance_m,

        "odom-interval": odom?.sample_interval_ms,

        "odom-age": ready ? age : null

    };

    for (const [id, value] of Object.entries(values)) {

        query(`#${id}`).textContent = format(value);

    }

    let wheelRelative = null;

    let imuRelative = null;

    let difference = null;

    if (
        odom &&
        imu?.valid === true &&
        state.headingBaseline &&
        Number.isFinite(imu.continuous_yaw_rad)
    ) {

        const wheelAngle = normalizeAngle(

            odom.yaw_rad -
            state.headingBaseline.wheel

        );

        const imuAngle = normalizeAngle(

            imu.continuous_yaw_rad -
            state.headingBaseline.imu

        );

        wheelRelative = wheelAngle * 180 / Math.PI;

        imuRelative = imuAngle * 180 / Math.PI;

        difference = normalizeAngle(
            wheelAngle - imuAngle
        ) * 180 / Math.PI;

    }

    query("#odom-wheel-relative").textContent =
        format(wheelRelative, 2);

    query("#odom-imu-relative").textContent =
        format(imuRelative, 2);

    query("#odom-heading-error").textContent =
        format(difference, 2);

    query("#odom-chart-info").textContent =

        `轨迹点：${state.points.length}/${MAX_POINTS}`;

    drawTrajectory(odom);

}


// =====================================================
// 6. 页面初始化
// =====================================================

export function initializeOdomPage() {

    if (state.root) {

        return true;

    }

    const container = document.getElementById(
        "page-container"
    );

    const headingNav = document.querySelector(
        '[data-route="heading"]'
    )?.closest("li");

    if (!container || !headingNav) {

        return false;

    }

    const nav = document.createElement("li");

    nav.innerHTML = `
        <button
            type="button"
            class="sidebar-nav-item"
            data-route="odom">

            <span class="sidebar-nav-icon">

                <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8">

                    <circle cx="5" cy="19" r="2"/>

                    <circle cx="19" cy="5" r="2"/>

                    <path d="M7 19H14Q19 19 19 14V7"/>

                </svg>

            </span>

            <span class="sidebar-nav-label">
                里程计
            </span>

        </button>
    `;

    headingNav.after(nav);

    const wrapper = document.createElement("div");

    wrapper.innerHTML = createPage();

    state.root = wrapper.firstElementChild;

    container.appendChild(state.root);

    const stylesheet = document.createElement("link");

    stylesheet.rel = "stylesheet";

    stylesheet.href = new URL(

        "../../css/pages/odom.css",

        import.meta.url

    ).href;

    document.head.appendChild(stylesheet);

    query("#odom-clear").addEventListener(

        "click",

        () => {

            clearHistory();

            render();

        }

    );

    subscribeMCUEvent(

        MCU_EVENTS.TELEMETRY,

        handleTelemetry

    );

    subscribeMCUEvent(

        MCU_EVENTS.STATUS,

        event => {

            if (event.status !== MCU_STATUS.CONNECTED) {

                invalidateTelemetry();

            }

        }

    );

    // 页面可见时才绘制轨迹
    setInterval(render, 100);

    return true;

}