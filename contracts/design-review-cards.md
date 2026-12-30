# Design Review 4.0 按需专项卡

> 本文件仅在 `context-pack.ts --stage review --pass design --card <journey-blind|ir-rules|redteam>` 时按需装载，不进入 `design-review-authorities` 整文件权威包。通用审查分级与停止规则以 [Review 执行协议](review-protocol.md) 为唯一权威。

<!-- context:design-review-journey-blind:start -->
## 卡片一：用户旅程盲读与断链核对（`--card journey-blind`）

不看历史背景、只读当前 Design 正文，按「盲读 4 问」逐条模拟真实角色走完关键闭环：

1. **进来先看什么**：进入每个阶段/页面时，当前角色能否一眼看到决策所需的前置信息（列表状态、摘要指标、待处理数、前置单据）？缺信息或看不出数据范围判 **P1**。
2. **填交什么**：关键输入项、触发动作与权限限制是否落到具体页面与操作？只写抽象动作名却无页面落点判 **P1**。
3. **缺料怎么办**：前置条件不满足、必填缺失、审批驳回、外部超时或并发冲突时，用户看到什么反馈、能否保留草稿或退回补齐？缺中断退路判 **P1**。
4. **去哪退哪**：动作成功后的明确去向与失败/取消后的退路是否闭环？

**结构断链与孤儿页核对**：
- 核对 6 列通用旅程表（`触发时点 | 角色 | 要达成的目的 | 动手前先看什么 | 关键输入与动作 | 达成去向/中断退路`）中每处 `《页面名》` / `《页面名·操作名》` 引用：指向不存在的页面/操作或未声明角色，与脚本红码 `journey_broken_ref` 对齐判 **P1**。
- 核对 `journey_orphan_page`（正式页面未被任何旅程行引用）：确认是遗漏旅程承接（判 **P1**）还是合理的独立配置/维护页（记录排除依据）。
<!-- context:design-review-journey-blind:end -->

<!-- context:design-review-ir-rules:start -->
## 卡片二：硬口径单一底账、验证对齐与状态路径反例（`--card ir-rules`）

1. **禁止第二套口径**：核对正文段落、页面字段表与操作表是否绕开 §三 4 列 `rules` 表（`规则 ID | 归属层 | 一句话硬口径 | 涉及对象/字段`）另写一套冲突的计算、阈值、时间或权限口径；出现第二套全文定义或同 ID 冲突口径判 **P1**。
2. **规则与验证包对齐**：核对 `stage-verify.ts --stage design --verbose` 报出的 `verification_rule_id_missing_in_design` / `design_rule_missing_verification`：高影响规则无验证条目且无显式 `evidence_gap` 判 **P1**；验证包引用已删除规则 ID 判 **P1**。
3. **10 分钟地图一致性**：核对 `设计地图.md` 置顶的端到端主线、关键硬口径与取舍、待拍板未决项是否与模块设计及系统级基线一致；地图自造第二套事实源判 **P1**。
4. **状态机路径反例清零**：
   - `state_deadlock_scc` / `state_unterminated_cycle`（`red`）：单向对象存在非终态死胡同或无出口回退环，必须给出中文反例路径并判 **P1**，清零前不建议放行下游。
   - `state_self_approval_risk`（`risk`）：多角色状态机中提交/发起与审批/复核允许同一单一角色且未声明 `职责分离豁免：<原因>` 时，核对是否遗漏职责分离或补齐豁免理由。
5. **高危假设速览与待拍板闭环**：核对置顶的「2 分钟高危假设速览」（Top 5 高影响 `pending` 决策、待确认外部权威系统与 `planned` 跨波依赖）；发现占位拍板词、缺确认人/保守边界或未登记外部系统，判 **P1**，并提示通过 `design-set.ts export-checklist` 导清单发业主确认，进下游前跑 `stage-verify.ts --stage design --strict-pending`。
<!-- context:design-review-ir-rules:end -->

<!-- context:design-review-redteam:start -->
## 卡片三：按需隔离红队体检（`--card redteam`）

> 仅在 `context-pack.ts --stage review --pass design --card redteam` 时按需装载，不进默认审查包。

1. **瘦主流程 + 上下文指针按需展开**：先只读 `设计地图.md`、`设计集清单.json` 与 `design-review-check` 摘要，仅在怀疑具体缺口时顺指针精读对应模块片段，防止被长正文带偏。
2. **事前验尸 3 问**：假设本模块上线 3 个月后发生严重业务事故——① 哪条隐性前提最可能被真实业务突破？② 哪类并发、重复提交或外部迟到回调会把状态/金额写花？③ 哪处权限边界或逃生口会被误用或越权绕过？
3. **零提示回放验真**：不看作者解释，仅凭正文让研发模拟写出 1 条核心查询/权限/赋值逻辑；只要出现 2 种以上合理写法即判 **P1**。
4. **反过度防御刀**：剔除脱离真实业务概率、无实际损失或需引入重型基础设施的假想防线，聚焦清零真实 **0 P0 / 0 P1**。
<!-- context:design-review-redteam:end -->
