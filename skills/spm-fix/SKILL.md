---
name: spm-fix
description: "局部同步修复：按事实链把改动回写 Design 并同步已有下游。触发：修审查缺陷、改需求同步下游、修正跨产物不一致。"
---

## CONTRACT

- 从系统 prompt 读取 `$BUNDLE`；bundle 资源走 `$BUNDLE/`，项目产物位于当前根目录 `.workflow/` 与 `output/`。
- Design 是唯一高影响产品事实源，语义变化必须回写唯一归属文件；PRD、Prototype 与 `output/verification/` 是并列下游，只同步实际存在且受影响的下游，不自动创建不存在的下游。
- 体验指南（`GUI-*`）仅服务原型，`record-inputs` 对 PRD 自动拒收 `GUI-*`、对 Prototype 自动追加 `GUI-*`，PRD 保持 `current`；纯格式/措辞/表现修改可只改对应下游（直接改 PRD 遵循 `references/prd-writing-rules.md` §4 与 §9，不整篇迁移存量）。
- 仅因 `P0/P1` 缺陷或用户明确点名的 `P2` 触发修复，不因非阻塞 P2 自动返工或三层联动；单域修复不扰动无关域；指令明确时一次 Fix 连续完成，遇未拍板业务口径立刻硬停交人拍板、严禁 AI 代拍；无法判断影响范围按高影响处理。

## GOAL

1. 将用户明确的“改什么、改成什么”沿唯一事实归属同步闭合至全部实际受影响的下游与验证包。
2. 保持局部修改：不整篇重写、不创建不存在产物、不把高影响语义偷渡到下游补丁。
3. 输出修改位置、同步范围、检查结果、逐号核销表与“宣称与实际对照”。

## SAFETY

- 只同步实际存在下游；以正式 Design 为唯一事实源；不整篇重写无关产物；不自动循环调用 `spm-fix`、不自动推进阶段或启动 Review。
- 不把 `stale` 验证条目当有效证据，不用 `ai_inference` 冒充独立来源；遇未拍板业务口径或无法形成唯一产品事实时立刻硬停交人拍板，严禁 AI 代拍。
- 检查失败保留 `affected`/`incomplete` 状态并如实报告，不用“已修改”概括，不伪装通过；局部修复不得自动在 PRD 文档信息表追加内部 review/fix 版本记录行（见 `references/prd-versioning.md`）。

## POLICY

### WHEN→THEN
- **R01 指令解析与模型分诊**：WHEN 收到修改指令 → THEN 必须明确“改什么、改成什么”（给出业务原则可推导）；涉及模型变更、重复纠正或幻觉时先按 `fix-core-signals` 做六项分诊，任一项变化或无法判断时禁止局部补丁，必须回到 `spm-design` 重建受影响闭环（并写回 `output/align/align.md` 纠正记录），六项均不变才做局部修复。
- **R02 归属定位与切片**：WHEN 指令已解析 → THEN 判断修改层级，用设计地图、设计集清单或 `design-index.ts slice --project-root . --module <模块名>` 定位唯一事实归属文件与 `规则 ID`。
- **R03 输入事实源**：WHEN 开始 Fix → THEN 按序读取用户指令、`.workflow/status.json`、受影响产物、`$BUNDLE/references/fix-core.md`（默认薄常驻；完整传播细则仅在 `--card propagation` 时读取 `$BUNDLE/contracts/fix-propagation-rules.md`；语义指纹分诊与 `规则 ID` 定位加 `--card semantic-diff`）、设计地图与清单及必要下游规范，不读取无关阶段资源。
- **R04 上下文装载与影响面枚举**：WHEN 准备执行 → THEN 运行 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage fix --pass core`；仅当 Design 语义变化或归属/信号不确定时加 `--card propagation` 并按 `contracts/fix-propagation-rules.md` 第四节步骤 1 完成**影响面枚举**；需要判断文案微调跳过、按 `规则 ID` 定位或修路径反例时加 `--card semantic-diff`；处理下游标黄人话同步规则时加 `--card prose-sync`。
- **R05 Design 改写与双指纹分诊**：WHEN 修改 Design → THEN 由主会话单写者编辑正式文件（同步旅程表 `《页面名》`/`《页面名·操作名》` 引用与 10 分钟地图摘要），跑 `design-set.ts sync --project-root .`、`sync --write` 与 `check`，并跑 `design-index.ts compile --project-root .`。随后跑 `design-set.ts check-inputs --artifact prd|prototype`（严格整文件比对加 `--strict-file-hash`）：若返回 `current` 且 `prose_only_change: true`（仅文案润色、硬逻辑 `semantic_sha256` 未变），可跳过下游重写；否则先跑 `node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --mark-stale` 0-token 标黄失配槽位，只定向重刷标黄人话并跑 `node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --refresh <slot_id...>` 清零；规则语义变化必须同步 `output/verification/`（标记或更新 `stale`）及受影响 PRD/Prototype 模块（改流程/状态同步 PRD Mermaid 图，遇只读区先回写 Design 再 `prd-scaffold.ts --write`）。
- **R06 复验、依据收口与输出**：WHEN 同步完成 → THEN 按 `fix-core-checks` 执行针对性复验，跨对象统一跑 `node $BUNDLE/scripts/ts/stage-verify.ts --stage fix --targets <受影响对象> --project-root . [--module <模块名>] [--prd-file <路径>] [--iteration <迭代>] [--scope-kind baseline|delta]`（自动按 `design → prd → prototype` 串跑，同轮不重跑底层聚合器；涉及关键弹层/动效/交互流修复时，可按需对含 `prototype` 目标的命令追加 `--motion` 定向复核（与 `--skip-tone` 互斥、显著增加耗时，组合 `--all-viewports` 按需调大 `--tone-verify-timeout-ms`），严禁使用 `node $BUNDLE/scripts/tone.mjs audit --align` 或 `--fix --write`）；全部通过后运行 `design-set.ts record-inputs` 置 `current`/`passed`（除 `--artifact` 外还须补齐必填参数 `--project-root --target-id --target-name --output-path --output-locator --inputs` 及可选 `--module/--iteration/--scope-kind`，详见 `design-set.ts record-inputs --help`），按 `fix-core-ledger` 输出逐号核销表、宣称与实际对照及对应域「定点复核」建议后停止。涉及 `external_systems` 确认、`status: "planned"` 转正或 `pending` 清零时，重导 `export-checklist` 并在进下游前跑 `stage-verify.ts --stage design --project-root . --strict-pending` 复核（确认 `risk_guard` 2 分钟高危假设速览无阻塞）。

## FLOW

1. 解析指令并按 `fix-core-signals` 六项分诊，命中或无法判断时回到 `spm-design`（R01）。
2. 定位唯一事实归属与 `规则 ID`，按需用 `design-index.ts slice` 读取局部切片（R02）。
3. 运行 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage fix --pass core`（仅当语义变化或不确定时加 `--card propagation` 读取 `fix-propagation-rules.md` 并完成**影响面枚举**，按需加 `--card semantic-diff`）（R03、R04）。
4. 改写 Design、刷新指纹与索引，用 `design-set.ts check-inputs` 判双指纹跳过或同步实际受影响下游与验证包（R05）。
5. 运行 `stage-verify.ts --stage fix --targets ...`，通过后 `record-inputs` 收口（必填参数见 R06 与 `design-set.ts record-inputs --help`）并输出核销表与宣称对照（R06）。

## TOOLS

- 参考与契约：`references/fix-core.md`、`contracts/fix-propagation-rules.md`、`references/design-business-closure.md`、`references/verification-and-oracle.md`、`references/prd-writing-rules.md`、`contracts/context-loading.manifest.json`。
- 脚本：`scripts/ts/context-pack.ts`、`scripts/ts/design-set.ts`、`scripts/ts/design-index.ts`、`scripts/ts/stage-verify.ts`、`scripts/ts/prd-scaffold.ts`、`scripts/ts/prototype-scaffold.ts`、`scripts/ts/scaffold-check.ts`。
