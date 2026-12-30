# 同步修复传播规则

> 默认只读 [Fix 核心规则](../references/fix-core.md)。本文件仅在 `--card propagation` 时读取，承载传播细则；模型分诊与核销表不在此重复；语义指纹分诊与 `规则 ID` 精准定位见 `fix-core.md` 的 `fix-semantic-diff` 节（`--card semantic-diff`）。

## 目录

- [一、常见错误](#一常见错误)
- [二、传播方向](#二传播方向)
- [三、传播约束](#三传播约束)
- [四、Design 变化后的处理流程](#四design-变化后的处理流程)
- [五、修复完成后的 review 建议](#五修复完成后的-review-建议)

<!-- context:fix-propagation-detail:start -->
## 一、常见错误

| 级别 | 场景 | 识别信号 | 首选修复 |
|---|---|---|---|
| 失败处理 | 无法判断归属层 | 指令可能指向需求、设计或表现 | 从问题位置定位正式 Design 事实，无法定位时停下说明 |
| 失败处理 | 传播遗漏 | 改了 Design，未同步实际存在的下游 | 按设计集清单和依据计算受影响 PRD、Prototype 与验证包 |
| 失败处理 | 逆向定源 | PRD 或 Prototype 反向覆盖 Design 语义 | 先恢复下游，再回写 Design；不得以下游为事实源 |
| 失败处理 | 改错内容 | 表现问题被当成语义变化 | 表现只改 Prototype；语义问题才回 Design |
| 失败处理 | 上游事实缺失 | 下游没有可承接的正式定义 | 先在 Design 补齐；来源不明时列为待确认 |
| 失败处理 | 多版本并存 | 旧版本未清理，无法判断当前真相 | 同一作用域只保留一份当前稿 |
| 反模式 | 跳过影响分析 | 直接从报错位置改下游 | 先定位事实归属和影响范围 |
| 反模式 | 整篇重写或自动创建下游 | 超出本次指令，或生成不存在产物 | 只改必要内容；只同步实际存在且受影响的模块 |

## 二、传播方向

| 发起位置 | 事实源 | 传播方向 | 下游处理 |
|---|---|---|---|
| Align | Design | Align 只作输入，目标事实回写 Design | 同步实际受影响下游 |
| Design 语义变化 | Design | 修改唯一归属，再同步下游 | 同步实际存在的 PRD、Prototype 和验证包 |
| Design 纯组织变化 | Design | 只更新路径、ID 和指纹 | 下游保持当前依据，不重写 |
| PRD 发现 Design 有误 | Design | 先改 Design，再同步 PRD | Prototype 是否受影响按依据判断 |
| Prototype 语义反馈 | Design | 先改 Design，再同步 Prototype | PRD 是否受影响按依据判断 |
| Prototype 表现反馈 | Prototype | 只改 Prototype | 不回写 Design |
| 下游自身错误 | 对应下游 | 只修错误下游 | 不修改 Design 或另一份下游 |
| 外部未知修改 | Design | 当前任务触达时标记受影响下游 | 不自动传播、不自动改写 |

## 三、传播约束

1. 只改必要内容，覆盖同一作用域的当前真相，不制造同作用域多版本并存（分模块基线与迭代增量分路径管理，见 `references/prd-modular-iteration.md`）。
2. 不允许逆向定源；下游只能承接 Design，不能改写 Design 语义。
3. 无法判断归属层时先停下澄清，不直接改下游；无法判断影响范围时按高影响处理。
4. 只同步实际存在的下游，不自动创建 PRD 或 Prototype。
5. Design 由主会话单写者直接编辑；改完刷新指纹并验证，不得留下半套事实。
6. 规则语义变化必须同步受影响验证包；`stale` 条目在重新验证前不得作为有效证据。
7. 不伪造独立来源，不以模型推断冒充合同、历史数据、独立计算、系统行为或人工确认。
8. 改页面名、区块名、按钮文案、字段名或状态名时，只做同名收敛，不把条件、实现形态或判定规则并入名称；PRD 内直写中文页面名、不引入 `P-XXX-01` 代称（见 `references/prd-writing-rules.md` §9）。
9. 遇未拍板业务口径或高影响未知立刻硬停交人拍板（只问具体业务选项），严禁 AI 代拍；仅为 P0/P1 或用户点名 P2 触发修复，不因非阻塞 P2 自动三层联动。
10. 体验蓝图只传 Prototype：`output/design/体验指南/` 的 `DESIGN.md` 与 `页面布局方案.md` 登记为 `type: "guide"` / `GUI-*`，只决定原型怎么呈现风格与版面。`record-inputs` 对 PRD 自动拒收 `GUI-*`、对 Prototype 自动追加 `GUI-*`；体验蓝图变更后只更新 `prototype.json` 并同步包含对应 `GUI-*` 的 Prototype 模块，PRD 保持 `current`。业务事实变化仍按原传播方向处理，体验层不得反向覆盖 Design 业务事实。
11. PRD 规则修复按 `prd-writing-rules.md` §4 就近改在首个触发页并核查所有点名引用页，不回塞公共段；改流程、角色交接或状态流转时同一次更新对应 Mermaid 图；补写文案遵循 §9 控结构平实表达；只读区 `未声明（待核对）` 须先回写 Design 再运行 `prd-scaffold.ts --write`，禁手改只读区。
12. 模型分诊、三类同步范围和逐号核销统一按 [fix-core.md](../references/fix-core.md) 的 `fix-core-signals`、`fix-core-scope`、`fix-core-ledger` 执行；本文件不重复信号与判断句。

## 四、Design 变化后的处理流程

1. **枚举影响面**：把问题改写成业务约束，按角色与可见性、状态与迁移、动作与前置条件、数据范围、规则与来源、异常与恢复、结果与去向做类别差集，再建立“业务约束 × 承载面 × 对象”影响表。只修改确认受影响的位置，修改后逐位置回读并检查冲突。
2. **执行修改**：定位唯一事实归属，由主会话直接修改 Design 正式文件后刷新指纹；立即运行 `node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --mark-stale` 0-token 标黄下游失配人话槽位，再同步所有实际存在且受影响的 PRD、Prototype 模块（含 Mark `notes.md`）和验证包（只定向重刷标黄段后跑 `node $BUNDLE/scripts/ts/prose-sync.ts --project-root . --refresh <slot_id...>` 清零）；运行针对性检查，更新下游依据状态。
3. **Design 未变**：只修错误下游，不改 Design 和另一份下游。
4. **外部未知修改**：用 `design-set.ts check-inputs` 标记受影响下游，不自动传播。
5. **纯组织变化**：只更新设计集清单的 ID、路径、指纹和依据，下游保持当前状态。
6. **检查失败**：保留受影响或不完整状态，修复后重跑；不得伪装通过。

## 五、修复完成后的 review 建议

覆盖完成后输出：

~~~text
建议进入 [域] 定点复核（Targeted Review），核验对象：[原 P0/P1 与改动影响面]
已同步下游：[PRD/Prototype 模块列表]（如适用）
已同步验证包：[业务闭环名]（如适用）
~~~

不自动执行 Review。常规 Fix 后默认对应域定点复核（原缺陷确认 + 影响面回归，不重扫全仓新挖 P2），逐问题对照“宣称修改位置 ↔ 正文实际内容”，直至 `0 P0 / 0 P1`。
<!-- context:fix-propagation-detail:end -->
