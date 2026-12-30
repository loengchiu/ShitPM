# PRD 分模块与分迭代拆写规则

> 本卡仅在项目采用**分模块基线**或**迭代增量（delta）**写作时，通过 `--card modular` 按需装载；单文件绿地项目默认走 `output/prd/prd.md`，无需装载本卡。

<!-- context:prd-modular-iteration:start -->
## 1. 三种落盘形态与路径约定

| 形态 | 适用场景 | 推荐落盘路径 | `scope_kind` | `target_id` 约定 |
|---|---|---|---|---|
| 绿地合稿（默认） | 单模块或小项目首版整稿 | `output/prd/prd.md` | `baseline` | `prd:<module>` 或 `prd:main` |
| 分模块基线 | 多模块独立演进的全量基线 | `output/prd/modules/<module>-prd.md`（亦兼容 `output/prd/<中文名>-prd.md`） | `baseline` | `prd:<module>` |
| 迭代增量 | 在既有基线上新增/变更部分页面 | `output/prd/iterations/<iteration>/<module>-prd.md`（整迭代合稿用 `iterations/<iteration>/prd.md`） | `delta` | `prd:<iteration>:<module>` |

- `<module>` 必须使用 `output/design/设计集清单.json` 中的 `module` 键（如 `contract`），避免中文名与清单键错配。
- 扫描受管 PRD 文件仅认白名单层级：`output/prd/*.md`、`output/prd/modules/*.md`、`output/prd/iterations/*/*.md`；自动排除 `common.md`、`README.md` 及 `_legacy`、`_archive`、`diagrams`、`assets`、隐藏目录。

## 2. 统一目标解析与 `scope_kind` 判定

全链路脚本（`prd-scaffold.ts`、`scaffold-check.ts`、`prd-consistency-check.ts`、`prd-review-check.ts`、`stage-verify.ts`）统一按以下优先级定位目标：

1. 显式 `--prd-file <路径>`（严禁越出项目根目录）；
2. `--iteration <迭代号>`（优先查 `.workflow/provenance/prd.json`，未登记时按约定路径推导）；
3. 仅传 `--module <模块键>`（优先查 `provenance` 唯一 `baseline`；多条 `baseline` 或仅有 `delta` 时报错消歧，绝不静默回退 `prd.md`；未登记时先探 `output/prd/modules/<module>-prd.md`，不存在再回退 `output/prd/prd.md`）；
4. 无参数：回退默认 `output/prd/prd.md`。

`scope_kind` 遵循 **fail-closed 四级判定**：显式 `--scope-kind` > `provenance` 记录 > 路径在 `output/prd/iterations/` 下自动判 `delta` > 默认 `baseline`。

## 3. `baseline` 与 `delta` 写作及检查边界

- **分模块 `baseline`**：
  - 脚手架与槽位自动隔离在 `.workflow/runtime/scaffold/prd-targets/<slug>/`（默认 `output/prd/prd.md` 保持原路径不变）；执行 `prd-scaffold.ts --prd-file <路径> --module <模块键> --write` 时必传 `--module`。
  - 校验与单模块合稿同等严格：整模块页面、字段、状态、权限须全部承接。
- **迭代增量 `delta`**：
  - 只写本次迭代涉及的页面节与变更口径，无需重复抄写未改动的存量页面。
  - `prd-consistency-check.ts` 在 `delta` 模式下：豁免未提及页面的漏页、页面落点、未涉页面权限及未涉状态表的 `states_absent`（标记 `skipped_delta`）；**但仍严格拦截**幻觉页面/字段、已写页面内缺失字段、权限极性反转，以及未命中任何 Design 页面标题的空范围（`delta_empty_scope`）。
  - `prd-review-check.ts` 对未使用隔离脚手架的 `delta` 稿显式跳过 `prd_scaffold`（`status: skipped`），不误报阻断。

## 4. 登记与合入约定

- 交付收口时运行：`node $BUNDLE/scripts/ts/design-set.ts record-inputs --artifact prd --project-root . --target-id <target_id> --target-name <名称> --output-path <相对路径> --output-locator <定位> --inputs <Design文件ID...> --module <模块键> [--iteration <迭代号>] --scope-kind <baseline|delta>`。
- 迭代验收后是否将 `delta` 合入对应 `baseline` 由用户决定；合入后须同步更新目标 `baseline` 并重新执行 `stage-verify.ts --stage prd` 与 `record-inputs`。
<!-- context:prd-modular-iteration:end -->
