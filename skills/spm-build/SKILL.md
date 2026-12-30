---
name: spm-build
description: "下游产物构建：基于 Design 生成或更新 PRD、交互原型与原型只读标注。触发：写 PRD、做交互原型、给原型加只读标注。"
---

## CONTRACT

- 定位：`spm-build` 承接 `spm-design` 唯一产品事实源，按 `prd` / `prototype` / `mark` 三模式工作；在业务项目根目录执行，`$BUNDLE` 为 ShitPM 安装目录，规则、模板、脚本在 `$BUNDLE/`。
- 事实源：设计集清单登记的正式 Design 文件为唯一产品事实源；Prototype、旧 PRD、示例、经验与 `output/verification/` 不得覆盖或补造 Design。PRD 与 Prototype 互不为前置；`output/design/体验指南/`（`GUI-*`）只服务原型，PRD 不读、不引用、不登记为输入。
- 输出边界：PRD 只写 `output/prd/`（默认 `prd.md`，分模块/迭代见 `--card modular`）、`.workflow/provenance/prd.json` 与 status；Prototype 写 `output/prototype/` 与 provenance/status；Mark 只写 `output/prototype/mark/notes.md` 与 `notes.todo.md`。
- 开始前运行 `node $BUNDLE/scripts/ts/stage-context.ts --project-root .`；`design_change.kind=legacy_transaction_detected` 时只报告并请用户确认 Design 完整后清理 `.workflow/runtime/design-change/`，不恢复旧事务。
- 上下文按 `contracts/context-loading.manifest.json` 与 `context-pack.ts` 分层装载，不整读无关模块、整套规则；写作前直接读系统级基线（及目标模块）完整术语表。

## GOAL

1. PRD：研发可评审、单模块自包含；后端、前端、测试三视角都能从模块公共规则与页面节确定对象、状态、规则、写入、失败保留与终态。
2. Prototype：按 Design 与体验指南生成零构建的 Tone React 交互原型；先双标杆定调，再批量推进；页面行为、角色切换、状态与 Design 一致。
3. Mark：为已有原型旁挂只读不可见规格 `mark/notes.md`，达到“不开 PRD 也能实现和判断”，不改原型源码。

## SAFETY

- 不改 Design、不自行拍板高影响未决事项、不把未决事实写成确定行为；需要改 Design 时交 `spm-fix` 回写。
- 不新增 Design 未授权的页面、状态、权限、规则、流程或系统边界；不把高影响未知留给下游猜测。
- PRD 不以“详见原型”替代字段口径、校验、计算或导出口径；不写控件形态、按钮位置、布局等可见信息；不写规则 ID、验证包位置、对象标注、作者说明、过程记录、空章节或“待补充/待定/按配置/按规则处理/详见原型”占位；禁用页面代称 `P-XXX-01` 与版本记录内部流水账（见 `references/prd-writing-rules.md` §9 与 `references/prd-versioning.md`）；不整篇重写，只改指定对象、页面、动作或问题。
- 原型用 Tone 底座零构建运行，不联网加载外部资源，基础模板零图表依赖；默认只做浅色 PC 桌面端（1440×900），不加移动端断点、移动端专属交互或主题切换；仅当需求、`DESIGN.md` 或 `页面布局方案.md` 明确要求移动端时才按需加载 `composition-mobile` 并实现，仅当明确要求深色主题时才实现深色（`cockpit` 驾驶舱自带的深色视觉属页面类型，不属“深色模式”）；不手写 `data-page`；业务锚点写 `data-field`、`data-operation`、`data-spm-state`、`data-mark-scope`，只挂非交互 `div` / `span` 外层；弹层用 `ToneDialog` / `ToneConfirmDialog`，不依赖旧 `[data-dialog-*]` 属性；同一 `[data-mark-scope]` 内同类交互锚点及 `<th>`/`<dt>` 表头锚点不重复。
- 旧 `routes.jsx` + `vendor/runtime.js` 停止并按 2.1.x 人工决定；模板缺失、清单不可读、外部 CDN、console 报错或无法消除的运行时错误停止并报告。
- Mark 只写 `output/prototype/mark/notes.md`（及 `notes.todo.md`），绝不修改 `output/prototype/src/`、`tokens.css`、`index.html`、`mark/mark.js`、`mark/mark.css`、Design 或 PRD；无可靠承接位时不改页面或用无关容器硬塞，高影响问题只结构化输出交 `spm-fix`。
- Mark 只写画面看不出来的内容；禁止聚合到整块容器（`page` 级只进面板）；每条可直接转成断言；同一角标不混合 Design 与 PRD；未定事实不写结论；不因角标多合并或删除控件。
- 不能据此宣布的结论：Build 完成不等于研发无歧义、逻辑零缺陷或 Design 全量一致；仍需独立 Review 与真实试读。

## ROUTING

- **R01 入口判定**：WHEN 用户要求 PRD、原型或 Mark（初始化/增量）→ THEN 进入对应模式；Mark 初始化或增量未明确时只问一个短问题；主动发现产品/交互问题不在 Mark 内处理。
- **PRD**：`node $BUNDLE/scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage prd --pass module [--example page] [--card <scenes|data|modular|prose-sync>] --module <模块名>`（首模块 `--example page`，写作另装 `--pass writing`）；细则见 `references/prd-writing-rules.md`。
- **Prototype**：`node $BUNDLE/scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage prototype --pass writing [--card <prototype-design-md-spec|composition-workbench|composition-dashboard|composition-mobile|composition-portal>]`；验收装 `--pass review`；细则见 `references/prototype-writing.md` 与 `references/prototype-page-types.md`。
- **Mark**：`node $BUNDLE/scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage prototype --pass mark [--card prose-sync]`（优先 `prototype-mark-notes.ts --check|--write` 机械直出，`prototype-mark-check.ts` 校验）；细则见 `references/prototype-mark-injection.md`。
- **Path A 微改快通道**：单页文案、样式或小字段的单点微改可直接改目标文件，不重跑整套装载；改后仍须跑对应只读检查（见各模式细则的验收清单）。
- **R10 失败与停止**：WHEN 遇到不明指令、输入不可读、事实冲突、高影响缺失或无法消除的报错 → THEN 记录位置与原因后停止，不猜测、不补造、不伪装通过；PRD 高影响冲突回 Design；Mark 高影响问题输出归属层、改什么、改成什么、影响范围、来源、建议处理六项，承接缺口输出事实、影响页面、缺失承接、来源、建议处理，均交 `spm-fix` 回写 Design。

## FLOW

1. 入口判定并运行 stage-context 确认 Design 状态（R01）。
2. PRD：装载与写作模式 → 结构与语义写作 → 交付检查与依据。
3. Prototype：装载与工程 → 双标杆定调 → 写作 → 减法轮与 4 项真交互检查 → 验收与依据。
4. Mark：前置核对与机械抽取 → 补齐五类缺口 → 格式、命名与浏览器验证 → 两版交付。
5. 异常按 R10 停止并报告。

## TOOLS

- 补充规则：`references/prd-writing-examples.md`、`references/prd-scene-checklist.md`、`references/data-definition-rules.md`；脚本均在 `$BUNDLE/scripts/`；上下文见 `contracts/context-loading.manifest.json`。
