/**
 * Design Index 前端常量定义（自 frontends/common.ts 拆分）。
 */

export const INDEX_RELATIVE_POSIX = ".workflow/runtime/context/design/index/design-index.json" as const;
export const MANIFEST_RELATIVE_POSIX = "output/design/设计集清单.json" as const;
export const DESIGN_ROOT_POSIX = "output/design" as const;
export const SCHEMA_VERSION = "design-index/v2" as const;

export const VALID_TYPES = ["map", "system", "contract", "module", "guide"] as const;

export const V2_NEW_TOP_LEVEL_KEYS = [
  "semantic_sha256",
  "file_semantic_sha256",
  "rules",
  "journeys",
  "state_path_findings",
  "warnings",
] as const;

export const V2_STATE_PATH_ERROR_CODES: ReadonlySet<string> = new Set([
  "state_deadlock_scc",
  "state_unterminated_cycle",
]);

export const REQUIRED_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  page: ["purpose", "roles", "entry_condition", "data_scope", "states"],
  block: ["purpose"],
  field: [
    "meaning",
    "source",
    "display_condition",
    "input_edit",
    "value_default",
    "interaction",
    "validation_feedback",
  ],
  operation: [
    "roles",
    "availability",
    "confirmation",
    "success_result",
    "state_change",
    "failure_recovery",
    "destination",
  ],
};

export const ATTRIBUTE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  purpose: ["目的", "用途", "主要任务", "页面目的", "区块目的"],
  roles: ["角色", "适用角色", "操作人", "责任角色"],
  entry_condition: ["进入条件", "前置条件", "入口条件", "准入条件"],
  data_scope: ["数据范围", "可见范围", "可见数据范围"],
  states: ["主要状态", "状态", "状态集合", "页面状态"],
  meaning: ["业务含义", "含义", "字段含义"],
  required: ["必填", "是否必填"],
  type: ["类型", "数据类型"],
  length: ["长度"],
  source: ["来源", "业务来源", "数据来源", "字段来源"],
  display_condition: ["展示条件", "显示条件", "可见条件"],
  input_edit: ["输入编辑", "输入/编辑", "输入与编辑", "编辑方式", "是否可编辑"],
  value_default: ["取值默认", "取值/默认", "取值与默认", "默认值"],
  interaction: ["交互", "交互方式"],
  validation_feedback: ["校验反馈", "校验与反馈", "校验", "反馈"],
  availability: ["可用条件", "展示与可用条件", "使用条件", "执行条件"],
  entry_source: ["入口/触发方式", "入口", "触发方式", "操作入口"],
  input_fields: ["输入（字段级）", "输入", "输入字段", "输入构成"],
  confirmation: ["确认", "确认方式", "二次确认"],
  success_result: ["成功结果", "成功后的结果", "预期结果"],
  state_change: ["状态变化", "数据与状态变化", "状态变更", "状态流转"],
  failure_recovery: ["失败恢复", "失败与恢复", "失败处理", "异常恢复"],
  destination: ["去向", "后续去向", "页面去向", "下一步去向"],
};

export const PAGE_OPTIONAL_ATTRIBUTE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  page_id: ["页面 ID", "页面ID", "页面标识"],
  terminal: ["所属端"],
  menu_hierarchy: ["所属端和菜单层级", "所属菜单和页面层级", "菜单层级", "所属菜单"],
  entry_return: ["入口和返回目标", "入口与返回目标", "入口与去向", "主要入口/去向"],
  core_object: ["核心数据对象", "所属对象", "核心对象"],
  page_type: ["页面类型"],
  route_path: ["路由路径"],
  applicable_system_rules: ["适用系统规则"],
  spec_inherit: ["规格继承"],
};

export const OPTIONAL_PAGE_PROJECTION_ATTRIBUTES: ReadonlySet<string> = new Set(
  Object.keys(PAGE_OPTIONAL_ATTRIBUTE_ALIASES),
);

export const ENTITY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  page: ["页面", "page"],
  block: ["区块", "区域", "block", "section"],
  field: ["字段", "field"],
  operation: ["操作", "动作", "operation", "action"],
};

export const OPERATION_ONLY_ATTRIBUTES: ReadonlySet<string> = new Set([
  "entry_source",
  "input_fields",
  "availability",
  "confirmation",
  "success_result",
  "state_change",
  "failure_recovery",
  "destination",
]);

export const FIELD_TABLE_HEADERS = [
  "字段名称",
  "业务含义",
  "字段来源",
  "展示条件",
  "输入与编辑规则",
  "取值与默认规则",
  "交互方式",
  "校验与反馈",
] as const;

export const FIELD_TABLE_ATTRIBUTE_KEYS = [
  "meaning",
  "source",
  "display_condition",
  "input_edit",
  "value_default",
  "interaction",
  "validation_feedback",
] as const;

export const OPERATION_TABLE_HEADERS = [
  "操作",
  "适用角色",
  "入口/触发方式",
  "输入（字段级）",
  "展示与可用条件",
  "是否二次确认",
  "成功结果",
  "数据与状态变化",
  "失败与恢复",
  "后续去向",
] as const;

export const OPERATION_TABLE_ATTRIBUTE_KEYS = [
  "roles",
  "entry_source",
  "input_fields",
  "availability",
  "confirmation",
  "success_result",
  "state_change",
  "failure_recovery",
  "destination",
] as const;
