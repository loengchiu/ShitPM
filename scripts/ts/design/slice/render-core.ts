/**
 * Design IR v2 切片 Markdown 渲染核心（迁自 scripts/python/ir_slice.py）。
 */

import { isPlainRecord } from "../../lib/index.ts";

function asRecordList(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isPlainRecord) : [];
}

export function renderSliceMarkdown(data: Readonly<Record<string, unknown>>): string {
  const mod = String(data["module"] ?? "");
  const fid = String(data["file_id"] ?? "");
  const pageName = typeof data["page"] === "string" ? data["page"] : "";
  let titleScope = `${mod}（${fid}）`;
  if (pageName) {
    titleScope += ` · 页面：${pageName}`;
  }
  const semSha = String(data["semantic_sha256"] ?? "");

  const lines: string[] = [
    `# Design 切片：${titleScope}`,
    "",
    `- schema_version: \`${String(data["schema_version"] ?? "")}\``,
    `- file_sha256: \`${String(data["file_sha256"] ?? "")}\``,
    `- semantic_sha256: \`${semSha || "（未覆盖，回退整文件指纹）"}\``,
    "",
  ];

  const pages = asRecordList(data["pages"]);
  lines.push(`## 页面（${pages.length}）`);
  for (const p of pages) {
    const inherited = p["inherited_from"] ? `（继承自：${String(p["inherited_from"])}）` : "";
    lines.push(`- **${String(p["name"] ?? "")}** \`${String(p["id"] ?? "")}\`${inherited}`);
  }
  lines.push("");

  const blocks = asRecordList(data["blocks"]);
  lines.push(`## 区块（${blocks.length}）`);
  for (const b of blocks) {
    const ro = Array.isArray(b["conventional_readonly_fields"]) ? b["conventional_readonly_fields"].map(String) : [];
    const roNote = ro.length > 0 ? `｜常规只读字段：${ro.join(", ")}` : "";
    lines.push(`- **${String(b["name"] ?? "")}** \`${String(b["id"] ?? "")}\`${roNote}`);
  }
  lines.push("");

  const fields = asRecordList(data["fields"]);
  lines.push(`## 字段（${fields.length}）`);
  for (const f of fields) {
    const attrs = isPlainRecord(f["attributes"]) ? f["attributes"] : {};
    const summaryAttrs = Object.keys(attrs)
      .sort()
      .filter((k) => attrs[k] !== "" && attrs[k] !== null && attrs[k] !== undefined)
      .map((k) => `${k}=${String(attrs[k])}`)
      .join("，");
    lines.push(`- **${String(f["name"] ?? "")}** \`${String(f["id"] ?? "")}\`${summaryAttrs ? `：${summaryAttrs}` : ""}`);
  }
  lines.push("");

  const operations = asRecordList(data["operations"]);
  lines.push(`## 操作（${operations.length}）`);
  for (const op of operations) {
    const attrs = isPlainRecord(op["attributes"]) ? op["attributes"] : {};
    const summaryAttrs = Object.keys(attrs)
      .sort()
      .filter((k) => attrs[k] !== "" && attrs[k] !== null && attrs[k] !== undefined)
      .map((k) => `${k}=${String(attrs[k])}`)
      .join("，");
    lines.push(`- **${String(op["name"] ?? "")}** \`${String(op["id"] ?? "")}\`${summaryAttrs ? `：${summaryAttrs}` : ""}`);
  }
  lines.push("");

  const permissions = asRecordList(data["permissions"]);
  lines.push(`## 权限（${permissions.length}）`);
  for (const perm of permissions) {
    const role = String(perm["role"] ?? "");
    const scope = String(perm["page"] ?? perm["scope"] ?? "");
    const actions = Array.isArray(perm["actions"]) ? perm["actions"].map(String) : [];
    if (role || scope) {
      const actText = actions.length > 0 ? actions.join("、") : "仅查看";
      lines.push(`- **${role}**｜页面：${scope}｜可执行操作：${actText}`);
    } else {
      lines.push(`- ${JSON.stringify(perm)}`);
    }
  }
  lines.push("");

  const sms = asRecordList(data["state_machines"]);
  lines.push(`## 状态机（${sms.length}）`);
  for (const sm of sms) {
    const stList = asRecordList(sm["states"]);
    const stNames = stList.map((s) => String(s["name"] ?? ""));
    const lifecycles = [...new Set(stList.map((s) => String(s["lifecycle"] ?? "").trim()).filter(Boolean))].sort();
    const patternLabel =
      String(sm["pattern"] ?? "").trim() ||
      (lifecycles.length > 0 ? lifecycles.join("/") : sm["legacy_state_table"] ? "旧六列" : "未标注");
    const trLen = Array.isArray(sm["transitions"]) ? sm["transitions"].length : 0;
    lines.push(`- **${String(sm["entity"] ?? "")}**（${patternLabel}）：状态 ${stNames.join(" / ")}；流转 ${trLen} 条`);
  }
  lines.push("");

  const findings = asRecordList(data["state_path_findings"]);
  lines.push(`## 状态路径反例（${findings.length}）`);
  for (const item of findings) {
    const objLabel = item["object"] ? `（${String(item["object"])}）` : "";
    lines.push(`- [${String(item["severity"] ?? "")}] \`${String(item["code"] ?? "")}\`${objLabel}：${String(item["message"] ?? "")}`);
  }
  lines.push("");

  const rules = asRecordList(data["rules"]);
  lines.push(`## 业务规则底账（${rules.length}）`);
  for (const r of rules) {
    const rSrc = String(r["file_id"] ?? r["source_file_id"] ?? "");
    const layer = String(r["layer"] ?? "").trim();
    const srcMeta = rSrc && layer ? `${rSrc}｜${layer}` : rSrc || layer;
    const stmt = String(r["statement"] ?? r["conclusion"] ?? r["condition"] ?? r["summary"] ?? "");
    const targets = String(r["targets"] ?? "").trim();
    const targetNote = targets ? `（涉及：${targets}）` : "";
    lines.push(`- **${String(r["id"] ?? "")}**（${srcMeta}）：${stmt}${targetNote}`);
  }
  lines.push("");

  const journeys = asRecordList(data["journeys"]);
  lines.push(`## 用户旅程（${journeys.length}）`);
  for (const j of journeys) {
    const rolesFallback = Array.isArray(j["roles"]) ? j["roles"].map(String).join("、") : "";
    const parts = [
      String(j["trigger"] ?? ""),
      String(j["role_raw"] ?? rolesFallback),
      j["goal"] ? `目标：${String(j["goal"])}` : "",
      j["before_view"] ? `先看：${String(j["before_view"])}` : "",
      j["input_action"] ? `输入与动作：${String(j["input_action"])}` : "",
      j["outcome_fallback"] ? `去向/退路：${String(j["outcome_fallback"])}` : "",
    ].filter(Boolean);
    lines.push(`- ${parts.join("｜")}`);
  }
  lines.push("");

  const terms = asRecordList(data["glossary_terms"]);
  lines.push(`## 术语表命中（${terms.length}）`);
  for (const t of terms) {
    const aliases = Array.isArray(t["aliases"]) ? t["aliases"].map(String).join("、") : "";
    const definition = String(t["definition"] ?? "").trim();
    const detailParts: string[] = [];
    if (definition) {
      detailParts.push(definition);
    }
    if (aliases) {
      detailParts.push(`禁用别名：${aliases}`);
    }
    const suffix = detailParts.length > 0 ? `（${detailParts.join("；")}）` : "";
    lines.push(`- **${String(t["canonical"] ?? "")}**${suffix}`);
  }
  lines.push("");

  const indexErrors = asRecordList(data["index_errors"]);
  const glossaryErrors = asRecordList(data["glossary_errors"]);
  if (indexErrors.length > 0 || glossaryErrors.length > 0) {
    lines.push("## 诊断告警");
    for (const err of indexErrors) {
      lines.push(`- [index_error] \`${String(err["code"] ?? "")}\`：${String(err["message"] ?? "")}`);
    }
    for (const err of glossaryErrors) {
      lines.push(`- [glossary_error] \`${String(err["code"] ?? "")}\`：${String(err["message"] ?? "")}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
