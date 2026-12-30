# 人话防打架与文档/批注同源规则（4.2.0）

> 按需卡（`--card prose-sync`）。规范 PRD 与 Prototype Mark 共享上游 Design IR 硬口径时的三层边界、零污染挂钩语法与 0-token 精准标黄刷新流程。

<!-- context:prose-sync-rules:start -->
## 1. 三层地盘分工（终结各说各话）

1. **硬口径层（IR 唯一，只读直出）**：金额公式、规则底账、权限矩阵、状态卡口、字段硬口径仅在 Design/IR 定义；下游 PRD（`doc:rules:*`、`page:*:rules`、`page:*:acceptance`、`page:*:fields`、`page:*:states`）与 Mark（`<!-- bound:begin ... -->`）机械直出，AI 不手写、不覆写。
2. **因地制宜人话层（挂钩上游，精准标黄）**：PRD 的业务流转/操作串讲/边界解释、Mark 的画面级特殊交互提示（约 10%）用零污染 HTML 注释包裹并绑定上游实体引用：
   ```markdown
   <!-- prose:begin id=<slot_id> refs=<ref1>,<ref2> hash=<12hex> -->
   写给一线研发看的自然工程中文人话（正文不露规则 ID、不露指纹）
   <!-- prose:end id=<slot_id> -->
   ```
   > **Mark `notes.md` 格式约束**：`mark.js` 剥离 HTML 注释后严格按 `# 页面 / ## 控件 / ### 类别 / - 条目` 解析，因此 `notes.md` 中的 `<!-- prose:begin ... -->` 块必须位于某 `### <类别>` 之下，且块内每条说明须以 `- ` 开头（禁止裸段落）。
3. **纯背景叙述层（只写一处）**：项目定位、背景动机、选型说明只写于 Design 设计地图与模块定位；PRD 总体说明仅简述本期目标与范围，Mark 不写背景叙述。

## 2. 六类上游实体引用（`ref_id`）

由 `scripts/ts/design/fingerprints-core.ts` 基于 Design IR v2 与 `output/verification/**/*.md` 确定性计算 12 位归一化指纹：
- `rule:<rule_id>`、`field:<页面名>:<区块名>:<字段名>`、`op:<页面名>:<区块名>:<操作名>`
- `sm:<状态机ID>`、`perm:<页面名>:<角色>`、`verif:<calc|state|perm|event|map|lifecycle>:<rule_id>`

## 3. 0-token 标黄与定向刷新闭环

1. **只读检测**：`node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --check`（已接入 `scaffold-check.ts`、`prd-review-check.ts`、`prototype-mark-check.ts`、`prototype-verify-all.ts` 与 `stage-verify.ts`）；未清零的 `stale` 默认报 `red` 阻断验收（草稿期自检可加 `--allow-stale-warn` 降级为 `risk`），无 `prose:begin` 标记的存量老项目零误杀。
2. **上游变更后 0-token 标黄**：`node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --mark-stale`（支持 `--dry-run` 预演）只给指纹失配的块头追加 `status=stale` 并落 `.workflow/runtime/stale-prose.json`，绝不改动人话正文。
3. **定向重刷与清零**：AI 只读标黄槽位及其对应的新上游硬口径，定向重写这几句人话，再执行 `node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --refresh <slot_id...>`（支持 `--dry-run` 预演）更新 `hash` 并清除 `status=stale`。
<!-- context:prose-sync-rules:end -->
