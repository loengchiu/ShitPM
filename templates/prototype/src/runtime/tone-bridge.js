let confirmHandler = null;

function toneCore() {
  return typeof window !== "undefined" ? window.ToneCore : undefined;
}

export function notify(message, tone = "info") {
  const core = toneCore();
  const toast = core && core.toneToast;
  if (!toast) return;
  const handler = typeof toast[tone] === "function" ? toast[tone] : toast.info;
  if (typeof handler === "function") handler.call(toast, String(message == null ? "" : message));
}

export function registerConfirmHandler(fn) {
  confirmHandler = typeof fn === "function" ? fn : null;
}

export function confirmDialog(options = {}) {
  if (confirmHandler) {
    return Promise.resolve(confirmHandler(options)).then((value) => value === true);
  }
  const label = options.title || options.message || "确认操作";
  if (typeof console !== "undefined" && typeof console.error === "function") {
    console.error("[原型] 确认弹窗处理器未注册，已取消操作：" + label);
  }
  return Promise.resolve(false);
}
