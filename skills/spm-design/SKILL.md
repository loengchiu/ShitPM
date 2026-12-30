---
name: spm-design
description: "需求对齐与 Design 建模：完成需求对齐，编写或更新多文件 Design 产品事实源。触发：从零理清需求、起草或调整业务设计。"
---

## CONTRACT

- 从系统提示的 ShitPM bundle root 段读取 `$BUNDLE`；bundle 资源走 `$BUNDLE/`，项目产物位于当前根目录 `.workflow/` 与 `output/`。
- `spm-design` 承担 Align 停靠与唯一 Design 基线写入；PRD、Prototype、Review、Fix 只读 Design，不得补写或改写产品语义。
- Design 固定五项目录（`output/design/`）：`设计地图.md`（10 分钟把关导航，不作第二事实源）、`设计集清单.json`（ID、路径、依赖、双指纹、决策状态）、`系统级基线/`（删某模块仍成立）、`跨模块契约/`（仅交接成立）、`模块设计/`（单模块内部），含原型目标时增 `体验指南/`（`DESIGN.md` + `页面布局方案.md`，`type: "guide"`，只管呈现与版面）。
- 正文只写业务目标、旅程闭环、对象/状态/规则、权限、页面/字段/操作、异常与验收；不写数据库、接口实现、缓存、队列或英文 DSL。

## GOAL

1. Align：形成完整需求事实基线，保留材料/原话已明确的业务事实，分离高/低影响未知，不替用户拍板。
2. Design：按用户选择的 `simple` 或 `full` 模式完成建模与写作，每项事实有唯一归属、完整定义与可追溯依据。
3. 验证与交付：高影响规则具备验证条目或显式 `evidence_gap`，索引编译与只读自检零 `red` 后交付下游。

## SAFETY

- 禁静默新增用户未提供的高影响流程、状态、权限、数据范围或系统边界；高影响未知局部阻塞受影响事实，不阻塞整项目。
- Align 事实、推导、推测、冲突与未知分开记录；模型推测禁写为已确认事实；无原始材料时 `source_count=0` 合法，禁伪造来源。
- 用户未选择 `simple`/`full` 前不正式写入 Design；AI 可建议不得代选；完整模式不跳过 A/B/C，简单模式不生成无关完整 ABC。
- 不因篇幅或上下文压力删除事实；不自动启动 PRD、Prototype 或 Review；遗留 `.workflow/runtime/design-change/` 只报告请用户人工确认后清理。

## POLICY

### WHEN→THEN
- **R01 Align 停靠与回读**：WHEN 首次生成 Design 或需求/回答/材料实质变化 → THEN 按 `references/align-writing.md` 与 `templates/align.md` 读 `.workflow/status.json`、需求原话、材料资产与历史闭包，整理已确认事实、执行有界盘问并把回答与纠正写回 `output/align/align.md`，回读无缺口后停在需求边界；需高影响回答时暂停，用户说跳过则记保守边界后继续。
- **R02 模式选择与三层装载**：WHEN 进入建模与写作 → THEN 由用户选 `simple` 或 `full`，按 `contracts/context-loading.manifest.json` 运行 `context-pack.ts`：
  - **Pass 装载**：分析 `--stage design --mode <simple|full> --pass analysis`；挑战（full）`--stage design --mode full --pass challenge [--card ...]`；写作 `--stage design --mode <simple|full> --pass writing [--card ...]`；启动推荐用 `stage-bootstrap.ts` 一键合并。
  - **按需短卡**：旅程推演 `--card journey-derivation`、硬口径底账 `--card ir-rules`、10 分钟地图 `--card design-10min-map`、状态机路径防死胡同 `--card state-paths`；多波次/外部系统项目 `--card large-project-waves`（探路宪法地图落入正式 Design 后立即归档只读，禁双真相源）；核心模块领域深度 `--card domain-depth`、算钱/跨期验真 `--card calc-verify`（隔离红队 `--card redteam` 仅属 `spm-review` 的 `--stage review --pass design --card redteam`，勿传给 `--stage design`）；其余专项卡（`flow|state|page-module|fields|permissions|cross-system|data|exception-cost|writing-errors`）或 `--applicability-json` 按需装载；命中复杂规则追加 `--pack design-verification`。
  - **体验与配色**：含原型目标**必装** `--pack design-experience`（已内置 Tone `start.md` 11 条原则，全量受模板内 ShitPM 零构建浅色 PC 覆写约束：禁 `scaffold`/`audit --align`/`--receipt`/`--fix --write`/默认 `--motion`，查件走本机 `$BUNDLE/scripts/tone-cache/`，Align 走 `align-writing.md`，`plan` 不覆盖页面布局路由）；Design 尚无原型 HTML 时先跑 `node $BUNDLE/scripts/tone.mjs theme --json` 选定配色基线，待首版原型或现成 HTML/截图产出后再跑 `node $BUNDLE/scripts/tone.mjs compare <html|png|verify-dir...> --themes <t1,t2> --mode light --out .tone/compare/compare.html --json` 横评拍板（产物约 12 MiB，严禁入 Git 或写入 `output/prototype/`，确认业务项目 `.gitignore` 已忽略 `.tone/`）。
  - **只读切片**：局部改旧模块优先用 `design-index.ts slice --project-root . --module <模块名>` 只读切片，不全量读无关模块。
- **R03 建模主图与写前确认**：WHEN 规则包就绪 → THEN 按 `references/design-analysis-protocol.md` 执行 `simple`（一段式「目标→手段→支撑」）或 `full`（A/B/C 内嵌「目标→手段→支撑→落点」）；完整模式或核心模块写前先输出 3～5 条《盲区与方案提案》与「1 页用户旅程骨架确认」，勾选确认后再展开正文。
- **R04 规则底账、旅程表与验证包**：WHEN 定义复杂规则或业务闭环 → THEN 按 `templates/design-module.md` 在 §二写 6 列旅程表（以 `《页面名》`/`《页面名·操作名》` 引用正式页面与操作），在 §三写 4 列 `rules` 硬口径表并保持单一权威（多角色状态机需豁免职责分离时显式声明 `职责分离豁免：<原因>`），数据口径遵循 `references/data-definition-rules.md`；高影响规则同轮写入 `output/verification/<闭环或模块名>.md` 并运行 `node $BUNDLE/scripts/ts/verification-check.ts --project-root .`，`ai_inference` 不计入完成。高影响未知写入对应文件未决事项并登记 `decisions`（`status=pending`，补齐 `decision_maker`/`confirmer` 与 `conservative_assumption` 护栏）；涉及外部权威边界登记 `external_systems`（`EXT-001`），未落盘波次模块标 `status: "planned"`。
- **R05 写作、术语与单写者刷新**：WHEN 落盘 Design → THEN 写作前直读术语表、落齐同构页继承与常规只读字段约定，遵循 `references/design-writing.md` 与 `templates/design-*.md`；改前用 `design-set.ts sync --project-root .` 看影响面，写完可用 `design-commit.ts --project-root .` 一键合流提交（内存预检 → `sync --write` → `compile` → `check-inputs` → `mark-stale` → `stage-verify --stage design`），或分步运行；留意 `risk_guard` 2 分钟高危假设速览；存在 `pending` 决策/外部边界时用 `design-set.ts export-checklist --project-root .` 导中文确认清单，进入 PRD/原型前运行 `stage-verify.ts --stage design --project-root . --strict-pending` 确认清零后停止。

## FLOW

1. Align：按 R01 读取输入、有界盘问、写回并回读 `output/align/align.md`。
2. 模式与装载：按 R02 取得用户 `simple`/`full` 选择，运行 `context-pack.ts` 按需装载 pass 与短卡。
3. 建模与写前确认：按 R03 执行 `simple` 或 A/B/C，核心模块完成盲区提案与 1 页用户旅程骨架确认。
4. 写作与验证包：按 R04/R05 写齐固定目录、6 列旅程表、4 列规则表、术语表、体验指南（如适用）与 `output/verification/`。
5. 刷新与自检：运行 `design-set.ts refresh|sync --write`、`design-index.ts compile --project-root .` 与 `stage-verify.ts --stage design --project-root .`，零 `red` 后停止。

## TOOLS

- 参考与模板：`references/align-writing.md`、`references/design-analysis-protocol.md`、`references/design-writing.md`、`references/design-v2-cards.md`、`references/design-state-format.md`、`references/data-definition-rules.md`、`references/verification-and-oracle.md`、`templates/align.md`、`templates/design-*.md`、`contracts/context-loading.manifest.json`。
- 脚本：`scripts/ts/context-pack.ts`、`scripts/ts/design-set.ts`、`scripts/ts/design-index.ts`（含 `compile`/`slice`）、`scripts/ts/stage-verify.ts`、`scripts/ts/verification-check.ts`。
