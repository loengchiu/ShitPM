# ShitPM 使用说明

ShitPM 是运行在 AI 编程助手中的产品工作台。ShitPM 以多文件 Design（设计地图 + 设计集清单 + 系统级基线 + 跨模块契约 + 模块设计）为唯一产品事实体系，PRD 与 Prototype 是 Design 的并列下游，Review、Fix、`spm-build` 的 Mark 模式按需调用，不再有确认动作和固定八步门禁。

本文只是入门速查，不是运行时权威；命令参数与行为冲突时，以脚本 `--help` 和 `contracts/`、`references/`、`skills/` 中的权威定义为准。

## 1. 环境准备

- Node.js 24+
- 项目根目录为本仓库根目录（以下命令中的 . 代表项目根）
- 不需要安装任何开发工具或构建链
- 不需要预先创建 .workflow/ 目录或 status.json

## 2. 安装与卸载

ShitPM 通过 junction 把本仓库注册到宿主工具的 bundle 目录，宿主因此能加载 Skill、契约、参考文档、Schema、脚本和模板等共享资源。

当多个 AI 工具共用 `C:\Users\<用户名>\.agents` 时，先安装共享宿主：

```powershell
node scripts/ts/shitpm-host.ts install --host agents
```

该命令会建立 `C:\Users\<用户名>\.agents\shitpm` bundle 映射、共享 Skill 映射和 `AGENTS.md` 中的 bundle 根路径；Codex 等具体工具可以继续通过各自宿主映射使用这套共享资源。

```powershell
# 安装到指定宿主
node scripts/ts/shitpm-host.ts install --host <agents|codex|trae-cn|claude-code|workbuddy>

# 验证安装
node scripts/ts/shitpm-host.ts verify --host <host>

# 卸载
node scripts/ts/shitpm-host.ts remove --host <host>
```

临时宿主或隔离验证时传入 `--host-dir <目录>`，只读写该目录，不触碰真实用户目录：

```powershell
node scripts/ts/shitpm-host.ts install --host agents --host-dir D:\tmp\shitpm-host
node scripts/ts/shitpm-host.ts verify --host agents --host-dir D:\tmp\shitpm-host
node scripts/ts/shitpm-host.ts remove --host agents --host-dir D:\tmp\shitpm-host
```

关于 junction 安装的性质：

- junction 指向当前仓库工作树，仓库内容变化实时反映到宿主侧，无需重新安装
- verify 只检查 junction 是否指向本仓库、Skill 映射和全局规则是否就位，不检查 commit 哈希、不证明版本完整性、也不是发布版本证明
- 修改 Skill、模板、契约或脚本后无需重装；只有更换宿主或卸载时才需要重新执行安装命令

安装覆盖以下 5 个 Skill（4+1）：

| Skill | 职责 |
|------|------|
| `spm-start` | 状态与导航，列出可用动作、Design 修改状态和下游受影响模块 |
| `spm-design` | 吸收 Align 停靠：需求事实形成与多文件 Design 基线生成（含盲区与方案提案、1 页骨架确认） |
| `spm-build` | 构建阶段三模式：PRD（含页面切片、三层槽位与页面写者）、零构建 Tone React Prototype（含双标杆页视觉定调与三类声明式引擎）、只读 Mark 标注 |
| `spm-review` | 独立只读审查：Design、PRD、Prototype 三套独立审查清单与三维度审查退出模型 |
| `spm-fix` | 变更同步传播（连续同步实际受影响下游，无确认停顿） |

## 3. 启动与状态查询

每次开始工作前查询项目状态和当前就绪动作：

```powershell
node scripts/ts/stage-context.ts --project-root .
```

`spm-start` 是只读导航：它输出项目状态、产物清单、最近 Review、Design 修改状态、下游受影响模块和当前 `available_actions[]`。它不把依赖图压成唯一下一步；用户可以看到所有可用动作。

输出关键字段：

| 字段 | 含义 |
|------|------|
| `current_stage` | 历史兼容字段，从 `status.json` 读取，缺失时回退到 `actual_stage` |
| `actual_stage` | 基于 canonical 文件探测得出的实际阶段 |
| `available_actions[]` | 当前所有可用动作；每项包含动作标识、原因、模型建议 |
| `design_change` | Design 改写状态（遗留事务检测），含 `active`、`mode`、`phase`、`kind` |
| `downstream_impact` | 下游受影响模块（PRD / Prototype 依据中的 affected / incomplete 目标） |
| `bundle_resources` | bundle root 及 templates/references/contracts/schemas 路径与存在性 |
| `minimal_read_set` | 当前阶段的参考读取集；Review 和 Fix 只列 manifest、context-pack 和项目产物，不再列规则全文 |
| `status_source` | `loaded` / `missing` / `corrupted`，表示 `status.json` 读取情况 |

说明：

- 无 `status.json` 时仍应能基于 canonical 文件和有效产物输出可用动作；
- `review` 和 `fix` 是上下文装载阶段，不是新的用户工作流阶段；
- 检测到遗留 Design 事务文件（`kind=legacy_transaction_detected`）时，PRD、Prototype、Review 和 fix 暂停读取 Design，请用户人工确认 Design 完整后清理 `.workflow/runtime/design-change/`；
- 运行状态、动作卡、缓存和内部分析不得写入 Design 正文。

## 4. ShitPM 流程总览

```text
spm-design（内含 Align 停靠；Align 为必经需求事实形成，材料可选）
        ↓
   Design 简单模式 / 完整模式（写前盲区提案与 1 页骨架确认）
        ↓
    设计地图 + 设计集清单 + 系统级基线 + 跨模块契约 + 模块设计
        ↓
    design-index.ts compile + stage-verify.ts --stage design（零 red 后即为事实体系）
        ├── output/verification/（高影响规则验证条目，与 Design 同一次写作动作生成）
        ├───────────────┐
        ▼               ▼
  spm-build PRD   spm-build Prototype
（含页面切片/槽位）（含双标杆页与三类声明式引擎）
        └───────┬───────┘
                ▼
        spm-build Mark 模式（只读旁挂标注）

按需独立调用：spm-review（Design / PRD / Prototype 三模式）/ spm-fix（传播修复）
```

| 动作 | 可用条件 |
|------|----------|
| `spm-design` | 始终可用；Align 停靠为首次生成或输入变化时必经；用户必须选择简单模式或完整模式 |
| `spm-build` | 设计地图与设计集清单存在；PRD、Prototype 两模式均可用，Mark 模式需零构建原型存在（`output/prototype/index.html` 与 `src/`） |
| `spm-review` | 至少存在一类可审产物（设计集清单 / `prd.md` / 原型源码工程） |
| `spm-fix` | 始终可用 |

每个动作的默认模型建议见 `$BUNDLE/contracts/start-action-matrix.md`（唯一权威），运行时由 `spm-start` 输出动作级模型建议。

关键原则：

- Align 是 Design 的必经分析责任，但原始材料可选；空项目使用用户原话和回答形成事实；
- Design 同时承担产品定义与 Design 基线，是唯一产品事实体系；每项正式事实只有一个归属处（系统级基线、跨模块契约、模块设计）；
- 设计集清单登记的正式 Design 文件是唯一产品事实源；`design-index.ts` 是确定性派生索引，不是第二套事实源；
- 新格式确定性消费者（PRD 一致性、Prototype 一致性）统一只消费经过校验的 verified Design Index（D-1 A）；当 Index 失效或无法解析时显式报错拦截，主流程严禁静默回退 legacy 解析；
- 状态与权限分层责任：
  - 状态：确定性比较仅覆盖明确声明的状态机实体（标题+六列表格+迁移边，D-3 A）；普通散文与过程态不进入业务状态集合；未声明明确状态机的场景报告 `not_evaluated`；严格区分对象生命周期状态、页面主要状态与过程展示态；
  - 权限：暂不建立全量 capability schema（D-2 A），区分页面可见性、操作可执行性、字段编辑权、数据范围和状态前置条件；异构空间显式报告 `not_evaluated` 或 `cannot_extract`，由 Review 语义核对，严禁假绿；Design 权限读取继续沿用 verified Index；
- 规则验证与预期来源独立性：命中计算、状态、权限、事件、映射或生命周期类型的高影响规则，Design 在同一次写作动作内生成验证包；每条验证条目必须写明 `expected_source`，`ai_inference` 不计入验证；高影响规则不允许全部条目落在 `self_review` 与 `ai_inference` 组合。规则类型、取值和格式以 `$BUNDLE/references/verification-and-oracle.md` 为唯一权威；
- Design Review 以验证包闭合为覆盖停止条件，`spm-fix` 把验证包列为 Design 下游，规则变化未更新验证包不算 Fix 完成；
- 数据口径闭包与分层责任：系统内重要数据结果按直接数据、派生数据、汇总统计、周期结算四档承担递增闭包责任（详见 `references/data-definition-rules.md`）；同名指标默认同口径；影响结果的关键未知必须在上游暴露为决策簇，严禁在下游静默补齐；
- PRD 交付以单业务模块自包含为基线，模块按 `模块公共规则` + 各平权页面节组织；`模块公共规则` 固定承载业务主流程（含 Mermaid 主流程图）、角色权限、核心状态流转、跨页共用规则和跨页异常处理（无内容子节删除，`角色权限` 必留），页面节按 Design 页面写菜单路径、适用角色、可见数据范围、字段口径、操作规则、导入导出和验收场景，空章节不保留；
- PRD 与 Prototype 各自直读 Design，互不做前置：原型承载界面布局、控件形态与控件级明细；PRD 承载业务主流程、状态流转、角色权限与数据隔离、跨页规则、操作流程、字段取值口径与校验规则、验收场景。字段口径写在 PRD 正文，不使用"详见原型"；
- PRD 与 Prototype 并列，可以任意顺序、单独生成；PRD 人读正文不暴露机器 ID；Prototype 采用明确稳定锚点（`data-*`）承接结构；
- 证据分层：确定性脚本通过 ≠ 语义质量通过；脚本返回 0 仅证明机器规则排查无冲突，最终质量由 Skill 内联自检、Review 独立第二意见、真实试读与原型运行核对验收；
- Review 是按需独立挑战，不构成门禁，不自动阻塞下游；
- 默认流程不依赖 metadata 或三个 Review 全部通过；
- 用户不再执行“确认 Design”或确认哈希；高影响未知只询问具体业务问题。

## 5. 核心流程

### 5.1 需求事实形成：spm-design 的 Align 停靠

使用方式：

- Align 已并入 `spm-design`，不再有独立 Skill；用户可在 `spm-design` 中先完成或复用 Align 停靠，整理目标、范围、边界和高影响未知；
- 首次生成 Design 或用户原话、回答、材料版本发生实质变化时，Design 在当前任务内必须先完成或复用 Align；输入未变且已有有效 Align 时直接复用；
- 有原始材料时逐项保留页面、字段、操作、枚举、规则、状态、异常和验收；
- 没有材料时使用用户原话和回答形成事实，`source_count=0` 合法；
- 识别同一重要数据结果关联的未知事实，聚合成决策簇一次性确认，不把关联问题拆成多轮单字段追问；
- Align 需要高影响回答时暂停，回答写回后自动继续。
- Align 只停在需求事实边界；高影响问题回答、用户纠正原话与受影响事实必须写回 `output/align/align.md`，不留存在对话里。

产物：`output/align/align.md`；simple 与 full 模式均以 `align.md` 承接。

Align 不承担最终方案决策，但不能只做摘要；Design 至少读取 Align 完整结果、详细材料事实和必要来源片段。需要读取历史 Design 时按目标事实闭包读取。

### 5.2 设计生成：spm-design

输入：

- 当前任务内已完成或复用的 Align 完整对齐稿；
- 用户原始需求、回答、业务材料和补充说明；
- 已准备且仍有效的材料事实资产；
- 当前模式允许读取的专项基线和证据。

产物（多文件 Design 集合）：

- `output/design/设计地图.md` — 系统导航（低分辨率）；
- `output/design/设计集清单.json` — 机器定位（稳定 ID、路径、依赖、指纹、决策）；
- `output/design/系统级基线/` — 系统级事实（删除某模块后仍成立）；
- `output/design/跨模块契约/` — 跨模块交接（只在交接时成立）；
- `output/design/模块设计/` — 模块内部事实（只影响一个模块内部）。
- `output/verification/` — Design 的正式交付物：高影响规则的验证条目、预期来源和独立性等级（与 Design 同一次写作动作内生成或更新）。

模式选择必须由用户决定：

- **简单模式**：完成目标、范围、主路径、关键规则、必要状态/权限、实际功能/数据、页面/区块/字段/操作、异常和验收；不生成无关空章节、完整 ABC 中间分析或虚构状态机。
- **完整模式**：在简单模式基础上，完成 A 层需求理解、B 层业务建模与一致性挑战、C 层产品承接与跨层一致性挑战；这些是内部责任，最终只保留产品方案结论、风险和未决事项，不把分析过程写入正式 Design 文件。
- 用户已明确模式则直接采用；未明确则只询问一次，未获得选择前不正式写入 Design。
- 完整模式或核心模块在 Align 收尾、进入 Design 写作前，按 `references/design-analysis-protocol.md` 输出 3～5 条《盲区与方案提案》（只写隐患/机会、2 个取舍方案与推荐，不新增产品事实、不自动写入，须用户勾选拍板），并输出 1 页主线骨架确认（对象、状态、角色、关键路径）；简单需求跳过。

最终 Design 按产品经理理解顺序组织，模块设计中的正式页面定义使用：页面目的、适用角色、进入条件、数据范围、主要状态；页面下按区块定义目的；区块下按字段和操作定义固定属性。详细格式见 `$BUNDLE/templates/design-map.md`、`design-system.md`、`design-contract.md`、`design-module.md` 和 `$BUNDLE/references/design-writing.md`。

生成前分析协议见 `$BUNDLE/references/design-analysis-protocol.md`；质量分级见 `$BUNDLE/references/design-quality-rubric.md`。质量标准主要检查需求理解、业务建模、产品承接、跨层一致性和问题发现，不授权补写产品事实。

分析和写作按 manifest 装载，不整文件直读：

```powershell
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage design --mode <simple|full> --pass analysis
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage design --mode <simple|full> --pass writing [--card <flow|state|page-module|fields|permissions|cross-system|data|exception-cost|writing-errors|journey-derivation|ir-rules|design-10min-map|state-paths|large-project-waves> ...]
```

首次生成责任：

- 明确产品目标、范围、非目标和外部边界；
- 形成端到端业务流程、对象、规则、状态和关键分支；
- 设计角色职责、权限和数据范围；
- 承接数据口径闭包责任，明确各重要数据结果的四档归属与规则拥有者（系统级基线、跨模块契约或模块设计）；
- 把业务方案落实到页面、区块、字段、操作和用户反馈；
- 识别异常、恢复、不可逆行为和外部责任；
- 比较主要方案并说明选择理由；
- 高影响未决事项显式暴露，登记到设计集清单 decisions（status=pending），不能伪装成确定事实。

### 5.3 Design 校验

Design 不再有人工确认动作或哈希确认。写作完成后运行默认统一只读聚合检查（先 `design-index.ts compile` 编译索引）：

```powershell
node scripts/ts/design-index.ts compile --project-root .
node scripts/ts/stage-verify.ts --stage design --project-root .
```

底层复用 `design-review-check.ts` 6 合 1 聚合器，默认紧凑输出阻断项（加 `--verbose` 看 `risk`/跳过原因）；单次覆盖设计集清单（`design-set.ts check`）、索引一致性与非致命 `errors[]`、术语表、16 项状态机闭环、验证包（`verification-check.ts`）与高危上下文硬门禁，同轮不重复跑底层聚合器，各底层单检仍可按需单跑定位。Design 只允许主会话单写者直接编辑，下游只读；局部修改流程：

- 改前：`sync --project-root .` 查看 `changed_files`、`affected_modules`、`affected_pages`；
- 改后：`sync --project-root . --write` 刷新指纹，再 `check` 验证；
- 检测到遗留事务文件：只报告，请用户人工确认后清理 `.workflow/runtime/design-change/`。

PRD、Prototype 通过 `.workflow/provenance/` 记录各业务模块实际读取的 Design 文件依据；Design 文件变化只影响真实依赖它的目标。

### 5.4 PRD 生成：spm-build（PRD 模式）

权威输入：目标业务模块的 Design 事实闭包（系统级基线、跨模块契约、模块设计）。`align.md` 和已有 Prototype 仅作辅助参考。

按模块装载事实闭包和写作上下文，首模块加 `--example page`，后续模块不加：

```powershell
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage prd --pass module --module <模块名> [--example page] [--card <scenes|data|modular|prose-sync>]
```

写作前另装载 `--pass writing`。默认整模块串行写作；仅单模块 ≥ 5 页、上下文溢出风险或显式声明 `适用系统规则` 时启用按页切片：先由 `prd-scaffold.ts export-slots` 导出项目级、模块级、页面级三层槽位（页面级 6 组 key），交 `prd-page-writer` 填写独立页面槽位，主会话用 `prd-scaffold.ts merge-slots --write` 独占写入 `prd.md` 并清洗占位；需要按页隔离上下文时用 `context-pack.ts --module <模块名> --page <页面键>`（`--page` 必填 `--module <模块名>`），隔离目录位于 `.workflow/runtime/context/prd/pages/<页面键>/`。

产物：

- `output/prd/prd.md`（流程图以 ```mermaid 代码块内嵌，不生成外部图文件）
- `.workflow/provenance/prd.json`（模块依据）
- 用 `output/verification/` 核对规则和预期；PRD 内联验收场景，不写规则 ID、验证包位置或追溯说明

首次生成责任：

- 维持 Design 的产品语义；PRD 按业务模块组织，总体说明只定义跨模块共用事实，对象、状态、规则、页面、异常和验收就近归入模块公共规则或页面节。
- 交付目标为单业务模块自包含：`模块公共规则` 写业务主流程与 Mermaid 主流程图、角色权限、核心状态流转、跨页共用规则和跨页异常处理；页面节按页面任务写菜单路径、适用角色、可见数据范围、字段口径、操作规则、导入导出和验收场景；列表（含台账、清单）、查询、汇总页另写默认筛选、默认排序、分页、空状态；按复杂度加权（重交互页三层都写，简单列表与配置页从简，纯详情页不填占位项）；同一组数值只在验收场景写一次。
- 常规字段用正文段落写清名称、业务来源、取值或计算口径、校验规则与展示差异；关键字段另建 3~4 列精简表（`字段名`、`口径说明`、`校验规则`）。Design 已定义的字段必须逐个有交代，不能只写关键字段。
- 正式写入前完成 Design → PRD 语义对照，覆盖核心对象、角色、状态、关键动作、流程、权限、模块和跨系统边界；
- 已识别的事实偏差和语义漂移在首次交付前修正；
- 发现必须新增高影响产品判断时不得猜测，返回 Design 处理；
- 成功后用 `design-set.ts record-inputs` 记录该模块实际读取的 Design 文件依据。

不读取决策记录作为事实输入。

### 5.5 Prototype 生成：spm-build（Prototype 模式）

权威输入：目标业务模块的 Design 事实闭包。已有 PRD 可作为页面、字段和动作细节的辅助参考，但不能成为产品事实源。

产物：`output/prototype/` 零构建 Tone React 原型工程（`index.html` 静态入口、`tokens.css` 视觉变量、`src/` 唯一编辑源、`原型工具.bat` 用户操作入口）和 `.workflow/provenance/prototype.json`（模块依据）。

首次生成责任：

- 覆盖本轮指定的模块、页面、核心任务路径和关键状态；
- 业务流程、角色权限、核心状态和产品边界与 Design 一致；
- 生成前必须读取 `output/design/体验指南/DESIGN.md` 与 `页面布局方案.md`；前者是风格唯一输入，后者给每页界面模式、壳层、唯一焦点与版面配比。纯 PRD 项目不创建体验指南；
- 页面类型精确为 `标准台账列表`、`标准详情`、`标准录入表单` 时使用 `src/runtime/tone-page-engine.js` 与 `.spec.js` 的声明式引擎；其余或未声明类型走 `expressive` 自由定制并读取 `.meta.js`，不按页面名猜测；先产出「1 门面页 + 1 常规页」双标杆（无门面页时用代表列表页与最复杂详情/表单页替代），按 `contracts/prototype-review-checklist.md`「视觉盲审与防摇摆契约」走隔离盲审复核，只返回纯文字客观缺陷线索与 `保留：` 亮点；**双标杆页核心视觉退化（严重留白失衡、层级断裂、组件样式错乱）一律判 P1 阻断；一般观感建议判 P2**；
- 原型标题（`src/project.config.js` 的 `name`，自动同步到 `document.title` 与壳层 Brand）统一设为真实项目名称，不使用「原型系统」「项目名称」等默认占位；
- 原型界面文案必须面向真实业务用户，严禁出现面向研发的规则说明、计算公式、触发时机、系统处理机制、实现口径或解释性括号；不可见规格若需标注，由 `spm-build` 的 Mark 模式承载；
- 采用零构建 Tone React ES 模块模板（预编译 5 分包入仓 `vendor/tone/`）：零 Babel、零 Tailwind、零 `.jsx`、零外部 CDN、无需用户本地构建或 `node_modules`；业务页面写在 `src/pages/`，路由写在 `src/routes.js`；
- 同一工程支持三种界面模式：操作型中后台、分析型 BI 报表、态势型驾驶舱；驾驶舱使用 `shell: "cockpit"` 与 `data-mode="cockpit"`，可与浅色操作页同仓共存；
- 图表双轨：迷你趋势与进度用内联 SVG；BI/驾驶舱交互图按需复制 `templates/prototype-addons/charts/echarts.min.js` 到 `output/prototype/assets/`，由 `src/charts.js` 动态加载并读取 `tokens.css` 的图表色板；无图表项目不复制该文件；
- 正式交付前默认运行统一只读验收 `node scripts/ts/stage-verify.ts --stage prototype --project-root . [--module <模块名>]`（底层复用权威 7 合 1 `prototype-verify-all.ts`，单次起服覆盖视觉审计、10 条静态规则、一致性、浏览器巡检、脚手架与条件 Mark 检查，默认紧凑输出失败项与下钻提示，同轮不重复跑 `prototype-verify-all.ts`；失败项可按需单跑 `prototype-consistency-check.ts` / `prototype-inspect.ts` 获取明细定位），补充流转/表单定点交互与截图复核；不使用状态组件的页面记录不适用；
- 用户通过双击 `原型工具.bat` 完成本地预览（1）与上传 Cloudflare Pages（2）；不能直接双击 `index.html`，否则浏览器会拦截本地 ES 模块并显示中文引导；
- 发现必须改变业务行为才能完成原型时返回 Design，不在页面中静默发明规则；
- 成功后用 `design-set.ts record-inputs` 记录该模块实际读取的 Design 文件依据。

不要求 PRD 存在；Prototype-only 是合法状态。

Prototype Mark 收集的高影响反馈区分为**表现问题**（可直接改 Prototype）与**语义问题**（缺失/偏离 Design 事实，交给 `spm-fix` 或回到 Design 处理，不在原型阶段自行拍板）。

## 6. 按需动作

### 6.1 Review

独立审查统一由 `spm-review` 承接，按审查对象分 Design、PRD、Prototype 三种模式，分别显式路由至三套独立审查清单：`contracts/design-review-checklist.md`、`contracts/prd-review-checklist.md`、`contracts/prototype-review-checklist.md`。Review 只读独立调用，不构成门禁。

三份 Review 默认都先按 `review` 阶段装载薄核心包；Design / PRD 不再整读旧规则清单，Prototype 的专项视觉与原型规范仍按文件读取：

```powershell
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass design
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prd
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage review --pass prototype
```

Design / PRD 专项深查一次只加一张卡（`--card design-items|design-cross-cutting|journey-blind|ir-rules` 或 `--card prd-readers|prd-content|prose-sync`，Prototype 亦支持 `--card prose-sync`）；用户明确要求完整规则包时改用 `--pass design-authorities` 或 `--pass prd-authorities`。Prototype Review 的 `--pass prototype` 只装载 `review-protocol-core` + `review-protocol-fusion`，其专项视觉与原型规范（`review-checklist.md`、`prototype-review-checklist.md`、`prototype-writing`、`page-types`、`mark-injection`）仍按文件读取。

- 简单项目可以不调用 Review；
- Design Review 默认只审查目标文件闭包，完整 Review 由用户明确触发；
- PRD / Prototype Review 读取被审模块记录的 Design 依据；
- Review 不修改原始产物、不自动推进阶段；
- 不记轮次、不设按次数放行或上限截断，以 `0 P0 / 0 P1` 为唯一退出条件；支持分域、分级（P2 单列不阻塞放行）与分方式（首次全量 / Fix 后默认定点复核），遇未拍板业务口径硬停交人拍板；
- Review 结论区分确定性缺陷、产品风险、需用户决策的问题；Design Review 以验证包闭合作为覆盖停止条件，闭合后仍发现的问题按缺陷记录，不作为继续扩大审查范围的理由；
- 常规流程先清零目标域 `stage-verify` 红灯再进入语义 Review；仅当用户明确要求只读体检或源头暂无法修复时允许带红灯进入并直接记为缺陷，目标文件不存在/不可读/无法解析仍硬阻塞；
- 深度业务 Review 使用深度推理模型；结构和明确规则核对可使用轻量模型或脚本。

### 6.2 Fix

`spm-fix` 用于在用户确认事实或产品决策发生变化后传播影响。

默认只读 `fix-core` 薄包：

```powershell
node scripts/ts/context-pack.ts --bundle-root $BUNDLE --project-root . --stage fix --pass core
```

仅当 Design 语义变化或无法判断归属/模型信号时才追加 `--card propagation` 读取完整传播细则；需做双指纹分诊（`prose_only_change` 跳过 vs 传播）与 `规则 ID` 定位时追加 `--card semantic-diff`；涉及人话同步核对时追加 `--card prose-sync`。

- 高影响变化先回写 Design 并刷新指纹，再连续同步所有实际存在且受影响的 PRD / Prototype 模块，无确认停顿；规则语义变化同时同步 `output/verification/` 中受影响的验证包，受影响条目标记 `stale` 并说明是规则变了还是预期来源变了；
- 仅表现层变化可以只修改 Prototype；
- 支持 PRD-only、Prototype-only 和双下游项目；只同步实际存在的下游，不自动创建；
- 跨对象复验默认运行统一只读入口 `node scripts/ts/stage-verify.ts --stage fix --targets <受影响对象> --project-root .`（按实际存在且受影响的 `design`/`prd`/`prototype` 传参，自动按 `design → prd → prototype` 串跑且不短路，透传 `--module` / `--all-viewports` / `--prototype-only`；底层复用三套分阶段聚合器，同轮不重复跑；失败项可按需单跑底层脚本下钻定位，Prototype-only 项目无 PRD 时底层 `prd-consistency-check.ts --allow-no-prd` 仍合法）；
- 针对性检查通过后更新下游依据，消除受影响状态；检查失败时保留 affected 或 incomplete，不得伪装通过。

### 6.3 Prototype Mark：spm-build（Mark 模式）

`spm-build` 的 Mark 模式采用旁挂方式在 `output/prototype/mark/notes.md` 生成不可见规格数据，配合模板内置的 `mark/mark.js` 与 `mark/mark.css` 在浏览器运行时按名称匹配控件；严格只读，不修改 `output/prototype/src/`、`tokens.css`、`index.html`、`mark/mark.js`、`mark/mark.css`、Design 或 PRD 业务源码，也无需重建。

- 只标注原型无法直接展示且影响研发实现或测试判断的内容，按内容性质分五类：口径、权限、流转、校验、结果；
- 一个控件的内容一次写全，内容有两类及以上时浮窗按类别出 tab，只有一类直接列出；
- 角标按名称匹配具体控件（`field`/`input`/`action`），同页同控件同锚点跨区块或弹窗碰撞时支持可选第 4 段 `[区块或弹窗名]`；禁止按整张 Card、Table、Form 聚合；页面级规则（`page`）只进左下角「本页 N 条备注」面板，不出角标；未渲染控件同样在面板可读；
- 备注文字只写在 `output/prototype/mark/notes.md`，用户可直接手改，刷新浏览器即见；格式异常行在面板顶部提示，不静默丢内容；
- `notes.md` 由 `scripts/ts/prototype-mark-notes.ts` 从 Design 的字段表、操作表、`页面展示行为` 行与 `导出模板` 节机械抽取，自动分配并跨次保留编号，再人工补 `notes.todo.md` 缺口；不从零手写，也不回写已过滤噪音；
- 同一个 `output/prototype/` 与同一个 Cloudflare Pages 地址承载评审版与交付版：移走 `mark/notes.md` 即纯净无角标评审版，放回即正式交付版，`原型工具.bat` 上传时自动排除 `notes.todo.md`；
- 每条内容必须能直接转成测试断言；已可见的字段、按钮、布局、通用交互常识和同义反复的"验收判断"段不标注；
- 页面完成判据是只打开带标注原型、不打开 PRD，也能完成实现和验收判断；
- Design 是事实源；PRD 可选参与单条标注，但不得与 Design 混合，冲突时停止；
- 不修改原型源码、Design 或 PRD；不自动执行；高影响反馈通过结构化输出约定供 `spm-fix` 回写 Design；
- 进入测试的页面应完成 Mark；进入研发的页面可提前完成，早期探索原型不强制。

## 7. 模型选择建议

模型选择发生在每个独立流程开始前，开始后不切换。算力分四级：强模型负责 Design 建模、模块公共叙事与整体衔接核对、门面页主构图；中强模型负责 PRD 页面叙事与关键页打磨、独立 Review；快模型负责材料抽取、结构填充与机械页初稿（PRD 叙事与门面页关键交互不默认用快模型）；其余解析、编译、切片、槽位、一致性与扫描交给 0-token 确定性脚本。每个动作的默认模型建议和可使用轻量模型的条件以 `$BUNDLE/contracts/start-action-matrix.md` 为唯一权威；`spm-start` 会为每个可用动作输出动作级模型建议。

无法判断任务复杂度时使用深度推理模型，优先保护首次产物质量。模型建议不写入业务产物正文，不构成强制门禁。

## 8. 确定性脚本速查

| 脚本 | 功能 |
|------|------|
| `stage-verify.ts` | **默认全阶段统一只读检查入口**（支持 `--stage design|prd|prototype|fix|all` 与 `--help`，`fix` 必传 `--targets`，`all` 固定按 `design → prd → prototype` 串跑且禁传 `--targets`；Design 阶段支持 `--strict-pending`；Prototype 阶段支持透传 `--role`/`--routes`/`--concurrency`/`--timeout-ms`/`--skip-tone`/`--tone-only`/`--tone-audit-timeout-ms`/`--tone-verify-timeout-ms`/`--motion`（默认关，显著增耗时；组合 `--motion --all-viewports` 需按需调大 `--tone-verify-timeout-ms`）与 `--review-pack-dir <dir>`（须在项目根与 `tone-cache` 之外，JSON 透出 `stages.prototype.review_pack_dir`），切片或拆步时输出 `is_partial` 与 `[PARTIAL:<execution_scope>]`；底层复用三套分阶段聚合器，默认紧凑输出阻断项，加 `--verbose` 看 `risk`/跳过原因/透传诊断，加 `--format json` 输出结构化 JSON；绝对只读，退出码 `2 > 1 > 0`） |
| `design-review-check.ts` | 底层 Design 6 合 1 只读聚合引擎（串跑清单、索引与非致命 `errors[]`、术语表、16 项状态机闭环、验证包与高危上下文硬门禁；已被 `stage-verify.ts --stage design` 复用，勿同轮重复跑） |
| `prd-review-check.ts` | 底层 PRD 3 合 1 只读聚合引擎（串跑风格硬检查、Design 一致性与脚手架校验；已被 `stage-verify.ts --stage prd` 复用，勿同轮重复跑） |
| `prototype-verify-all.ts` | 底层 Prototype 7 合 1 权威只读验收引擎（单次起服串跑官方视觉审计、10 条静态规则、一致性、浏览器巡检、脚手架与条件 Mark 检查，支持 `--module`/`--role`/`--routes`/`--concurrency`/`--timeout-ms`/`--skip-tone`/`--tone-only`/`--tone-audit-timeout-ms`/`--tone-verify-timeout-ms`/`--motion`/`--review-pack-dir`；已被 `stage-verify.ts --stage prototype` 复用，勿同轮重复跑） |
| `stage-context.ts` | 状态查询、可用动作、Design 修改状态、下游受影响模块；无 `status.json` 也能正常工作 |
| `design-index.ts compile` | 编译 Design 确定性派生索引（v2 含规则底账、6 列旅程、状态路径反例与双指纹 `semantic_sha256`）；同时校验术语表结构与冲突，错误时不覆写旧索引 |
| `design-index.ts slice` | 按 `--module` / `--page` 只读输出轻量结构切片（`--format json|markdown`），供 Design/Review/Fix 精准定位，零写入副作用 |
| `design-index.ts check` | 底层单检：校验 Design 派生索引与源文件指纹一致性（已聚合进 `design-review-check.ts`，按需单跑） |
| `design-set.ts check` | 底层单检：校验设计集清单（Schema、ID、路径、依赖、地图引用、指纹；已聚合进 `design-review-check.ts`，按需单跑） |
| `design-set.ts refresh` | 重算清单中全部文件指纹、双指纹 `semantic_sha256` 与 `set_sha256` 并写回（首次创建或刷新存量清单时使用） |
| `design-set.ts closure` | 按目标 ID 沿 depends_on 输出递归依赖闭包 |
| `design-set.ts sync` | 对比登记指纹与磁盘内容，输出受影响文件、模块和页面；`--write` 刷新指纹 |
| `design-set.ts check-inputs` | 检查下游依据是否受影响（`current` / `affected` / `incomplete`；产物存在但缺依据记录时报 `incomplete`）；默认优先比对 `semantic_sha256`（仅文案润色返回 `current` + `prose_only_change: true`），加 `--strict-file-hash` 强制整文件比对 |
| `design-set.ts record-inputs` | 写入 PRD / Prototype 模块依据（同步记录 `semantic_sha256`；支持 `--auto --output-path <path>` 自动推导，遇歧义或 `planned` 依赖报 `exit=2`） |
| `design-set.ts export-checklist` | 从设计集清单与 `pending` 决策确定性导出中文确认清单（4.2.6 新增） |
| `design-commit.ts` | 一键合流提交 Design：内存预检（零写盘）→ `sync --write` → `compile` → `check-inputs` → `mark-stale` → `stage-verify --stage design`（支持 `--dry-run`/`--strict-pending`） |
| `stage-bootstrap.ts` | 一键阶段启动：进程内合并 `stage-context` + `design-index slice`（传 `--module`）+ `context-pack`（保留 `closure_source_hashes` 兼容 `--verify-run`） |
| `source-index.ts` | 项目级材料资产索引，定位原始需求材料 |
| `prose-sync.ts` | 人话防打架三层与 0-token 精准标黄/刷新工具 |
| `prototype-scaffold.ts` | 原型双层脚手架生成器 |
| `scaffold-check.ts` | PRD / 原型脚手架只读门禁检查（默认 `text` / `--format json`） |
| `spm-prototype-audit.ts` | Prototype 专属 10 条静态规则只读审计 |
| `shitpm-verify-all.ts` | 仓级一键只读并发总检（`tsc`、单测/E2E、预算、受保护路径、文档对账与 0-token 健康雷达；加 `--strict-health` 将 `error` 级健康告警升为 `exit=1`） |
| `prd-consistency-check.ts` | 底层单检（已聚合进 `prd-review-check.ts`，按需定位）：PRD 与 Design 确定性对比，先评估 `模块公共规则`（含 `角色权限` 表）、页面进入条件三键与验收场景数据行，再输出三分类；主路径只消费 verified `design-index`；`--allow-no-prd` 支持 Prototype-only 项目；`--module` 按模块运行 |
| `prd-style-lint.ts` | 底层单检（已聚合进 `prd-review-check.ts`，按需定位）：PRD 确定性硬检查（STYLE004/005/006/008/014/015/017/018/019/020/021/022/023/024/025/026/027 与 `avoid_alias_conflict`）；不做散文启发式裁判 |
| `verification-check.ts` | 底层单检（已聚合进 `design-review-check.ts`，按需定位）：只读检查 `output/verification/` 验证包；无目录时 skipped，有错误退出 1 |
| `prototype-consistency-check.ts` | 底层单检（已聚合进 `prototype-verify-all.ts`，7 合 1 失败时按需单跑取 `deterministic_conflicts` 明细）：校验 `routes.js` 与 `workflow.js` 是否落在 Design 授权集合内，支持 `--module` |
| `prototype-mark-notes.ts` | 从 Design 机械抽取并合并 `output/prototype/mark/notes.md`；`--module` 仅支持 IR v2，按模块隔离扫描、安全局部合并 `notes.md` 与 `notes.todo.md`（原样保留其他模块/共享页/孤儿条目及非 `bound:`/`prose:` 注释，ID 防撞）；新增只读 `--check`（无差异 `exit=0`，有差异 `exit=1` 摘要走 stdout，与 `--write`/`--report` 互斥 `exit=2`） |
| `prototype-mark-check.ts` | 校验 `output/prototype/mark/notes.md` 的编号、类别、页面和 DOM 锚点；只输出 JSON 诊断，无 `--fix` |
| `prototype-inspect.ts` | 底层单检（已聚合进 `prototype-verify-all.ts`，7 合 1 失败时按需单跑取 `issues` 明细）：Prototype 浏览器巡检采样与布局几何瑕疵检测，支持 `--module`/`--role`/`--routes`/`--concurrency <1..4>`/`--timeout-ms`（未知路由或角色报 `exit=2` stdout JSON） |
| `shitpm-host.ts install/verify/remove` | 安装、验证、卸载宿主映射；`--host-dir <临时宿主目录>` 只读写该目录，用于隔离验证 |

典型用法：

```powershell
node scripts/ts/stage-context.ts --project-root .
node scripts/ts/design-index.ts compile --project-root .
node scripts/ts/stage-verify.ts --stage design --project-root .
node scripts/ts/stage-verify.ts --stage prd --project-root . --module 订单
node scripts/ts/stage-verify.ts --stage prototype --project-root . [--module <模块名>]
node scripts/ts/stage-verify.ts --stage prototype --project-root . --module <模块名> --role <角色> --routes </r1,/r2> --concurrency 2 --skip-tone
node scripts/ts/stage-verify.ts --stage prototype --project-root . --tone-only --motion --tone-verify-timeout-ms 180000
node scripts/ts/stage-verify.ts --stage prototype --project-root . --review-pack-dir <外部目录> --format json
# Tone 配色对比拍板（在业务项目根下须用 $BUNDLE/scripts/tone.mjs；Design 无原型 HTML 时先跑 theme；产出 HTML/截图后再跑 compare，确认 .gitignore 已忽略 .tone/，严禁写入 output/prototype/）与隔离盲审速查：
node $BUNDLE/scripts/tone.mjs theme --json
node $BUNDLE/scripts/tone.mjs compare <html|png|verify-dir...> --themes <t1,t2> --mode light --out .tone/compare/compare.html --json
# 视觉盲审：--review-pack-dir 源自上方 stage-verify JSON 的 stages.prototype.review_pack_dir（仅采信客观缺陷线索，勿写入 verdict/score）
node $BUNDLE/scripts/tone.mjs handoff --to reviewer --mode unscored --review-pack <review_pack_dir> --json
# UX 走查（无需 --review-pack-dir；stage-verify 退出即关临时服务，须先另起本地预览保活如 原型工具.bat「1. 本地预览」）：
node $BUNDLE/scripts/tone.mjs handoff --to ux --url <localUrl> --viewport 1440x900 --json
# guide 仅为对应子代理提示词输入（--role 隔离锁属 guide，不属 handoff），非主会话必跑：
node $BUNDLE/scripts/tone.mjs guide critic --role reviewer --offline --json
node $BUNDLE/scripts/tone.mjs guide ux-walkthrough --role ux --offline --json
node scripts/ts/stage-verify.ts --stage all --project-root .
node scripts/ts/prototype-mark-notes.ts . --module <模块名> --check
node scripts/ts/stage-verify.ts --stage fix --targets design,prd --module 订单 --project-root .
node scripts/ts/design-set.ts closure --project-root . --targets MOD-001
node scripts/ts/design-set.ts record-inputs --project-root . --artifact prd --target-id prd:订单 --target-name 订单 --output-path output/prd/prd.md --output-locator '## 4.6 订单' --inputs SYS-001,CON-001,MOD-001
node scripts/ts/context-pack.ts --bundle-root . --project-root . --stage review --pass design
node scripts/ts/context-pack.ts --bundle-root . --project-root . --stage design --mode full --pass writing --card domain-depth --card calc-verify --dry-run
node scripts/ts/context-pack.ts --bundle-root . --project-root . --stage review --pass design --card redteam --dry-run
node scripts/ts/design-commit.ts --project-root . --dry-run
node scripts/ts/stage-bootstrap.ts --project-root . --stage design --mode full --pass writing --dry-run
node scripts/ts/context-pack.ts --bundle-root . --project-root . --stage fix --pass core
# 以下为底层/按需失败定位单检命令：
node scripts/ts/prd-consistency-check.ts --project-root . --allow-no-prd
node scripts/ts/prototype-consistency-check.ts --project-root .
node scripts/ts/prototype-inspect.ts --project-root .
```

## 9. 常见问题

**Q: 没有 `status.json` 能用吗？**
能。`stage-context.ts` 优先探测 canonical 文件，`status_source` 标记为 `missing` 时仍正常输出 `available_actions[]`。

**Q: PRD 一定要先于 Prototype 吗？**
不一定。两者并列，可以任意顺序、单独生成。Prototype-only 是合法状态。

**Q: Design 改了，PRD 还能用吗？**
看下游依据。`design-set.ts check-inputs` 会报告相关模块为 affected；用户明确修改事实时由 fix 连续同步所有实际存在且受影响的 PRD / Prototype 模块；外部未知修改只标记影响，不自动改写下游。

**Q: 只想生成 Prototype 不想生成 PRD 可以吗？**
可以。Design 生成后直接调用 `spm-build` 的 Prototype 模式，PRD 不存在不影响 Prototype 生成。

**Q: Review 不通过会阻塞下一步吗？**
不会。Review 是审查问题而不是门禁，不自动阻断后续工作，也不替用户决定是否继续。

**Q: 旧项目有 metadata 怎么办？**
不影响 ShitPM 主流程。canonical 文件探测优先于 `status.json` 的 artifacts 镜像，metadata 不再构成硬门禁。旧版 metadata 生成器已退役，既有 metadata 仅作兼容诊断。

**Q: `stage-context.ts` 报 `status_source: corrupted` 怎么办？**
`status.json` JSON 损坏。脚本仍会基于 canonical 文件输出可用动作，但建议修复或删除 `.workflow/status.json` 后由后续流程重建。

**Q: 旧单体 Design 项目如何迁移？**
手工复制项目文件夹，按当前多文件模板（`templates/design-map.md`、`templates/design-module.md`、`templates/design-contract.md`、`templates/design-system.md`）把旧 `design.md` 拆为多文件 Design 后，再执行 `design-set.ts refresh` 刷新清单；迁移只改变组织，不改变产品事实。

## 10. 验收标准（ShitPM）

ShitPM 主流程应满足：

1. `spm-start` 输出 Design 修改状态和下游受影响模块；PRD、Prototype 在设计地图与清单存在时可用
2. Design 文件变化只影响真实依赖它的下游目标，provenance 记录各模块依据
3. PRD、Prototype 可独立生成，任意顺序
4. Review 不再因章节缺失被预检查阻止，缺章节作为审查问题返回
5. 无 `status.json` 时 `stage-context.ts` 仍能正常输出
6. Prototype-only 项目调用 `prd-consistency-check.ts --allow-no-prd` 不阻塞 Fix
7. 安装后 `verify` 通过，4+1 共 5 个 Skill 映射就位，旧 7 个已合并 Skill 的 ShitPM 链接自动清理
8. 遗留 Design 事务文件存在时，下游动作暂停读取，请用户人工确认后清理
