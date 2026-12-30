# Prototype Review 检查项

> 本文件只保存 Prototype 专项检查项映射。通用审查结论、预检查、输出、独立性和停止规则见 [Review 公共执行契约](review-checklist.md)。Prototype 以 Design 集合为唯一产品事实体系；PRD 只作为冲突线索。

## 规则分层与判定口径

视觉类结论必须先判定所属层，再决定是否阻断：

- **第一层：产品事实与平台契约（不可覆盖）**：Design 业务事实、DOM 锚点、角色切换联动后的可见范围、状态机、无障碍、零外部 CDN、`tokens.css` 项目覆写（加载在 `tone-runtime.css` 之后）。违反即 P1/P2，不因“项目风格”豁免。
- **第二层：项目风格（生成前风格权威）**：`output/design/体验指南/DESIGN.md` 决定色彩表面阶梯、字体字号行高、圆角海拔、组件外观和图表色板。它与通用视觉工艺冲突时，`DESIGN.md` 胜出。
- **第三层：通用视觉与版面工艺**：`references/guidelines/composition/` 与 `references/guidelines/tone-zh-habits.md` 决定跨风格布局结构、视觉层级、去卡片化和审查纪律；只在 `DESIGN.md` 未覆盖处生效。Tone 组件的视觉、交互态、token 与组件结构由官方 `$BUNDLE/scripts/tone.mjs` 的 `audit` / `verify` / `theme` 负责，本清单不重复维护。

**默认端与模式**：默认只审浅色 PC 桌面端（1440×900）。移动端（390px 等）与深色模式只有在需求、`DESIGN.md` 或 `页面布局方案.md` 明确要求时才审；缺少移动端适配或深色主题不得判负。`cockpit` 驾驶舱页面类型自带的深色视觉不属“深色模式”，按三场景版面正常审。一键验收默认只跑浅色桌面视口，项目、`DESIGN.md` 或 `页面布局方案.md` 声明移动端/深色，或主人明确要求全量时才加 `--all-viewports`（桌面/移动 × 浅色/深色 4 视口）。

**工具分工**：官方 `tone.mjs audit / verify / theme` 管视觉、组件结构与主题；ShitPM `spm-prototype-audit.ts` 检查 10 条静态规则（含 `src/lib/**`、`src/styles/**`、`SPM-FAKE-TONE-001` 假 Tone 与 `SPM-MOBILE-BASE-001` 移动端按需底座），`prototype-inspect.ts` 检查 4 项运行时底线：① 路由与角色切换联动、403/404 `data-result`；② 0 控制台错误 / 0 页面异常 / 0 外部请求 / 禁用术语 / 1440×900 无横向溢出；③ Tone Portal 弹层开合；④ Mark 条件显示。

审查者不得把项目风格或通用工艺偏好写成第一层底线；也不得因实现了底线就宣称视觉合格。单页设计问题必须指出与 Design 事实、`页面布局方案.md` 或本页内容不符之处，不以主观风格偏好判负。

**双标杆页与视觉硬门**：关键标杆页（有门面页项目为 1 门面页 + 1 常规页；无门面页项目为代表列表页 + 最复杂详情/表单页）必须按「视觉盲审与防摇摆契约」通过隔离盲审包复核（只返回纯文字客观缺陷线索与 `保留：` 亮点）。**双标杆页核心视觉退化（严重留白失衡、层级断裂、组件样式错乱）一律判 P1 阻断；一般观感建议判 P2**，不得以检查脚本退出 0 放行核心视觉退化。

依据代号（在业务项目根目录执行，`$BUNDLE` 指 ShitPM 安装目录）：PW=`references/prototype-writing.md`，PT=`references/prototype-page-types.md`，RS=`skills/spm-review/SKILL.md`（Prototype 模式），PC=`$BUNDLE/scripts/ts/prototype-consistency-check.ts`，PI=`$BUNDLE/scripts/ts/prototype-inspect.ts`，FP=`contracts/fix-propagation-rules.md`，RC=`contracts/review-checklist.md`，VG=`references/guidelines/`，DW=`references/design-writing.md`，TD=`$BUNDLE/scripts/tone.mjs`，TS=`$BUNDLE/scripts/ts/spm-prototype-audit.ts`。

| 检查项 | 可执行判据 | 依据 | 严重度 | 输出位置 |
| --- | --- | --- | --- | --- |
| PR-01 页面覆盖与分级 | 从 Design 页面清单逐项给出 `存在 / 缺失 / 幻觉`；任一页无结论即 P1；缺失率超过 50% 记 P0；Design 未定义页面必须逐页列出 | PW、RS | P0 / P1 | 页面覆盖表、`affected_objects` |
| PR-02 页面结构、共享壳层与三场景版面 | 导航、共享布局、激活状态、Hash 路由和空白页防护可用；`internal-tabs` / `clean-single` / `cockpit` 三档壳层正确，驾驶舱不渲染顶栏、侧栏与账户菜单；操作型、分析型 BI、态势驾驶舱分别按页面类型规范与 `页面布局方案.md` 记录结构证据；多页任务结构失效或版面错配记 P1/P2；空字段用 `—`、宽表支持横向滚动、长文本截断防撑破 | PW、PT | P1 / P2 | `structure`、页面或路由 |
| PR-03 核心状态与主路径 | 对照 Design 状态迁移表逐条核对前置状态、目标状态、动作和可观察反馈；状态、主路径或关键结果不可观察即 P1 | PW、PC | P1 | `content`、页面或动作 |
| PR-04 角色切换联动与路由门禁 | 切角色后菜单、按钮、页签与数据范围联动刷新；无权限页签被清除；受限路由返回 403；菜单与按钮无权限时隐藏不置灰；状态按钮由 `workflow.js` 输出，不满足条件不渲染、显式置灰需声明；`confirm: false` 防双确认；按角色实测数据范围差异 | PW、RS、PT | P1 | `content`、页面或动作 |
| PR-05 未授权高影响行为 | 新增页面、状态、权限分支、业务规则、流程、模块边界或跨系统责任时，逐类给出 Design 依据；无依据即 P1，不得用原型实现代替产品事实 | PW、FP | P1 | `consistency`、`affected_objects` |
| PR-06 Design 优先与待确认事实 | Design 与 PRD 冲突时引 Design 原文；Design 待确认事实被原型当成确定行为即 P1；不得静默拍板，不得在 Review 内补齐上游事实 | PW | P1 | `consistency`、审查问题 |
| PR-07 异常、空态、加载态与反馈 | 网络、权限、空数据、失败、限制、恢复六类路径逐项记录；loading、空态、错误态不得混用；控件七态缺失、禁用无原因或破坏性动作无二次确认记 P2；单条无财务/权限副作用的轻量可逆操作与确认分工（含 `workflow.js` `runAction()` 确认与默认焦点在取消）、加载锁宽与容器顶对齐按 `tone-zh-habits.md` 核对；页面不得依赖页面级 `data-spm-state` 以外的临时状态开关，且无业务 `data-state` | PW、VG | P1 / P2 | `content`、页面或动作 |
| PR-08 表现问题与语义问题分离 | 每条问题只归 `表现` 或 `语义` 一类；把视觉问题写成业务冲突，或 Review 自行修复语义即 P1；Review 全程只读 | RS、RC | P1 | 审查问题 |
| PR-09 工程完整 | `index.html`、`tokens.css`、`src/app.js`、`src/routes.js`、`src/workflow.js`、`src/role.js`、`src/project.config.js`、`src/runtime/tone-page-engine.js`、`src/runtime/tone-bridge.js`、`vendor/tone/` 5 个分包与 `tone-runtime.css`、`原型工具.bat` 逐项存在；含 BI/驾驶舱图时有 `assets/echarts.min.js`；旧 `dist/`、缺 `src/`、`routes.jsx` 或 `vendor/runtime.js` 记 P1 并停业务判断 | PW | P1（不得通过） | `structure`、`affected_objects` |
| PR-10 预览、官方审计与控制台 | 默认首跳和全部注册路由可打开；主聚合入口优先运行 `node $BUNDLE/scripts/ts/stage-verify.ts --stage prototype --project-root . [--module <模块名>]`（7 合 1 一键只读入口，同轮不重跑底层脚本，拼图与看图口径见「视觉盲审与防摇摆契约」）。仅失败定位时按需单跑：`node $BUNDLE/scripts/ts/spm-prototype-audit.ts --project-root .`（10 条静态规则，含假 Tone 与移动端按需底座）、`node $BUNDLE/scripts/tone.mjs audit <项目自有文件...>`（纯静态只读，不传指向仓内缓存的可写 `TONE_UI_CACHE_DIR`，只传项目自有文件、排除 `vendor/tone/`；严禁接入 `audit --align` 或 `--fix --write`；上游 `tone-runtime.css` 自带 1 条 TONE-003 保持原样并单列）、`node $BUNDLE/scripts/tone.mjs verify <本地预览URL> --size desktop --modes light`（手跑时将 `TONE_UI_ORIGIN` 设为本地预览 URL，URL 须支持 `.md` MIME 且缺失 `/mark/notes.md` 返回 `204`，默认浅色桌面，全量见 `--all-viewports`，动效验收按需显式加 `--motion`；不传目录）、`theme`、`node $BUNDLE/scripts/ts/prototype-inspect.ts --project-root .`（4 项运行时底线）、`node $BUNDLE/scripts/ts/prototype-consistency-check.ts --project-root .`。记录全角色、角色切换、关键弹层、console error 与 1440×900 横向溢出；白屏、路由失败、console error 或官方审计 MUST 违规逐项列出，不得只写脚本退出 0 | PI、TS、TD、RS | P1 | `structure`、页面或路由 |
| PR-11 Review 只读与人工复核边界 | 检查 `src/`、`tokens.css`、`index.html`、`mark/` 修改时间，Review 期间有写入即 P1；一致性脚本只查可解析锚点与授权集合，字段、状态、权限仍须 DOM 和源码人工复核，只凭退出 0 判通过即 P1 | RS、PC | P1 | `structure`、审查问题 |
| PR-12 四类锚点与路由状态机对账 | 逐类统计 `data-field`、`data-operation`、`data-spm-state`、`data-mark-scope`；`data-page` 仅由 `app.js` 输出；`data-field`、`data-field-kind="input"`、`data-spm-state`、`data-mark-scope`、行/列操作容器只挂非交互 `div` / `span` 外层；同 `[data-mark-scope]` 内同类交互锚点和表头锚点不重复；`routes.js`、`workflow.js` 与 Design 授权集合一致；无 `normalizePageSpec` | PW、PC | P1 | `consistency`、`affected_objects` |
| PR-13 非确定性事实不硬判 | 同义表达、字段合并拆分、复杂权限、状态转换、前置条件、异常后果六类逐项标 `语义判断`；不得仅凭字符串匹配判定已实现或冲突 | PW、PC | P1 | `consistency`、审查问题 |
| PR-14 共享 UI、图表与 DESIGN 对账 | 变量来源为 Tone 语义变量（`vendor/tone/tone-runtime.css`）及项目覆写 `tokens.css`（只在 Tone 语义变量之上覆写）；`DESIGN.md` 声明的变量须能在 `tokens.css` 找到；图表、图标与色板符合指南并读 `--tone-chart-1..8`；审美和品牌必须标「人工未评估」或给截图证据；共享 UI 不得覆盖或破坏路由、角色切换、状态机与 Mark 契约；本轮只做 manifest / 核心文件 / Design 指纹对账，不重复逐 token 或硬编码色值扫描（交官方 `tone.mjs audit`） | VG、TD | P2 | `content`、页面或元素 |
| PR-15 标题、项目名与业务文案 | 按 `internal-tabs` / `clean-single` / `cockpit` 核对一级页标题；项目名、`document.title`、Brand 无默认占位；可见界面无规则说明、公式、触发机制、实现提示或解释性括号；按钮命名、眉标与图标读屏语义按 `start.md` P0-06/P0-07 及 `tone-zh-habits.md` 核对；卡片头无 note 槽 | PT、PW | P1 / P2 | `content`、`structure` |
| PR-16 跨层运行时契约 | 可见操作有结果；Hash query 被保留并更新；脏表单 `setLeaveChecker` 覆盖 Hash、页签、角色三入口并与 `beforeunload` 互补；不用原生 `alert`/`confirm`；业务弹层用 `ToneDialog` / `ToneConfirmDialog`（Portal `[data-tone-portal-layer="true"]`，角色 `dialog` / `alertdialog`），不依赖旧 `[data-dialog-*]` 属性；403/404 用 React 挂载 `ToneEmptyState` 且保留 `data-result`；不新增 `normalizePageSpec`；1440×900 无横向溢出 | PW、VG | P1 | `structure`、`content` |
| PR-17 视觉层级、字号、表面与密度 | 每区最多一个主按钮且全页主操作唯一强调，按钮只允许 Tone 的主、中性、弱化三档；字号来自 Tone 字阶，中文标题行高 1.3–1.4、正文 1.7–1.8（项目另有规定从其规定），无负字距；边框不作装饰，实底/磨砂边界、焦点框与对比度（控件边框 ≥3.0:1 豁免禁用态，WCAG 1.4.11）按 `Guidelines.md`、`tone-zh-habits.md` 核对（token 与组件结构由官方 `tone.mjs` 机检）；间距、组间 2 倍、嵌套圆角和表面亮度符合指南；无卡片套卡片；双标杆页核心视觉退化（严重留白失衡、层级断裂、组件样式错乱）一律判 P1 阻断；一般观感建议判 P2 | VG、TD | P1（双标杆核心视觉退化）/ P2（一般观感建议） | `content`、页面或元素 |
| PR-18 列表、筛选、分页、操作列与弹层结构 | 列表用 `ToneVirtualDataGrid`，筛选/排序/分页优先用其内置能力；操作列由数据表输出，宽度 210px、最多 3 个操作位，动作形态符合直露与“更多”规则；弹层底部用 Tone Dialog 操作区，左取消右确认、右对齐、间距不少于 8px、危险按钮单独分组；存在全局搜索/命令面板时查 `⌘K`/`Ctrl+K`，弹层查 `Esc` 关闭最顶层与区分「移出/删除」 | PT、PW、VG | P2 | `content`、页面或元素 |
| PR-19 固定壳层、卡片字段与钉住列 | `ToneAppShell` 的侧栏、页签栏、页面底部操作栏为 `fixed`/`sticky`，内容区单独滚动；`internal-tabs` / `clean-single` 一级页无主标题、副标题和返回，`cockpit` 有标题头且无顶栏侧栏；卡片无解释 note；一字段一格且无复合表头；`ToneVirtualDataGrid` 首列可钉左、操作列钉右，钉住列带横向阴影 | PT、PW、VG | P2 | `content`、页面或元素 |
| PR-20 可见文案术语一致 | 路由标题、区块标题、表头、按钮、提示、弹窗六类逐项对照 Design 术语表；同物异名、非本行业用语或翻译腔记 P1/P2，必要时标 `needs_upstream_sync` | DW、PW | P1 / P2 | `content`、页面或元素 |

## 视觉盲审与防摇摆契约（唯一权威）

本契约是原型视觉审查看图、拼图取证与迭代停损的唯一权威定义；PR-10 与 `skills/spm-review/SKILL.md` R04 只引用，不复述判据。

1. **① 视觉盲审隔离**：审查者只看截图/拼图与页面目标（意图、约束、任务），不看源码、不看作者自辩或既有评分。图文分离，避免被实现细节和解释带偏。
2. **② 强制输出 `保留：` 亮点**：每轮至少给出一条 `保留：` 清单，写明做得好的选择；修缺陷时不得压平这些亮点。
3. **③ 拼图入口分工**：
   - 首跳页一键验收：`node $BUNDLE/scripts/ts/prototype-verify-all.ts --project-root . --review-pack-dir <dir>`（默认浅色桌面 1 图；需全量时加 `--all-viewports`，产出 4 图与 `sheet` / `sheet_review`、各页 `review_packs`）。
   - 非首跳业务页或局部改动区重拍：在本地预览服务可用后，对目标 Hash 路由运行 `node $BUNDLE/scripts/tone.mjs verify <routeUrl> --out <tmp>/<page> --size desktop --modes light --review-pack --sheet [--selector <sel>]`（默认浅色桌面；显式要求全量时去掉 `--size` / `--modes` 限定）；`--selector` 不与 `--full` / `:full` 混用。
   - 环境变量口径：`api` / `recipe` 查件必须先拷贝 `$BUNDLE/scripts/tone-cache` 到临时目录，同时设置 `TONE_UI_CACHE_DIR=<临时目录>` 与 `TONE_UI_ORIGIN=http://127.0.0.1:1`，绝不直指受保护仓内 `scripts/tone-cache` 写入；`verify` 由 `tone-steps-core.ts` 自动将 `TONE_UI_ORIGIN` 设为本地预览 `baseUrl`（手跑 `tone.mjs verify` 同理）；`audit` 为纯静态只读检查，不传指向仓内缓存的可写 `TONE_UI_CACHE_DIR`。多路由重拍的前提是本地预览服务。
   - `--review-pack-dir` 每次使用全新子目录，脚本不自动清理，审查取证后由调用方删除；复用同一目录即接受同名覆盖与异名旧图残留。
4. **④ 看图抽样口径**：`issues` 非空时逐条看各条 `screenshot`；为空时按页型最多抽看 3 张；拼图可一次覆盖 4 图。
5. **⑤ 防摇摆三条铁律**：只重拍改动区；无新视觉/交互证据不重跑全排列；连续两轮同一区域反复修改即停损，升级给用户（依据：主人 3.5.0 范围工作项 101，已确认）。
6. **⑥ 零通过、零打分**：本契约不产出分数或通过结论；`inspector.score` 只是诊断指标，不作为审查评分或通过依据。
7. **⑦ Tone 隔离盲审包与 UX 走查协议**：
   - **视觉盲审分支**：`stage-verify.ts --stage prototype --review-pack-dir <dir> --format json`（`<dir>` 须位于项目根与 `tone-cache` 之外）直接透出 `stages.prototype.review_pack_dir` 后，运行 `node $BUNDLE/scripts/tone.mjs handoff --to reviewer --mode unscored --review-pack <dir> --json` 封装去源/去理由盲审包。**协议覆写**：仅采信客观视觉/交互缺陷线索；严禁采信或写入 `score`、`pass/patch/redo`、`maxRounds: 2`、`maxBlockers: 5` 及 `.tone/verdict-reviewer.json`，全部问题按 ShitPM 唯一 `.workflow/reviews/prototype-review-N.md` 缺陷表与 `0 P0 / 0 P1` 协议落盘。
   - **UX 交互走查分支（无需 `--review-pack-dir`）**：因 `stage-verify.ts` 退出即关闭临时服务，须先另起本地预览服务保活（如业务项目 `原型工具.bat`「1. 本地预览」），再对存活地址运行 `node $BUNDLE/scripts/tone.mjs handoff --to ux --url <localUrl> --viewport 1440x900 --json`。
   - **`guide` 与 `--role` 隔离锁定位**：`--role` 隔离锁仅属于 `guide critic --role reviewer --offline --json` 与 `guide ux-walkthrough --role ux --offline --json`（漏传触发 `ROLE_ISOLATION_LOCK` exit 2），不属于 `handoff` 参数；`guide` 仅为对应子代理提示词输入，非主会话必跑步骤。
   - **诚实标注与宿主降级底线**：有截图/存活预览且宿主支持隔离子代理 → 必派独立只读子代理；不支持隔离子代理时明示「非隔离复核」并列入报告未覆盖项；无截图或无可用浏览器时明示「视觉未评估 / UX 走查未执行」，严禁把脚本退出 0 或同会话自审伪装为视觉/UX 通过。

**Mark 检查口径**：仅当 `notes.md` 含至少一条有效 `##` 批注条目时，断言 `#proto-mark-root` 存在且可见、开关与气泡可渲染；默认空模板占位 `templates/prototype/mark/notes.md` 仅 5 行无 `##` 条目或移除 `notes.md` 时静默跳过、不误报。`prototype-mark-notes.ts` 的文本抽取存在已知局限：`scanSourceMarks()` 只认旧 `data-pm-mark` / `data-pm-mark-page` 静态数值属性，只按 `routes.*` 文件名查找，假定 `routes = [...]` 位于文件尾，且仅退化匹配扁平对象块；锚点最终以 `PAGE_META.anchors`、`prototype-mark-check.ts` 的 HTML 扫描与实机 Mark 为准。
