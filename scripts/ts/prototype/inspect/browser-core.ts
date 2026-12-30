/**
 * `prototype-inspect` 浏览器交互辅助核心（Portal 弹层、角色切换、Mark 校验）。
 *
 * 通过运行期 `import(new URL("./browser-probes.ts", import.meta.url).href)` 装载浏览器探针，
 * 绝不静态导入 `browser-probes.ts`，确保根 `tsconfig.json` 纯 Node 域零 DOM 污染。
 */

import type {
  PlaywrightLocator,
  PlaywrightPage,
} from "./playwright-loader-core.ts";
import {
  narrowBrowserProbesModule,
  type BrowserProbesModule,
  type RoleRecord,
} from "./probe-types.ts";

export const SKIP_MODAL_OP_RE =
  /(删除|作废|移除|清空|停用|禁用|提交|通过|审核|审批|驳回|退回|撤回|保存|确认(?!单)|重置|查询|返回|关闭|取消|重新加载)/;
export const PORTAL_DIALOG =
  '[data-tone-portal-layer="true"] :is([role="dialog"], [role="alertdialog"])';
export const USER_TRIGGER = '.spm-user-trigger, [data-slot="spm-user-trigger"]';

export type AddIssueFn = (kind: string, context: string, detail: string) => void;

export class RoleSwitchError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "RoleSwitchError";
    this.code = code;
  }
}

let cachedProbes: BrowserProbesModule | null = null;

export async function loadBrowserProbes(): Promise<BrowserProbesModule> {
  if (cachedProbes) return cachedProbes;
  const probeUrl = new URL("./browser-probes.ts", import.meta.url).href;
  const mod: unknown = await import(probeUrl);
  cachedProbes = narrowBrowserProbesModule(mod);
  return cachedProbes;
}

function boundMs(defaultMs: number, timeoutMs?: number): number {
  if (timeoutMs === undefined) return defaultMs;
  return Math.max(1, Math.min(defaultMs, timeoutMs));
}

function remainingMs(defaultMs: number, callDeadlineMs?: number): number {
  if (callDeadlineMs === undefined) return defaultMs;
  return Math.max(1, Math.min(defaultMs, callDeadlineMs - Date.now()));
}

export async function waitForRouteSettle(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  timeoutMs = 15_000,
): Promise<void> {
  await page.waitForFunction(probes.hasAppRootProbe, null, { timeout: boundMs(timeoutMs, timeoutMs) });
  await page.waitForTimeout(220);
}

export async function navigateHash(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  fullPath: string,
  timeoutMs?: number,
): Promise<void> {
  const targetHash = `#${fullPath.startsWith("/") ? fullPath : `/${fullPath}`}`;
  await page.evaluate(probes.setHashProbe, targetHash);
  await waitForRouteSettle(page, probes, boundMs(15_000, timeoutMs));
}

export async function ensureNoOpenDialog(page: PlaywrightPage, timeoutMs?: number): Promise<boolean> {
  const callDeadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
  const overlay = page.locator(PORTAL_DIALOG);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const visible: PlaywrightLocator[] = [];
    const total = await overlay.count();
    for (let index = 0; index < total; index += 1) {
      const candidate = overlay.nth(index);
      const isVis = await candidate.isVisible().catch(() => false);
      if (isVis) visible.push(candidate);
    }
    if (visible.length === 0) return true;
    const dialog = visible[visible.length - 1];
    if (!dialog) return true;
    let clicked = false;
    for (const selector of [
      'button:has-text("取消")',
      'button[aria-label="关闭对话框"]',
      'button[aria-label="Close dialog"]',
    ]) {
      const button = dialog.locator(selector).first();
      if ((await button.count()) > 0 && (await button.isVisible()) && (await button.isEnabled())) {
        await button.click({ timeout: remainingMs(2_000, callDeadline) }).catch(() => undefined);
        clicked = true;
        break;
      }
    }
    if (!clicked) await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(160);
  }
  const remain = await overlay.count();
  for (let index = 0; index < remain; index += 1) {
    if (await overlay.nth(index).isVisible().catch(() => false)) return false;
  }
  return true;
}

export async function probePortalDialogs(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  routeContext: string,
  addIssue: AddIssueFn,
  timeoutMs?: number,
): Promise<string[]> {
  const callDeadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
  const candidateOps = await page.evaluate(probes.collectCandidateOperationsProbe);
  const probed: string[] = [];
  for (const opName of candidateOps) {
    if (callDeadline !== undefined && Date.now() >= callDeadline) break;
    if (SKIP_MODAL_OP_RE.test(opName)) continue;
    const escaped = opName.replace(/"/g, '\\"');
    const button = page
      .locator(`[data-page] button[data-operation="${escaped}"]:not([disabled])`)
      .first();
    if ((await button.count()) === 0 || !(await button.isVisible())) continue;
    const beforeHash = await page.evaluate(probes.getHashProbe);
    await ensureNoOpenDialog(page, callDeadline !== undefined ? remainingMs(5_000, callDeadline) : undefined);
    try {
      await button.click({ timeout: remainingMs(2_000, callDeadline) });
    } catch {
      continue;
    }
    await page.waitForTimeout(340);
    const dialog = page.locator(PORTAL_DIALOG).first();
    if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
      probed.push(opName);
      if (!(await ensureNoOpenDialog(page, callDeadline !== undefined ? remainingMs(5_000, callDeadline) : undefined))) {
        addIssue(
          "portal_close_failed",
          `${routeContext} [动作:${opName}]`,
          "Portal 弹层无法通过取消按钮、关闭按钮或 Escape 关闭",
        );
      }
    }
    const afterHash = await page.evaluate(probes.getHashProbe);
    if (afterHash !== beforeHash) {
      await navigateHash(
        page,
        probes,
        beforeHash.replace(/^#/, ""),
        callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined,
      );
    }
  }
  return probed;
}

async function findDialogConfirmButton(dialog: PlaywrightLocator): Promise<PlaywrightLocator | null> {
  for (const selector of ['button:has-text("确认")', 'button:has-text("确定")']) {
    const btn = dialog.locator(selector).first();
    if ((await btn.count()) > 0 && (await btn.isVisible()) && (await btn.isEnabled())) return btn;
  }
  const buttons = dialog.locator("button:not([disabled])");
  const count = await buttons.count();
  let primaryCandidate: PlaywrightLocator | null = null;
  let lastNonCancel: PlaywrightLocator | null = null;
  for (let i = 0; i < count; i += 1) {
    const btn = buttons.nth(i);
    if (!(await btn.isVisible().catch(() => false))) continue;
    const text = ((await btn.textContent().catch(() => "")) ?? "").trim();
    const aria = ((await btn.getAttribute("aria-label").catch(() => "")) ?? "").trim();
    if (/(取消|关闭对话框|Close dialog|^×$|^关闭$|^返回$)/i.test(text) || /(关闭|Close)/i.test(aria)) {
      continue;
    }
    const variant = (await btn.getAttribute("data-variant").catch(() => "")) ?? "";
    const tone = (await btn.getAttribute("data-tone").catch(() => "")) ?? "";
    const cls = (await btn.getAttribute("class").catch(() => "")) ?? "";
    if (/^(primary|accent|danger|destructive)$/.test(variant) || /^(danger|primary)$/.test(tone) || /primary|destructive/.test(cls)) {
      primaryCandidate = btn;
    }
    lastNonCancel = btn;
  }
  return primaryCandidate ?? lastNonCancel;
}

async function switchRoleViaUiTrigger(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  role: RoleRecord,
  timeoutMs?: number,
): Promise<boolean> {
  const callDeadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
  const trigger = page.locator(USER_TRIGGER).first();
  if ((await trigger.count()) === 0) return false;
  if (!(await trigger.isVisible().catch(() => false))) return false;
  let clickedTarget = false;
  let lastClickErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) await page.waitForTimeout(180);
    const menuAlreadyOpen = await page
      .locator('[role="menuitemcheckbox"]')
      .first()
      .isVisible()
      .catch(() => false);
    if (!menuAlreadyOpen) {
      await trigger.click({ timeout: remainingMs(5_000, callDeadline) });
      await page
        .locator('[role="menuitemcheckbox"]')
        .first()
        .waitFor({ state: "visible", timeout: remainingMs(5_000, callDeadline) })
        .catch(() => undefined);
    }
    const items = page.locator('[role="menuitemcheckbox"]');
    const itemCount = await items.count();
    let target: PlaywrightLocator | null = null;
    for (let index = 0; index < itemCount; index += 1) {
      const text = ((await items.nth(index).textContent()) ?? "").trim();
      if (text === role.name) {
        target = items.nth(index);
        break;
      }
    }
    if (!target) {
      throw new RoleSwitchError(
        "role_switch_missing",
        `账户菜单缺少角色项 [role="menuitemcheckbox"]“${role.name}”`,
      );
    }
    try {
      await target.click({ timeout: remainingMs(5_000, callDeadline) });
      clickedTarget = true;
      break;
    } catch (err) {
      lastClickErr = err;
      if (callDeadline !== undefined && Date.now() >= callDeadline) break;
    }
  }
  if (!clickedTarget) throw lastClickErr ?? new RoleSwitchError("role_switch_failed", `点击角色项“${role.name}”失败`);
  let switched = await page
    .waitForFunction(probes.isRoleActiveProbe, role, { timeout: remainingMs(3_500, callDeadline) })
    .then(() => true)
    .catch(() => false);
  if (!switched) {
    const dialog = page.locator(PORTAL_DIALOG).last();
    if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
      const confirmBtn = await findDialogConfirmButton(dialog);
      if (confirmBtn) {
        await confirmBtn
          .click(callDeadline !== undefined ? { timeout: remainingMs(2_000, callDeadline) } : undefined)
          .catch(() => undefined);
      }
    }
    switched = await page
      .waitForFunction(probes.isRoleActiveProbe, role, { timeout: remainingMs(4_000, callDeadline) })
      .then(() => true)
      .catch(() => false);
  }
  if (!switched) {
    throw new RoleSwitchError("role_switch_failed", `切换至角色“${role.name}”（${role.key}）超时或未生效`);
  }
  await waitForRouteSettle(page, probes, callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined);
  return true;
}

export async function switchRoleUi(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  role: RoleRecord,
  desktopFallbackFullPath: string | null,
  timeoutMs?: number,
): Promise<"current" | "switched"> {
  const callDeadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
  await ensureNoOpenDialog(page, callDeadline !== undefined ? remainingMs(5_000, callDeadline) : undefined);
  const currentKey = await page.evaluate(probes.getCurrentRoleKeyProbe);
  if (currentKey === role.key) return "current";
  if (await switchRoleViaUiTrigger(page, probes, role, callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined)) {
    return "switched";
  }

  const hasAppSwitch = await page.evaluate(probes.hasAppSwitchRoleProbe);
  if (hasAppSwitch) {
    const nativeDialogHandler = (dialog: { accept(): Promise<void> }): void => {
      void dialog.accept().catch(() => undefined);
    };
    page.on("dialog", nativeDialogHandler);
    try {
      await page.evaluate(probes.triggerAppSwitchRoleProbe, role.key);
      const deadline = Date.now() + remainingMs(8_000, callDeadline);
      while (Date.now() < deadline) {
        if (await page.evaluate(probes.isRoleSwitchDoneProbe)) break;
        const dialog = page.locator(PORTAL_DIALOG).last();
        if ((await dialog.count()) > 0 && (await dialog.isVisible().catch(() => false))) {
          const confirmBtn = await findDialogConfirmButton(dialog);
          if (confirmBtn) await confirmBtn.click({ timeout: remainingMs(1_500, callDeadline) }).catch(() => undefined);
        }
        await page.waitForTimeout(120);
      }
      const ok = await page
        .waitForFunction(probes.isRoleSwitchCompleteProbe, role.key, { timeout: remainingMs(3_000, callDeadline) })
        .then(() => true)
        .catch(() => false);
      if (!ok) {
        const actual = await page.evaluate(probes.getRoleSwitchStatusProbe);
        const errPart = actual.error ? `, error=${actual.error}` : "";
        throw new RoleSwitchError(
          "role_switch_failed",
          `移动端/无壳层页调用 switchRole("${role.key}") 未完成或未生效（done=${actual.done}, actualKey=${actual.key}${errPart}）`,
        );
      }
      await waitForRouteSettle(page, probes, callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined);
      return "switched";
    } finally {
      page.off("dialog", nativeDialogHandler);
    }
  }

  if (desktopFallbackFullPath) {
    await navigateHash(page, probes, desktopFallbackFullPath, callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined);
    if (await switchRoleViaUiTrigger(page, probes, role, callDeadline !== undefined ? remainingMs(15_000, callDeadline) : undefined)) {
      return "switched";
    }
  }
  throw new RoleSwitchError(
    "role_switch_missing",
    `无法切换至角色“${role.name}”（${role.key}）：缺少 .spm-user-trigger 与 __PROTO_APP__.switchRole`,
  );
}

export async function auditMark(
  page: PlaywrightPage,
  probes: BrowserProbesModule,
  annotatedPages: ReadonlySet<string>,
  addIssue: AddIssueFn,
  timeoutMs?: number,
): Promise<boolean> {
  const callDeadline = timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;
  await page.waitForSelector("#proto-mark-root", { timeout: remainingMs(5_000, callDeadline) }).catch(() => undefined);
  const root = page.locator("#proto-mark-root").first();
  if ((await root.count()) === 0) {
    addIssue("mark_root_missing", "mark", "notes.md 含有效 ## 批注条目，但未挂载 #proto-mark-root");
    return false;
  }
  if (!(await root.isVisible())) {
    addIssue("mark_root_hidden", "mark", "#proto-mark-root 已挂载但不可见");
    return false;
  }
  const pageName = (await page.evaluate(probes.auditCurrentPageProbe)).pageName;
  if (!annotatedPages.has(pageName)) return false;
  const badge = page.locator("#proto-mark-root .pm-badge").first();
  await badge.waitFor({ state: "visible", timeout: remainingMs(2_000, callDeadline) }).catch(() => undefined);
  if ((await badge.count()) === 0 || !(await badge.isVisible())) {
    addIssue("mark_badge_missing", "mark", `页面“${pageName}”有批注条目但未渲染批注入口`);
    return true;
  }
  await badge.click(callDeadline !== undefined ? { timeout: remainingMs(2_000, callDeadline) } : undefined).catch(() => undefined);
  const popup = page.locator("#proto-mark-root .pm-popup").first();
  await popup.waitFor({ state: "visible", timeout: remainingMs(2_000, callDeadline) }).catch(() => undefined);
  if ((await popup.count()) === 0 || !(await popup.isVisible())) {
    addIssue("mark_popup_missing", "mark", "点击批注入口后气泡未渲染");
    return true;
  }
  const closeButton = popup.locator(".pm-popup-close").first();
  if ((await closeButton.count()) > 0) {
    await closeButton.click(callDeadline !== undefined ? { timeout: remainingMs(2_000, callDeadline) } : undefined).catch(() => undefined);
  }
  return true;
}
