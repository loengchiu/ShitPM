# 启动导航报告

## 项目状态

- 当前阶段：
- status.json：存在 / 不存在
- Design 集合：存在（设计地图 + 设计集清单）/ 不存在
- Design 改写状态：无遗留事务 / 遗留事务（legacy_transaction_detected）
- 下游受影响模块：无 / 列表

## 产物清单

| 阶段 | 人读 | Review |
|------|------|--------|
| Align | ✅ / ❌ / — | — |
| Design | ✅ / ❌ | ✅ / ❌ / — |
| PRD | ✅ / ❌ | ✅ / ❌ / — |
| Prototype | ✅ / ❌ | ✅ / ❌ / — |

## 最近 Review

无

## 可用动作

| 动作 | 可用 | 模型建议 | 原因 |
|------|------|----------|------|
| /spm-start | ✅ / ❌ |  |  |
| /spm-design | ✅ / ❌ |  |  |
| /spm-build | ✅ / ❌ |  |  |
| /spm-review | ✅ / ❌ |  |  |
| /spm-fix | ✅ / ❌ |  |  |

## 建议

不提供唯一下一步；根据可用动作和模型建议选择。Design 存在遗留事务文件时，只报告并请用户人工确认 Design 完整后清理 `.workflow/runtime/design-change/`，不执行恢复或提交。
