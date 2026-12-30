<!-- context:prototype-guidelines-entry:start -->
# 原型视觉指南

> 渐进披露：入口只管路由与裁决，勿整目录通读。

## 常驻 4 个

- 本入口：路由与裁决
- `composition/base.md`：构图底线
- `tone-zh-habits.md`：中文/PC 习惯
- `scripts/tone-cache/start.md`：Tone 11 条原则（只读挂载）

## 按需 5 张

| 当前任务 | 装载短卡 |
|---|---|
| 把 DESIGN.md 落成变量 | `prototype-design-md-spec` |
| 中后台/台账/详情/表单/工作台 | `composition-workbench` |
| BI 报表/驾驶舱大屏 | `composition-dashboard` |
| 移动端/小程序（仅明示要求时） | `composition-mobile` |
| 门户/首页/查单 | `composition-portal` |

单页挂 1 张对应端微卡（可加 `prototype-design-md-spec`，共 1–2 张）；跨页选 2–4 张，单页四端不叠。项目根跑 `node $BUNDLE/scripts/tone.mjs` 的 `audit`（excl `vendor/tone/`）、`verify`（`notes.md -> 204`）、`theme`/`compare`；`spm-prototype-audit.ts` 检 10 条静态规则，`prototype-inspect.ts` 检 4 项运行底线。

查件只读 `$BUNDLE/scripts/tone-cache/`；`api/recipe` 隔离见 `prototype-writing.md`。

## 冲突裁决铁律

1. 产品事实与平台契约最高：Design 业务事实、DOM 锚点、权限、状态机、无障碍、零外部 CDN 不可被风格覆盖。
2. 项目 `DESIGN.md` 第二：与通用工艺冲突时，项目 `DESIGN.md` 胜出。
3. 常驻底线与短卡只在 `DESIGN.md` 未覆盖处生效。
4. **对 `start.md` 的覆写**：仅取 P0-01～P1-11 语义（`Tone P0-xx/P1-xx` 为上游原则编号，非 ShitPM 审查严重度）。`DESIGN.md`/`tokens.css`、Align（走 `references/align-writing.md`）、默认浅色 PC 端及本机 `$BUNDLE/scripts/tone-cache/` 离线查件（不访在线 `/r/tone/*` 与外链脚本）均以 ShitPM 为准；禁跑 `scaffold`、`audit --align`、`--receipt`、`--fix --write`；`verify --motion` 默认关、按需显式开；`plan` 不覆盖页面布局路由；`44px`/`16px` 与深色按需启用；焦点兼容 `.tone-focus`/`:focus-visible`，`superellipse` 仅作上游渐进增强。
<!-- context:prototype-guidelines-entry:end -->

<!-- context:prototype-core-rules:start -->
## 原型阶段常驻硬边界

- 零构建但用 Tone 底座：只通过 `templates/prototype/vendor/tone/` 的 5 个官方分包（`tone-core` / `tone-workbench` / `tone-dashboard` / `tone-mobile` / `tone-portal`）、`tone-runtime.css` 与离线 MiSans 运行；零外部 CDN，图表只用本地离线 ECharts。
- `output/prototype/tokens.css` 只做项目换肤覆写，加载顺序在 `tone-runtime.css` 之后；页面不写死 `#hex`、`rgb()`、`rgba()`，不另起第二套主题。
- 所有标准页、自由页与首页的 `mount` 返回清理函数；403/404/500 结果页用 React 挂载 `ToneEmptyState`，结果宿主保留 `data-result`。
- `data-page` 与 `data-mode` 由 `src/app.js` 路由容器唯一输出；业务状态锚点统一 `data-spm-state`，禁止写业务 `data-state`；`data-field`、`data-field-kind="input"`、`data-spm-state`、`data-mark-scope`、行/列操作容器只挂非交互 `div` / `span` 外层，`data-operation` 直接传给 `ToneButton`；不新增 `normalizePageSpec`。
- 弹层统一走 `ToneDialog` / `ToneConfirmDialog`（经 Portal `[data-tone-portal-layer="true"]`，角色为 `dialog` / `alertdialog`），不用原生 `<dialog>` 结构断言，也不再使用旧 `openModal`。
- Mark 根统一 `#proto-mark-root`；仅当 `notes.md` 含至少一条有效 `##` 批注条目时默认显示开关与气泡，默认空模板占位或移除 `notes.md` 时静默不挂载、不误报。
- 同一 `[data-mark-scope]` 内同类交互锚点及 `<th>`/`<dt>` 表头锚点不重复；跨区块允许同名，由 Mark 消歧。
<!-- context:prototype-core-rules:end -->

<!-- context:prototype-writing-routing:start -->
## 写页面顺序

1. 定结构：先按 `页面布局方案.md` 写出分区和唯一焦点，不先挑组件。
2. 定行为：补角色切换联动、状态差异、空态、错误态、加载态和离页守卫。
3. 定内容：最后填真实业务字段、操作和文案，删掉研发解释性文字。

每页只装载与本页相关的短卡；页面之间只换内容不换节奏时，回 `composition-base` 重做配比。
<!-- context:prototype-writing-routing:end -->

<!-- context:prototype-review-routing:start -->
## Review 顺序

1. 先查断任务、丢数据、误导状态、不可达路径。
2. 再查加载、空、错、成功、禁用、角色切换后的可见范围。
3. 再查流程、层级、页面结构（默认浅色 PC 桌面端）与 `DESIGN.md` 漂移。
4. 最后查视觉、动效与代码清理；结论必须带位置和证据。
<!-- context:prototype-review-routing:end -->
