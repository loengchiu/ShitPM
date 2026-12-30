---
name: spm-start
description: "只读项目导航：扫描当前产物、Design 变更与受影响下游，列出全部可用动作。触发：查项目进度、看下一步该做什么。"
---

## 路径与资源

从系统 prompt 读取 $BUNDLE。项目文件使用当前项目根目录；bundle 资源使用 $BUNDLE/contracts/start-action-matrix.md、$BUNDLE/templates/start-report.md 和 $BUNDLE/scripts/ts/stage-context.ts。

## 职责边界

spm-start 只读导航，不做需求判断、写作质量判断、Review 或修复。

- 不修改 status.json、产物、metadata、Review 结果或 Design 文件。
- 展示所有当前可用动作，不按线性阶段给唯一下一步。
- Design 改写状态（是否有遗留事务文件）和下游受影响模块必须单独展示。
- PRD 和 Prototype 作为 Design 的两个并列下游展示。
- 旧 metadata 和旧 Review 记录只用于导航参考，不作为产品事实源。
- 不读取详细模块 Design 正文，不计算全部文件指纹。

## 执行流程

1. 无论 `.workflow/status.json` 存在、缺失或损坏，均先运行：

   ~~~text
   node $BUNDLE/scripts/ts/stage-context.ts --project-root .
   ~~~

   读取 `output/` 产物、最近 Review 人读文件（`.workflow/reviews/<stage>-review-N.md`，如存在）及脚本输出的产物状态、`available_actions`、`design_change` 和 `downstream_impact`（不创建 `status.json`）。
2. 仅当脚本本身工具报错（`exit=2`）时回退人工提示并停止；当脚本返回 `status_source: "corrupted"` 时向用户提示损坏信息（`status_error` / `status_hint`，建议手动修复或删除），并继续展示脚本探测出的规范文件、可用动作与影响面，不中止导航。
3. 状态与产物不一致时列出不一致项，给出回退状态或补建产物两种建议，停止执行。
4. 读取 $BUNDLE/contracts/start-action-matrix.md 匹配可用动作矩阵与依赖条件。
5. 按 $BUNDLE/templates/start-report.md 输出项目状态、产物清单、最近 Review、Design 修改状态、下游受影响模块、可用动作和建议。
6. 输出后停止。

完成判据：当前产物、Design 修改状态、下游受影响模块、可用动作已扫描并输出；未修改任何文件；未给唯一下一步。不能据此宣布任何产物已通过验收。

## Design 状态

Design 存在性以设计地图与设计集清单为准。检测到遗留事务文件（`design_change.kind=legacy_transaction_detected`）时只报告，请用户人工确认 Design 完整后清理 `.workflow/runtime/design-change/`，不执行恢复或提交；下游受影响模块（downstream_impact）逐项列出。

存在 `output/design/体验指南/` 时，在可用 `spm-build` 原型模式动作旁提示已选定生成前风格 `DESIGN.md`，可直接据此生成原型；纯 PRD 项目不提示体验指南。

## 动作矩阵

推荐动作名固定为 `spm-start`、`spm-design`、`spm-build`、`spm-review`、`spm-fix`（4+1 阶段级分工）。完整可用动作矩阵、Design 状态规则和动作级模型建议只读取 $BUNDLE/contracts/start-action-matrix.md。

## 硬规则

- 不修改任何文件。
- 不把 Review 通过当成 Design 状态。
- 不把 PRD 当作 Prototype 的前置，或把 Prototype 当作 PRD 的前置。
