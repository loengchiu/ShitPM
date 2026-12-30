/**
 * 原型 7 合 1 Tone 子进程步骤执行核心（4.2.7 T-3 拆分，仅依赖 types-core.ts 与 lib/）。
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import type { Server } from "node:http";
import { extname, join, relative } from "node:path";
import { isPlainRecord, toPosixPath } from "../../lib/index.ts";
import type { VerifyAllStep } from "./types-core.ts";

const AUDIT_EXTS: ReadonlySet<string> = new Set([".tsx", ".jsx", ".ts", ".vue", ".svelte", ".html", ".css"]);
const INSPECTOR_STUB = "/* offline local inspector stub */\n";

interface SubprocessOutcome {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly seconds: number;
}

function runSubprocess(
  command: string,
  argv: readonly string[],
  timeoutMs: number,
  env: Readonly<Record<string, string | undefined>>,
): Promise<SubprocessOutcome> {
  return new Promise((resolvePromise) => {
    const started = Date.now();
    let settled = false;
    let stdout = "";
    let stderr = "";
    const finish = (status: number): void => {
      if (settled) return;
      settled = true;
      resolvePromise({ status, stdout, stderr, seconds: (Date.now() - started) / 1000 });
    };
    const child = spawn(command, [...argv], {
      env: { ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => {
      stderr += `\n子进程超时（>${timeoutMs}ms）`;
      child.kill();
      finish(-1);
    }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });
    child.on("error", (err) => {
      clearTimeout(timer);
      stderr += err.message;
      finish(-1);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      finish(code ?? -1);
    });
  });
}

function parseJsonPayload(
  text: string,
  label: string,
): { readonly ok: true; readonly data: Readonly<Record<string, unknown>> } | { readonly ok: false; readonly error: string; readonly snippet: string } {
  try {
    const parsed: unknown = JSON.parse(text.trim());
    if (!isPlainRecord(parsed)) {
      return { ok: false, error: `${label} 输出非 JSON 对象`, snippet: text.slice(0, 400) };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, error: `${label} 未输出合法 JSON`, snippet: text.slice(0, 400) };
  }
}

export function configureInspectorStub(server: Server): void {
  const original = server.listeners("request").slice();
  server.removeAllListeners("request");
  server.on("request", (req, res) => {
    let reqPath = "";
    try {
      reqPath = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "");
    } catch {
      reqPath = "";
    }
    if ((req.method === "GET" || req.method === "HEAD") && reqPath === "/packs/tone/tone-inspector.js") {
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-store" });
      res.end(req.method === "HEAD" ? undefined : INSPECTOR_STUB);
      return;
    }
    for (const listener of original) {
      if (typeof listener === "function") listener.call(server, req, res);
    }
  });
}

export function collectAuditFiles(prototypeDir: string): string[] {
  const files: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      const rel = toPosixPath(relative(prototypeDir, full));
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === ".git") continue;
        if (rel === "vendor/tone" || rel.startsWith("vendor/tone/")) continue;
        if (rel === "src/generated" || rel.startsWith("src/generated/")) continue;
        walk(full);
      } else if (entry.isFile() && AUDIT_EXTS.has(extname(entry.name).toLowerCase())) {
        files.push(full);
      }
    }
  };
  if (existsSync(prototypeDir)) walk(prototypeDir);
  return files.sort();
}

export async function runToneAuditStep(
  toneScriptPath: string,
  prototypeDir: string,
  env: Readonly<Record<string, string | undefined>>,
  timeoutMs: number,
): Promise<VerifyAllStep> {
  const files = collectAuditFiles(prototypeDir);
  if (files.length === 0) {
    return { id: "tone-audit", name: "Tone 静态审计", status: "failed", error: "未收集到可审计的 .tsx/.jsx/.ts/.vue/.svelte/.html/.css 文件" };
  }
  const result = await runSubprocess(process.execPath, [toneScriptPath, "audit", ...files, "--json"], timeoutMs, env);
  const parsed = parseJsonPayload(result.stdout, "tone.mjs audit");
  if (!parsed.ok) {
    return { id: "tone-audit", name: "Tone 静态审计", status: "failed", exit_code: result.status, seconds: result.seconds, error: parsed.error, stdout_snippet: parsed.snippet };
  }
  const d = parsed.data;
  const ok = result.status === 0 && Number(d["filesChecked"] ?? 0) > 0 && d["passed"] === true;
  return { id: "tone-audit", name: "Tone 静态审计", status: ok ? "passed" : "failed", exit_code: result.status, seconds: result.seconds, files: files.length, files_checked: d["filesChecked"], passed: d["passed"] };
}

export async function runToneVerifyStep(
  toneScriptPath: string,
  toneCacheDir: string,
  baseUrl: string,
  verifyOut: string,
  reviewPack: boolean,
  allViewports: boolean,
  baseEnv: Readonly<Record<string, string | undefined>>,
  timeoutMs: number,
  motion = false,
): Promise<VerifyAllStep> {
  const env = { ...baseEnv, TONE_UI_CACHE_DIR: toneCacheDir, TONE_UI_ORIGIN: baseUrl };
  const argv = [toneScriptPath, "verify", baseUrl, "--out", verifyOut, "--json"];
  if (allViewports) argv.push("--size", "desktop,mobile", "--modes", "light,dark");
  else argv.push("--size", "desktop", "--modes", "light");
  if (reviewPack) argv.push("--review-pack", "--sheet");
  if (motion) argv.push("--motion");
  const result = await runSubprocess(process.execPath, argv, timeoutMs, env);
  const parsed = parseJsonPayload(result.stdout, "tone.mjs verify");
  if (!parsed.ok) {
    return {
      id: "tone-verify",
      name: "Tone 视觉验证",
      status: "failed",
      exit_code: result.status,
      seconds: result.seconds,
      motion,
      ...(reviewPack ? { review_pack_dir: verifyOut } : {}),
      error: parsed.error,
      stdout_snippet: parsed.snippet,
    };
  }
  const d = parsed.data;
  const checks = Array.isArray(d["checks"]) ? d["checks"].filter(isPlainRecord) : [];
  const badInspector = checks
    .filter((item) => !isPlainRecord(item["inspector"]) || typeof item["inspector"]["score"] !== "number")
    .map((item) => String(item["name"] ?? "(未命名)"));
  const ok = result.status === 0 && d["passed"] === true && checks.length > 0 && badInspector.length === 0;
  return {
    id: "tone-verify",
    name: "Tone 视觉验证",
    status: ok ? "passed" : "failed",
    exit_code: result.status,
    seconds: result.seconds,
    checks: checks.length,
    viewport_scope: allViewports ? "all" : "desktop-light",
    viewports: checks.map((item) => ({
      mode: item["mode"] ?? null,
      width: isPlainRecord(item["viewport"]) ? (item["viewport"]["width"] ?? null) : null,
      height: isPlainRecord(item["viewport"]) ? (item["viewport"]["height"] ?? null) : null,
    })),
    passed: d["passed"],
    inspector_score_missing: badInspector,
    motion,
    tone_ui_origin: baseUrl,
    ...(reviewPack
      ? {
          review_pack_dir: verifyOut,
          sheet: d["sheet"] ?? null,
          sheet_review: d["sheetReview"] ?? null,
          review_packs: checks.map((item) => ({ name: String(item["name"] ?? "(未命名)"), review_pack: item["reviewPack"] ?? null })),
        }
      : {}),
  };
}
