/**
 * `prototype-mark-notes` 共享数据结构与常量（迁自 scripts/python/prototype-mark-notes.py）。
 *
 * 保真 4.2.4 全部契约：IR v2 4 键合并、bound 块保护、status=stale 剥离、page_perm_lines、sm: 实体指纹。
 */

export const MARK_CATEGORIES = ["口径", "权限", "流转", "校验", "结果"] as const;
export type MarkCategory = (typeof MARK_CATEGORIES)[number];

export const ANCHOR_FIELD = "field" as const;
export const ANCHOR_ACTION = "action" as const;
export const ANCHOR_INPUT = "input" as const;
export const ANCHOR_PAGE = "page" as const;
export type MarkAnchor = typeof ANCHOR_FIELD | typeof ANCHOR_ACTION | typeof ANCHOR_INPUT | typeof ANCHOR_PAGE;

export const FIELD_COLUMNS: Readonly<Record<string, MarkCategory>> = {
  业务含义: "口径",
  取值与默认规则: "口径",
  展示条件: "权限",
  输入与编辑规则: "权限",
  校验与反馈: "校验",
};

export const OP_COLUMNS: Readonly<Record<string, MarkCategory>> = {
  适用角色: "权限",
  展示与可用条件: "权限",
  是否二次确认: "校验",
  成功结果: "流转",
  数据与状态变化: "流转",
  后续去向: "流转",
  失败与恢复: "结果",
};

export const NOISE_CELLS: ReadonlySet<string> = new Set([
  "—", "-", "–", "无", "", "是", "否",
  "始终展示", "始终可用", "全部适用角色", "全部角色", "只读", "必选", "可选",
  "文本", "金额", "百分比", "日期", "日期时间", "标签", "下拉选择", "输入框",
  "留在当前页面", "不改变数据", "不改变任何数据",
  "保留 2 位小数和千分位", '保留 2 位小数并加“%”', '保留 2 位小数并加"%"',
  "无特殊规则", "不产生系统动作",
  "默认全部", "无默认", "空值", "为空时标红并提示", "为空时提示", "为空时标红",
]);

export const TRIVIAL_CELLS: ReadonlySet<string> = new Set(["测试", "无", "", "始终展示", "只读", "文本", "文本展示"]);

export const GENERIC_MATCH_STOPWORDS: ReadonlySet<string> = new Set([
  "状态", "名称", "备注", "说明", "时间", "日期", "操作", "保存", "提交",
  "取消", "删除", "编辑", "新增", "查询", "重置", "详情", "列表", "关闭",
  "确认", "返回", "编号", "序号", "类型", "id", "ID", "no", "NO",
]);

export const DISPLAY_LOCATION = /^[^，；]{0,10}?(?:行|页|列|区|表头|明细)(?:中|内)?(?:展示|显示)$/;
export const FORMAT_CLAUSE = /[；;，,]?\s*(?:展示)?保留\s*2\s*位小数(?:并带千分位|带千分位|并加[“"]%[”"]|带[“"]%[”"])?/g;
export const NULL_CLAUSE = /[；;，,]?\s*(?:为空|未提交|无值|未填写)?(?:时)?显示[“"「]?[-—–][”"」]?/g;
export const NULL_SENTENCE = /^.{0,24}?(?:为空|空字段|未提交|无值|未填写|未选择|缺失|不存在|暂无)(?:（[^）]*）)?(?:时|后)?(?:显示|展示)[“"「]?[-—–][”"」]?$/;
export const CONTROL_CLAUSE = /^(?:只读|必填|必选|可选|可编辑|不可编辑|文本|金额|百分比|日期|日期时间|标签|下拉选择|输入框)$/;
export const TRIVIAL_CLAUSE = /^(?:不(?:改变|影响|修改|参与|涉及|做|设|设置|提供|另设|支持))[^，；]{0,20}$/;
export const FIELD_LIST = /^(?:表头|明细|列)(?:展示|显示|固定为)[^；]*、[^；]*$/;
export const EXAMPLE_HEAD = /^(?:计算示例|示例|举例|例如)/;
export const GENERIC_OP_TEXT = /^(?:按筛选条件刷新列表|恢复默认筛选条件|恢复当前年度、当前季度和全部状态|进入(?:新增|编辑|只读)?(?:页面|详情)|回到[^，；]{0,8}列表|留在当前页面[^，；]*|清空选择|按条件刷新(?:汇总|明细列表|列表)|清空筛选并恢复默认范围|(?:保存|生成|提交|驳回|通过|导出)成功[^，；]{0,12}(?:提示)?|(?:查询|读取|加载)失败[^，；]{0,12}(?:重试|提示)[^，；]*)$/;
export const DISPLAY_CONDITION_NOISE = /^(?:始终展示|编辑和只读时展示|编辑时展示|只读时展示)$/;

export const INPUT_BLOCK_KEYWORDS: readonly string[] = ["筛选", "查询", "表单", "要素", "录入"];
export const TABLE_BLOCK_SUFFIXES: readonly string[] = ["列表", "明细", "记录", "轨迹", "结果", "视图", "矩阵", "表结构"];
export const INPUT_WIDGET_RE = /输入|下拉|选择|单选|多选|复选|开关|滑块|上传/;
export const READONLY_EDIT_RE = /^(?:只读|—|-|–|无)?$/;

export const TEMPLATE_KEYS: Readonly<Record<string, MarkCategory>> = {
  适用条件: "权限",
  交互: "流转",
  文件标题: "口径",
  文件名: "口径",
  表头信息: "口径",
  表头: "口径",
  表列: "口径",
  明细表列: "口径",
  明细信息: "口径",
  固定值: "口径",
  "规格/服务标准": "口径",
  备注: "口径",
  合计行: "口径",
  底部签字栏: "口径",
  底部栏: "口径",
  线下确认区: "口径",
  对账周期: "口径",
  固定留空: "口径",
  不包含字段: "口径",
  空值处理: "校验",
};

export const TEMPLATE_SKIP: ReadonlySet<string> = new Set(["不包含字段", "不包含"]);
export const EXPORT_COMMON_SKIP_RE = /导出失败|数据量超出当前导出能力|当前筛选范围|不受页面分页限制|不设置业务行数上限|筛选条件|缩小筛选范围|空筛选范围/;
export const EXPORT_COMMON_ALLOW_RE = /文件格式|工作簿|工作表|导出文件|(?:一项|每项|每次|一份)导出/;
export const ECHO_FILLER = /所属|的|为|本|其|该|所在|实际|当前|页面|展示|显示|区域|字段|中|合计|名称|编号|时间|人|账号|状态|比例|金额|费用|日期|说明|数量|类型|值|系统|自动|全部/g;

export const BOUND_BLOCK_SOURCE =
  "<!--\\s*bound:begin\\s+id=[^\\n]+?hash=([0-9a-f]{12})(?:\\s+status=(stale|fresh))?\\s*-->[\\s\\S]*?<!--\\s*bound:end\\s+id=[^\\n]+?-->";

export interface MarkTable {
  readonly kind: "field" | "op";
  readonly header: readonly string[];
  readonly rows: readonly Readonly<Record<string, string>>[];
  readonly page: string;
  readonly block: string;
  readonly line: number;
}

export interface MarkDesignData {
  readonly tables: readonly MarkTable[];
  readonly rules: readonly (readonly [string, string, number])[];
  readonly display: Readonly<Record<string, readonly string[]>>;
  readonly export_common: readonly string[];
  readonly templates: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
}

export interface MarkEntry {
  id: number;
  readonly label: string;
  readonly anchor: MarkAnchor;
  readonly page: string;
  block: string;
  readonly raw_block: string;
  readonly cats: Record<MarkCategory, string[]>;
  readonly source: string;
  readonly raw: string[];
  frozen_body: string;
  bound_refs: string[];
  bound_hash: string;
  preserved_unmatched: boolean;
}

export interface ExistingNote {
  readonly id: number;
  readonly page: string;
  readonly label: string;
  readonly anchor: MarkAnchor;
  readonly block: string;
  readonly body: string;
  readonly order: number;
}

export interface TodoExtra {
  readonly kind: "template" | "merge";
  readonly title: string;
  readonly lines: readonly string[];
}

export interface RawNoteSection {
  readonly pageName: string;
  readonly rawText: string;
  readonly isTarget: boolean;
}

export interface MarkPartitionResult {
  readonly headerComment: string;
  readonly sections: readonly RawNoteSection[];
  readonly targetExistingNotes: readonly ExistingNote[];
  readonly otherEntryCount: number;
  readonly reservedIds: ReadonlySet<number>;
  readonly targetRawText: string;
}

export interface MarkCheckDiffItem {
  readonly status: "added" | "updated" | "removed" | "id_changed";
  readonly page: string;
  readonly label: string;
  readonly anchor: string;
  readonly block: string;
  readonly old_id?: number;
  readonly new_id?: number;
}

export interface MarkCheckDiff {
  readonly has_changes: boolean;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly removed: number;
  readonly id_changed: number;
  readonly items: readonly MarkCheckDiffItem[];
}

export function cleanRefToken(value: unknown): string {
  return String(value ?? "")
    .trim()
    .replaceAll("-->", "")
    .replaceAll(">", "_")
    .replaceAll("<", "_")
    .replaceAll(":", "_")
    .replace(/[\s,，]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function createMarkEntry(init: {
  readonly id: number;
  readonly label: string;
  readonly anchor: MarkAnchor;
  readonly page: string;
  readonly block?: string;
  readonly raw_block?: string;
  readonly source?: string;
  readonly frozen_body?: string;
  readonly preserved_unmatched?: boolean;
}): MarkEntry {
  return {
    id: init.id,
    label: init.label,
    anchor: init.anchor,
    page: init.page,
    block: init.block ?? "",
    raw_block: init.raw_block ?? "",
    cats: { 口径: [], 权限: [], 流转: [], 校验: [], 结果: [] },
    source: init.source ?? "",
    raw: [],
    frozen_body: init.frozen_body ?? "",
    bound_refs: [],
    bound_hash: "",
    preserved_unmatched: init.preserved_unmatched ?? false,
  };
}

export function entryIsEmpty(entry: MarkEntry): boolean {
  return !MARK_CATEGORIES.some((cat) => entry.cats[cat].length > 0);
}

export function tableRowAnchor(table: MarkTable, row: Readonly<Record<string, string>>): MarkAnchor {
  if (table.kind === "op") return ANCHOR_ACTION;
  if (INPUT_BLOCK_KEYWORDS.some((k) => table.block.includes(k))) return ANCHOR_INPUT;
  if (TABLE_BLOCK_SUFFIXES.some((s) => table.block.endsWith(s))) return ANCHOR_FIELD;
  const widget = (row["交互方式"] ?? "").trim();
  const editable = (row["输入与编辑规则"] ?? "").trim();
  if (INPUT_WIDGET_RE.test(widget) && !READONLY_EDIT_RE.test(editable) && !editable.includes("固化且只读")) {
    return ANCHOR_INPUT;
  }
  return ANCHOR_FIELD;
}

export function isLabelEcho(label: string, text: string): boolean {
  if (!label || !text.includes(label)) return false;
  const rest = text.replaceAll(label, "").replace(ECHO_FILLER, "");
  return rest.length <= 2;
}

function isSimilar(a: string, b: string): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  if (sa.size === 0 || sb.size === 0) return false;
  let inter = 0;
  for (const ch of sa) if (sb.has(ch)) inter += 1;
  return inter / Math.min(sa.size, sb.size) >= 0.85;
}

export function addEntryItem(entry: MarkEntry, cat: MarkCategory, rawText: string): void {
  const text = rawText.trim();
  if (TRIVIAL_CELLS.has(text)) {
    if (!entry.raw.includes(text)) entry.raw.push(text);
    return;
  }
  if (!text || NOISE_CELLS.has(text) || CONTROL_CLAUSE.test(text)) return;
  if (!entry.raw.includes(text)) entry.raw.push(text);
  if (isLabelEcho(entry.label, text)) return;

  const parts = text.split(/[；;]/).filter((p) => p.trim().length > 0);
  const kept: string[] = [];
  for (const rawPart of parts) {
    const part = rawPart.trim().replace(/[。.]+$/, "");
    if (!part) continue;
    if (NULL_SENTENCE.test(part) || DISPLAY_LOCATION.test(part)) continue;
    if (FIELD_LIST.test(part)) continue;
    let piece = part.replace(FORMAT_CLAUSE, "").replace(/^[，,。 ]+|[，,。 ]+$/g, "");
    piece = piece.replace(NULL_CLAUSE, "").replace(/^[，,。 ]+|[，,。 ]+$/g, "");
    if (piece && NULL_SENTENCE.test(`${piece}。`)) continue;
    if (!piece || NOISE_CELLS.has(piece) || CONTROL_CLAUSE.test(piece) || TRIVIAL_CLAUSE.test(piece)) continue;
    if (entry.anchor === ANCHOR_ACTION && GENERIC_OP_TEXT.test(piece)) continue;
    if (!kept.includes(piece)) kept.push(piece);
  }
  if (kept.length === 0) return;
  const normalized = kept.join("；");
  for (const otherCat of MARK_CATEGORIES) {
    const items = entry.cats[otherCat];
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const existing = items[i] ?? "";
      if (normalized === existing || (normalized.length < existing.length && normalized.includes(existing))) {
        return;
      }
      if (normalized.length > existing.length && existing.includes(normalized)) {
        items.splice(i, 1);
        continue;
      }
      if (isSimilar(normalized, existing)) {
        if (normalized.length <= existing.length) return;
        items.splice(i, 1);
      }
    }
  }
  entry.cats[cat].push(normalized);
}

export function entryOnlyGeneric(entry: MarkEntry): boolean {
  if (entry.anchor !== ANCHOR_ACTION) return false;
  const parts = entry.raw
    .flatMap((raw) => raw.split(/[；;]/))
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.every(
    (p) =>
      GENERIC_OP_TEXT.test(p) ||
      NULL_SENTENCE.test(p) ||
      DISPLAY_LOCATION.test(p) ||
      TRIVIAL_CLAUSE.test(p) ||
      NOISE_CELLS.has(p) ||
      CONTROL_CLAUSE.test(p),
  );
}
