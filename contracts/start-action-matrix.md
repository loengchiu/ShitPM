# 启动动作判定契约

## 可用动作矩阵

| 产物状态 | 可用动作 |
|---------|---------|
| 全空 | /spm-start、/spm-design（内含 Align 停靠）、/spm-fix |
| 仅 Align 或有部分设计草稿 | /spm-start、/spm-design、/spm-fix |
| Design 集合存在（设计地图 + 设计集清单） | /spm-start、/spm-design、/spm-build（PRD/Prototype 模式；Mark 需原型已存在）、/spm-review（Design 模式）、/spm-fix。存在 `output/design/体验指南/` 时提示已选定生成前风格 `DESIGN.md`，可直接据此生成原型 |
| Design + PRD | /spm-start、/spm-design、/spm-build（Prototype 或既有 PRD 修订）、/spm-review（Design/PRD 模式）、/spm-fix |
| Design + Prototype | /spm-start、/spm-design、/spm-build（PRD、Prototype 或 Mark 模式）、/spm-review（Design/Prototype 模式）、/spm-fix |
| Design + PRD + Prototype | /spm-start、/spm-design、/spm-build（PRD/Prototype/Mark 三模式）、/spm-review（Design/PRD/Prototype 三模式）、/spm-fix |

Design 改写状态（是否有遗留事务文件）和下游受影响模块由 stage-context.ts 输出；检测到 `legacy_transaction_detected` 时 PRD、Prototype、Review 和 fix 暂停读取 Design，先报告，请用户人工确认 Design 完整后清理 `.workflow/runtime/design-change/`。

## 每个动作的运行时模型建议（动作级模型建议）

spm-start 必须为每个可用动作输出实际模型等级和推理深度建议；下面是默认建议，运行时可根据任务复杂度调整，但不能省略动作级建议。

| 动作 | 默认算力等级 | 说明 |
|---|---|---|
| /spm-start | 0-token 确定性脚本优先，快模型辅助 | `stage-context.ts` 负责解析与扫描；仅解释状态输出时可用快模型，不调用强模型 |
| /spm-design | 强模型 | Design 建模、模块公共叙事与整体衔接核对用强模型；材料抽取、结构填充等机械初稿可交快模型 |
| /spm-build | 中强模型为主，快模型与 0-token 脚本协同 | 中强模型负责 PRD 页面叙事与关键页打磨、门面页主构图与关键交互；快模型负责结构填充与机械页初稿，PRD 叙事与门面页关键交互不默认用快模型；解析、编译、切片、槽位、一致性与扫描由 0-token 确定性脚本承担 |
| /spm-review | 中强模型为主，0-token 脚本打底 | 独立 Review 的语义审查与跨层判断用中强模型；结构、一致性、扫描由 0-token 脚本执行；Design 完整建模与整体衔接核对回看时用强模型 |
| /spm-fix | 强模型为主，0-token 脚本打底 | Design 语义回写与影响面传播用强模型；纯格式、措辞、排版调整可用中强模型；解析、指纹、影响面扫描与一致性检查由 0-token 脚本承担 |

四级算力分工：强模型（Design 建模、模块公共叙事与整体衔接核对、门面页主构图）；中强模型（PRD 页面叙事与关键页打磨、独立 Review）；快模型（材料抽取、结构填充与机械页初稿，明确标注 PRD 叙事与门面页关键交互不默认用快模型）；0-token 确定性脚本（其余全部解析、编译、切片、槽位、一致性与扫描）。无法判断任务复杂度时建议强模型。模型在动作开始前选择，执行中不切换。

## Design 存在性判断

使用：

~~~text
node $BUNDLE/scripts/ts/stage-context.ts --project-root .
~~~

- 输出 design_change（遗留事务检测）和 downstream_impact（受影响下游模块）；
- Design 存在性以设计地图与设计集清单为准，不再使用确认标记或哈希。

## 约束

- spm-start 只读取和展示，不修改 status.json、产物或 Design 文件。
- PRD 和 Prototype 是 Design 的并列下游，不互相构成前置。
- 旧 metadata 和旧 Review 记录不作为主流程事实源，也不阻塞导航。
- 旧 7 个已合并 Skill 名称不再作为可用动作输出；宿主旧链接由 `shitpm-host.ts install` 自动清理，`verify` 发现指向 ShitPM 的旧链接时提示清理。
