let echartsPromise = null;

const FALLBACK_CHART_COLORS = [
  "#2f6fed", "#0f9f8f", "#e8a23b", "#8368d8",
  "#d95c5c", "#2a9fc1", "#718294", "#c46b2f"
];

function token(style, name, fallback = "") {
  return style.getPropertyValue(name).trim() || fallback;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeCssColor(color, fallback) {
  const raw = String(color ?? "").trim();
  if (!raw || !/^[#a-zA-Z0-9(),.%_\s-]+$/.test(raw)) return escapeHtml(fallback);
  return escapeHtml(raw);
}

export function loadECharts() {
  if (globalThis.echarts) return Promise.resolve(globalThis.echarts);
  if (echartsPromise) return echartsPromise;
  echartsPromise = new Promise((resolve, reject) => {
    const url = new URL("../assets/echarts.min.js", import.meta.url);
    const script = document.createElement("script");
    script.src = url.href;
    script.async = true;
    script.dataset.chartRuntime = "offline-echarts";
    script.onload = () => {
      if (globalThis.echarts) {
        resolve(globalThis.echarts);
      } else {
        echartsPromise = null;
        script.remove();
        reject(new Error("离线 ECharts 已加载，但没有找到 globalThis.echarts"));
      }
    };
    script.onerror = () => {
      echartsPromise = null;
      script.remove();
      reject(new Error("离线 ECharts 加载失败，请确认 assets/echarts.min.js 已复制"));
    };
    document.head.appendChild(script);
  });
  return echartsPromise;
}

export function readChartTheme(container = document.documentElement) {
  const style = getComputedStyle(container);
  const colors = [];
  for (let index = 1; index <= 8; index += 1) {
    colors.push(token(style, `--tone-chart-${index}`, FALLBACK_CHART_COLORS[index - 1]));
  }
  return {
    colors,
    fontFamily: token(style, "--tone-font-sans", "Tone CJK Sans, Source Han Sans SC, Noto Sans SC, Microsoft YaHei, sans-serif"),
    fontSize: Number.parseInt(token(style, "--tone-text-xs", "12px"), 10) || 12,
    textPrimary: token(style, "--tone-ink", "#18222f"),
    textSecondary: token(style, "--tone-ink-secondary", "#435061"),
    textTertiary: token(style, "--tone-ink-muted", "#687789"),
    border: token(style, "--tone-border-subtle", "#e2e8ef"),
    borderStrong: token(style, "--tone-border-strong", "#c9d4df"),
    surfaceCanvas: token(style, "--tone-bg", "#f3f6f9"),
    surface1: token(style, "--tone-bg-surface", "#ffffff"),
    surface2: token(style, "--tone-bg-subtle", "#f8fafc"),
    surface3: token(style, "--tone-bg-recessed", "#eef3f7"),
    surfaceRaised: token(style, "--tone-bg-elevated", "#ffffff")
  };
}

function isPlainObject(value) {
  return Boolean(value) && Object.prototype.toString.call(value) === "[object Object]";
}

function mergeOption(base, next) {
  if (!isPlainObject(next)) return next;
  const target = { ...base };
  Object.entries(next).forEach(([key, value]) => {
    if (isPlainObject(value) && isPlainObject(target[key])) {
      target[key] = mergeOption(target[key], value);
    } else {
      target[key] = value;
    }
  });
  return target;
}

function baseOption(theme) {
  return {
    backgroundColor: "transparent",
    color: theme.colors,
    textStyle: {
      color: theme.textSecondary,
      fontFamily: theme.fontFamily,
      fontSize: theme.fontSize
    },
    legend: {
      textStyle: { color: theme.textSecondary, fontSize: theme.fontSize },
      inactiveColor: theme.textTertiary
    },
    tooltip: {
      backgroundColor: theme.surfaceRaised,
      borderColor: theme.border,
      textStyle: { color: theme.textPrimary, fontSize: theme.fontSize }
    },
    xAxis: {
      axisLine: { lineStyle: { color: theme.border } },
      axisTick: { show: false },
      axisLabel: { color: theme.textTertiary, fontSize: theme.fontSize },
      splitLine: { show: false }
    },
    yAxis: {
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: theme.textTertiary, fontSize: theme.fontSize },
      splitLine: { lineStyle: { color: theme.border } }
    }
  };
}

export async function initChart(container, optionFactory) {
  if (!container) return null;
  const initToken = (container.__protoChartToken || 0) + 1;
  container.__protoChartToken = initToken;
  const echarts = await loadECharts();
  if (container.__protoChartToken !== initToken || container.isConnected === false) {
    return null;
  }
  if (container.__protoChart) {
    container.__protoChart.dispose();
    container.__protoChart = null;
  }
  const theme = readChartTheme(container);
  const chart = echarts.init(container, null, { renderer: "canvas" });
  const next = typeof optionFactory === "function" ? optionFactory(theme) : optionFactory;
  chart.setOption(mergeOption(baseOption(theme), next || {}), true);
  container.__protoChart = chart;
  if (typeof ResizeObserver === "function") {
    if (container.__protoChartObserver) container.__protoChartObserver.disconnect();
    container.__protoChartObserver = new ResizeObserver(() => chart.resize());
    container.__protoChartObserver.observe(container);
  }
  return chart;
}

export function resizeChart(container) {
  if (container?.__protoChart) container.__protoChart.resize();
}

export function disposeChart(container) {
  if (!container) return;
  container.__protoChartToken = (container.__protoChartToken || 0) + 1;
  if (container.__protoChartObserver) {
    container.__protoChartObserver.disconnect();
    container.__protoChartObserver = null;
  }
  if (container.__protoChart) {
    container.__protoChart.dispose();
    container.__protoChart = null;
  }
}

export function sparkline(values, options = {}) {
  const data = Array.isArray(values) && values.length > 1 ? values.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) : [0, 0];
  const width = Number.isFinite(Number(options.width)) && Number(options.width) > 0 ? Number(options.width) : 120;
  const height = Number.isFinite(Number(options.height)) && Number(options.height) > 0 ? Number(options.height) : 32;
  const color = safeCssColor(options.color, "var(--tone-chart-1)");
  const pad = 2;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data.map((value, index) => {
    const x = pad + (index / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((value - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return `<svg class="sparkline" width="${escapeHtml(width)}" height="${escapeHtml(height)}" viewBox="0 0 ${escapeHtml(width)} ${escapeHtml(height)}" role="img" aria-label="趋势迷你图" style="color:${color}"><polyline points="${escapeHtml(points)}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></polyline></svg>`;
}

export function progressBar(percent, options = {}) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const color = safeCssColor(options.color, "var(--tone-chart-2)");
  return `<div class="progress-track" style="--progress-value:${escapeHtml(value)}%;--progress-color:${color}" role="img" aria-label="进度 ${escapeHtml(value)}%"><span></span></div>`;
}

export function progressRing(percent, options = {}) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const size = Number.isFinite(Number(options.size)) && Number(options.size) > 0 ? Number(options.size) : 64;
  const stroke = Number.isFinite(Number(options.stroke)) && Number(options.stroke) > 0 ? Number(options.stroke) : 6;
  const color = safeCssColor(options.color, "var(--tone-chart-2)");
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - value / 100);
  return `<svg width="${escapeHtml(size)}" height="${escapeHtml(size)}" viewBox="0 0 ${escapeHtml(size)} ${escapeHtml(size)}" role="img" aria-label="进度 ${escapeHtml(value)}%" style="color:${color}"><circle cx="${escapeHtml(size / 2)}" cy="${escapeHtml(size / 2)}" r="${escapeHtml(radius)}" fill="none" stroke="var(--tone-bg-recessed)" stroke-width="${escapeHtml(stroke)}"></circle><circle cx="${escapeHtml(size / 2)}" cy="${escapeHtml(size / 2)}" r="${escapeHtml(radius)}" fill="none" stroke="currentColor" stroke-width="${escapeHtml(stroke)}" stroke-linecap="round" stroke-dasharray="${escapeHtml(circumference)}" stroke-dashoffset="${escapeHtml(offset)}" transform="rotate(-90 ${escapeHtml(size / 2)} ${escapeHtml(size / 2)})"></circle><text x="50%" y="54%" text-anchor="middle" fill="var(--tone-ink)" font-size="${escapeHtml(Math.max(11, size * .2))}" font-weight="700">${escapeHtml(value)}%</text></svg>`;
}
