---
name: spm-review
description: "独立只读审查：对 Design、PRD 或原型出具第二意见审查报告。触发：评审 Design、审 PRD、验收原型。"
---

## CONTRACT

- 定位：`spm-review` 是独立第二意见，非生成门禁，不承担补全；从系统提示读取 `$BUNDLE`，项目文件走当前根目录 `.workflow/` 与 `output/`。
- 输入边界：只读被审对象、登记依据与修改状态；Design 默认只审 Design 正文，双下游对照仅用户明确要求时进行；常规流程先清零目标域 `stage-verify` 红灯再进入语义 Review（仅用户明确要求只读体检或源头暂无法修复时允许带红灯进入并直接记为缺陷），文件缺失/不可读/无法解析仍硬阻塞。
- 报告边界：每次只写一份 `.workflow/reviews/{design|prd|prototype}-review-N.md`，不产独立子报告或 JSON 回执，不修改任何正式产物或决策记录；问题分级、覆盖摘要与上游同步字段以 `$BUNDLE/contracts/review-protocol.md` 为唯一权威。

## GOAL

1. Design：按业务闭环单元审查结构完整性、旅程闭环、硬口径一致性、状态路径反例与验证覆盖，给出可追溯缺陷与建议。
2. PRD：从后端、前端、测试三视角验证不查原型即可实现与验收，核对单一归属与 Design 一致性。
3. Prototype：验证文件结构、浏览器行为、DOM 锚点、Design 逐页对账、核心状态路径、角色切换联动与三场景版面。

## SAFETY

- 绝对只读：不修改被审文件、设计集清单、决策记录或 metadata；审查后停止，不自动修复、不推进阶段、不调用 `spm-fix`。
- 独立隔离：当前问题集冻结前不读取历史 Review 问题结论；冻结后再核对复发与修复声明。
- 证据分层：脚本通过或页面可访问不代表业务语义或审美通过；无证据只写“未发现缺陷”或“未评估”，不写“通过”；Design 待确认事实被下游当确定行为时只标 `needs_upstream_sync`，不代拍板。
- 完整模式有状态流转的对象须核对 8+7 状态表；Review 结论不能宣布自动放行下游或替代业务决策。

## POLICY

### WHEN→THEN
- **R01 范围与隔离**：WHEN 启动任一审查 → THEN 确定局部/完整范围与输入闭包，记录来源路径；Design 默认审目标闭包（大模块可先用 `design-index.ts slice --project-root . --module <模块名>` 只读定位结构，再回读正文），不要求下游产物存在。
- **R02 Design 审查**：WHEN 审查 Design → THEN 先跑 `node $BUNDLE/scripts/ts/stage-verify.ts --stage design --project-root .`（看 `risk` 如 `state_self_approval_risk`/`journey_orphan_page` 加 `--verbose`，同轮不重跑底层 `design-review-check.ts`），将 `red` 记入缺陷表；再跑 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass design` 装薄核心包，按需一次加一张卡：`--card journey-blind`（旅程盲读 4 问与断链）、`--card ir-rules`（硬口径单一底账/验证对齐/地图/状态路径反例）、`--card design-items`、`--card design-cross-cutting`、`--card redteam`（隔离红队复核）；完整规则包用 `--pass design-authorities`。按 `contracts/design-review-checklist.md`、`contracts/design-review-cards.md` 与 `contracts/review-checklist.md` 划分业务闭环单元、做维度差集、核对 8+7 状态机与验证覆盖、对照 `output/align/align.md` 与 `output/verification/`（体验指南仅含原型目标时触发）；同步核查 `risk_guard`（2 分钟高危假设速览）、`external_systems` / `status: "planned"` 占位隔离与护栏字段，有 `pending` 项时提示 `design-set.ts export-checklist --project-root .`，放行下游前跑 `stage-verify.ts --stage design --project-root . --strict-pending` 确认清零。
- **R03 PRD 审查**：WHEN 审查 PRD → THEN 读 `.workflow/provenance/prd.json`、目标 PRD（默认 `output/prd/prd.md`，或由 provenance/参数指定的分模块/迭代文件）与修改状态；先跑 `stage-verify.ts --stage prd --project-root . --module <被审模块> [--prd-file <路径>] [--iteration <迭代>] [--scope-kind baseline|delta]`（同轮不重跑 `prd-review-check.ts`）；再跑 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prd` 装薄核心包（深查加 `--card prd-readers|prd-content|prose-sync`，完整规则用 `--pass prd-authorities`）。先不查 Design/原型做后端、前端、测试三视角试读与单一归属抽查，再对照 Design 核对事实一致性与 `contracts/prd-review-checklist.md` 全部 P1/P2 判据（规则归属与写法判据权威见 `references/prd-writing-rules.md`）；仅脚本通过不得宣布通过。
- **R04 Prototype 审查**：WHEN 审查 Prototype → THEN 读 `.workflow/provenance/prototype.json` 与 `output/prototype/` 工程结构（含 `src/`、`vendor/tone/`、`原型工具.bat`；旧 `routes.jsx` 停业务判断提示迁移）；先跑 `stage-verify.ts --stage prototype --project-root . [--module <模块名>] [--review-pack-dir <外部目录> --format json]`（底层 7 合 1 含 `mark-check` 锚点与 `stale` 核对，同轮不重跑；仅需视觉隔离盲审时一次带上 `--review-pack-dir`，须在项目根与 `tone-cache` 之外；失败项按需单跑 `prototype-consistency-check.ts` / `prototype-inspect.ts` / `prototype-mark-check.ts`）。**视觉隔离盲审分支**：用返回的 `stages.prototype.review_pack_dir` 调 `node $BUNDLE/scripts/tone.mjs handoff --to reviewer --mode unscored --review-pack <dir> --json`，仅采信客观缺陷线索，严禁采信/写入 `score`、`pass/patch/redo`、`maxRounds: 2`、`maxBlockers: 5` 及 `.tone/verdict-reviewer.json`，全部按唯一 `.workflow/reviews/prototype-review-N.md` 与 `0 P0 / 0 P1` 协议落盘。**UX 交互走查分支（无需 `--review-pack-dir`）**：`stage-verify.ts` 退出即关临时服务，须先另起本地预览保活（如 `原型工具.bat`「1. 本地预览」），再直调 `node $BUNDLE/scripts/tone.mjs handoff --to ux --url <localUrl> --viewport 1440x900 --json`。`--role` 隔离锁属于 `guide critic --role reviewer` 与 `guide ux-walkthrough --role ux`（漏传报 exit 2），仅作对应子代理提示词输入，非主会话必跑。有截图/存活预览且宿主支持隔离子代理 → 必派独立只读子代理；不支持时明示「非隔离复核」并列未覆盖项；无截图/无浏览器明示「视觉未评估 / UX 走查未执行」。再跑 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prototype [--card prose-sync]`，并按 `contracts/prototype-review-checklist.md` 核对逐页存在/缺失/幻觉、PR-01～PR-20、核心状态路径、角色切换联动、四类 DOM 锚点、三场景版面与看图契约。
- **R05 退出条件与报告**：WHEN 逐项判断完成 → THEN 遵守 `contracts/review-protocol.md` 三维度模型（不记轮次，以 `0 P0 / 0 P1` 为唯一退出条件；Fix 后默认同域定点复核，不重扫全仓新挖 P2；P2 单列不阻塞放行；遇未拍板业务口径硬停交人禁代拍）；冻结问题集后核对历史复发，写入唯一 `.workflow/reviews/{design|prd|prototype}-review-N.md`（含缺陷表、覆盖摘要、上游同步短引用与不可宣布结论）并停止。

## FLOW

1. 确定审查对象、范围与输入闭包，隔离历史 Review 结论（R01）。
2. Design 审查：先跑 `stage-verify.ts --stage design`，再运行 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass design`（按需加 `--card journey-blind|ir-rules|design-items|design-cross-cutting|redteam`），逐单元判断并核对验证包（R02）。
3. PRD 审查：先跑 `stage-verify.ts --stage prd`，再运行 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prd`，完成三视角试读、单一归属抽查与 Design 对账（R03）。
4. Prototype 审查：先跑 `stage-verify.ts --stage prototype`，再运行 `context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prototype`，完成结构核对、逐页对账、核心状态路径与角色切换联动审查（R04）。
5. 冻结问题集后核对历史复发，写入唯一审查报告并停止（R05）。

## TOOLS

- 独立清单与卡：`contracts/design-review-checklist.md`、`contracts/design-review-cards.md`、`contracts/prd-review-checklist.md`、`contracts/prototype-review-checklist.md`；公共契约：`contracts/review-protocol.md`、`contracts/review-checklist.md`；历史兼容（仅存在 `.workflow/metadata/design/` 时）：`contracts/metadata-anchor-rules.md`。
- 默认统一入口：`context-pack.ts`、`stage-verify.ts`、`design-index.ts slice`；底层聚合器与下钻单检：`design-review-check.ts`、`prd-review-check.ts`、`prototype-verify-all.ts`、`prototype-consistency-check.ts`、`prototype-inspect.ts`。
