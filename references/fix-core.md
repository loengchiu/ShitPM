# Fix 核心规则

> 默认只读本文件；完整传播细则仅在使用 `--card propagation` 时读取 [fix-propagation-rules.md](../contracts/fix-propagation-rules.md)。

<!-- context:fix-core-signals:start -->
## 一、六项模型信号与回建模

先逐项判断六个模型信号：

1. 记录归属（谁在哪个动作产生哪条记录）；
2. 唯一键（一条记录凭什么唯一）；
3. 对象划分（一个对象还是多个）；
4. 实体与视图（是否只是已有记录的聚合）；
5. 列表一行含义（一行代表什么）；
6. 角色可见范围（谁能看到哪些行和字段）。

六项模型信号中任一项变化或无法判断时，禁止局部补丁，必须回到 `spm-design` 重建受影响对象与流程。只重写受影响闭环，不受“不整篇重写”限制；六项均不变时才做局部修复。用户明确给出的清单、数值和实际数据例子是权威来源，修改后逐项对照，不按推断补回。
<!-- context:fix-core-signals:end -->

<!-- context:fix-core-scope:start -->
## 二、三类同步范围

每次 Fix 按以下三类范围判断，不把下游副本当事实源：

1. **触发与事实源**：仅为 `P0/P1` 或用户点名 `P2` 修复；只改 Design 唯一归属位置，Align 仅作参考。
2. **实际下游**：单域修下游不扰动上游或无关域；改 Design 凭语义指纹只同步实际存在且受影响的下游，不创建不存在产物。
3. **验证与依据**：规则语义变化同步受影响验证包并刷新依据；纯排版/措辞只更新路径与指纹，修完默认建议对应域「定点复核」。
<!-- context:fix-core-scope:end -->

<!-- context:fix-core-checks:start -->
## 三、针对性检查映射

- 只改 PRD 文字 → `prd-style-lint.ts`（不自动追加版本记录，按 `references/prd-versioning.md` 面向读者口径）
- 改 PRD 表格或枚举 → `prd-consistency-check.ts`
- 改 Design 结构 → `design-set.ts check`
- 改跨模块契约 → `design-index.ts compile`
- 改页面属性或删除页面 → `prototype-scaffold.ts --write` 重编后跑 `scaffold-check.ts --project-root .`
- 改 Prototype 源码或交互 → `prototype-consistency-check.ts` + 浏览器巡检
- 改 Prototype 视觉、组件结构或主题 → 在业务项目根目录运行官方 `node $BUNDLE/scripts/tone.mjs audit` / `verify` / `theme`（`$BUNDLE` 指 ShitPM 安装目录）：`audit` 为纯静态只读，不传指向仓内缓存的可写 `TONE_UI_CACHE_DIR`，只传项目自有文件并排除 `vendor/tone/`；`verify` 传 `.md` 与 `notes.md -> 204` 的本地预览 URL（不传目录），将 `TONE_UI_ORIGIN` 设为本地预览地址（由 `tone-steps-core.ts` 自动设置，手跑同理）；`api` / `recipe` 查件须拷贝 `$BUNDLE/scripts/tone-cache` 到临时目录并同设 `TONE_UI_CACHE_DIR=<tmp>` 与 `TONE_UI_ORIGIN=http://127.0.0.1:1`，绝不写入仓内缓存
- 改 Prototype 路由、结果页、控制台或 Mark → `$BUNDLE/scripts/ts/spm-prototype-audit.ts` + `$BUNDLE/scripts/ts/prototype-inspect.ts`
- 改 Mark → `prototype-mark-check.ts`
- 改 PRD 模块或页面 → `prd-scaffold.ts --write` 后跑 `scaffold-check.ts --project-root . --target prd`
- 改 PRD 规则归属 → 按 `prd-writing-rules.md` §4 就近改在首个触发页，回读所有点名引用页，不回塞公共段
- 改流程、角色交接或状态流转 → 同一次更新正文、状态迁移表与对应 Mermaid 图（按 `prd-writing-rules.md` §4）
- 只读区出现 `未声明（待核对）` → 先回写 Design，再运行 `prd-scaffold.ts --write`，禁手改只读区
- 术语漂移（同物异名、翻译腔、非本行业用语）→ 先由主会话直接回写 Design 术语表并运行 `design-set.ts sync --write` 刷新指纹（补规范词或禁用别名），再收敛 PRD/Prototype 并复跑对应检查

检查失败时保留失败状态并修到通过；不能用“已手工核对”代替可执行检查。
<!-- context:fix-core-checks:end -->

<!-- context:fix-core-ledger:start -->
## 四、逐号核销与停止条件

每个缺陷必须逐号核销，不得用“已修改”概括：

| 缺陷号 | 级别 | 处置方式 | 修改位置 | 闭合说明 |
|---|---|---|---|---|
| D-1 | P0/P1/P2 | 事实源修改、下游同步或判定不成立 | 文件与对象或页面 | 正文证据与检查结果 |

停止条件：

- 同一问题反复修复仍失败时立即停下，保留现场证据并升级交用户定位根因或拍板，严禁跳过或带病继续；
- 遇未拍板业务口径或前置分歧立刻硬停，交用户拍板，严禁 AI 代拍；
- 无法判断事实归属、模型信号或影响范围时，按高影响处理并回到 Design；
- 输入不可读、唯一事实源缺失或必要检查不可运行时，保留现状并说明具体阻断。
<!-- context:fix-core-ledger:end -->

<!-- context:fix-semantic-diff:start -->
## 五、语义指纹分诊与精准定位（`--card semantic-diff`）

1. **文案微调 vs 下游传播**：先跑 `design-set.ts check-inputs --artifact <prd|prototype>`。仅改润色、排版或示例且 `semantic_sha256` 未变时，脚本返回 `current` 并标记 `prose_only_change: true`，可跳过下游重写；若用户要求严格整文件比对则加 `--strict-file-hash`。零实体文件（`map` / `guide`）或含未覆盖口径行的系统/契约文件自动回退整文件 `file_sha256`，不静默跳过。
2. **按 `规则 ID` 精准定位**：改硬口径时先用 `design-index.ts slice --project-root . --module <模块名>` 定位唯一 `规则 ID` 归属与关联页面/操作，再同步受影响验证包，禁止在正文另起第二套口径。
3. **同步旅程引用与路径反例**：改页面名、操作名或角色时同步更新 6 列旅程表的 `《页面名》` / `《页面名·操作名》` 引用；遇 `state_deadlock_scc`、`state_unterminated_cycle` 或 `state_self_approval_risk` 反例时按反例路径直接补齐退出分支或显式 `职责分离豁免：<原因>`。
4. **同步 10 分钟地图**：主线、关键硬口径或未决项变化后同步刷新 `设计地图.md` 对应摘要行，保持导航与事实源一致。
<!-- context:fix-semantic-diff:end -->
