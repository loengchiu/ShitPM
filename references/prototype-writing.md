# 原型写作与契约参考

## 目录

- 输入与顺序
- 默认端与模式（浅色桌面优先）
- 双标杆页先行截图定调
- 工程与文件边界
- 页面模块契约
- 路由与壳层
- 路由、页签与离页守卫
- 角色、状态机与动作
- 图表
- DOM 锚点契约
- 通用界面禁则
- 自检与交付
- D-5 边界
- 离线查件与导出清单
- Copy Diet 减法轮与 4 项真交互检查

## 输入与顺序

原型是 Design 的直接下游。开始写页面前，按以下顺序读取：

1. `output/design/设计地图.md`、`output/design/设计集清单.json` 与目标模块的 `模块设计/*.md`，确认页面、字段、状态、角色、动作与数据范围。
2. `output/design/体验指南/DESIGN.md`，它是生成前唯一风格输入：颜色、表面阶梯、字体字号、行高、间距圆角、组件外观、图表色板与局部模式覆写都以它为准。
3. `output/design/体验指南/页面布局方案.md`，它给每页的界面模式、壳层、唯一焦点、动线、非对称配比、表面阶梯、图表策略与信息合并方式。
4. 按任务用 `context-pack.ts --stage prototype` 装载指南。常驻 4 项：`prototype-guidelines-entry`、`prototype-tone-start`、`composition-base`、`tone-zh-habits`（对 `start.md` 的覆写见 `references/guidelines/Guidelines.md`「冲突裁决铁律」第 4 条）。单页任务挂 1 张对应端微卡（按需加 `prototype-design-md-spec`，共 1–2 张）；跨页型工程按需选 2–4 张，单页内四端微卡不叠加；`composition-mobile` 只在明确要求移动端时加。

PRD 只作冲突参考，冲突时以 Design 为准。High-impact 未决事实不能被原型静默拍板。

## 默认端与模式（浅色桌面优先）

默认只写浅色 PC 桌面端：视口按 1440×900 设计与自检，界面使用 `DESIGN.md` 的浅色语义变量，不主动加响应式断点、移动端专属交互或主题切换。

- **移动端**：仅当需求、`DESIGN.md` 或 `页面布局方案.md` 明确要求移动端、小程序或单手场景时，才装载 `composition-mobile`、按 390px 单列实现并自检移动视口（`node $BUNDLE/scripts/ts/prototype-inspect.ts --project-root . --viewport 390x844`）。
- **深色**：仅当明确要求深色主题时，才启用 `.dark` / `data-tone-mode="dark"` 并写深色变量。`cockpit` 驾驶舱页面自带的深色视觉属于页面类型，不视为“深色模式”，按页面类型规范正常实现。
- **验收**：默认只跑浅色桌面视口（`--size desktop --modes light`）；项目、`DESIGN.md` 或 `页面布局方案.md` 声明移动端/深色，或主人明确要求全量时，给 `prototype-verify-all.ts` 加 `--all-viewports`（桌面/移动 × 浅色/深色 4 视口）。

## 双标杆页先行截图定调

有多个页面时，先写两张标杆页并按 `contracts/prototype-review-checklist.md`「视觉盲审与防摇摆契约」走隔离盲审复核（`stage-verify.ts --stage prototype --review-pack-dir`、`handoff --to reviewer --mode unscored`、`handoff --to ux`、`--motion`），之后才批量推进其余页面：

- 有门面页的项目写「1 门面页 + 1 常规页」；无门面页项目用「代表列表页 + 最复杂详情/表单页」替代。
- 盲审只返回纯文字客观缺陷线索与 `保留：` 亮点，不把图片和过程带回主会话。
- 先按线索修正视觉层级、主视觉焦点、信息密度与主操作唯一强调，再铺开其余页面。
- 常规页只在 Design 的 `页面类型` 精确为 `标准台账列表`、`标准详情`、`标准录入表单` 时使用 `src/runtime/tone-page-engine.js`；其余页面按 `expressive` 自由定制，禁止按页面名关键词猜页型。
- 视觉硬门：**双标杆页核心视觉退化（严重留白失衡、层级断裂、组件样式错乱）一律判 P1 阻断；一般观感建议判 P2**，不得以检查脚本退出 0 放行核心视觉退化。

## 工程与文件边界

首次生成直接运行 `node $BUNDLE/scripts/ts/prototype-scaffold.ts --project-root . --write`，由脚手架自动从 `$BUNDLE/templates/prototype/` 初始化并生成 `output/prototype/`；不要在运行脚手架前手工先复制 `templates/prototype/`。工程是零构建、本地离线的 Tone React 原型，不引入外部 CDN、`.jsx` 或第二套组件库。

| 文件 | 职责 |
|---|---|
| `index.html` | 静态入口、`#app` 挂载点、`file://` 中文提示、Tone 运行时分包与 CSS 引用 |
| `tokens.css` | 项目换肤覆写；加载在 `tone-runtime.css` 之后，不复制 Tone 主题源码 |
| `src/app.js` | `mountApp()`、路由容器、角色切换、403/404，唯一输出 `data-page` / `data-primary` / `data-mode` |
| `src/router.js` | `#/path?query`、同路径 query 更新、`setLeaveChecker(fn)`、`beforeunload` 互补、404 |
| `src/role.js` | 角色、菜单可见性、路由访问与 403 视图 |
| `src/workflow.js` | `{ key: { label, states, actions } }` 状态机数据与动作执行 |
| `src/routes.js` | 路由表与 `pages` 页面模块映射 |
| `src/project.config.js` | 项目名、短名、页脚、首页路径、`shellMode`、`primaryButtonColor`、`canvas`（画布预设，默认 `neutral` 纯白，可选 `sand` / `slate` / `paper`）与默认角色 |
| `src/runtime/tone-page-engine.js` | 三类常规页的 Tone 声明式引擎；导出 `mountStandardPage(root, ctx, pageSpec, pageMeta)` 并返回卸载函数 |
| `src/runtime/tone-bridge.js` | 把通知与确认弹窗派发到 `ToneDialog` / `ToneConfirmDialog` |
| `src/pages/home.js` | 极简欢迎占位页，业务项目替换 |
| `src/charts.js` | 离线 ECharts UMD 按需加载、Tone 主题读取、内联 SVG 辅助 |
| `mark/` | 旁挂标注运行时、样式和 `notes.md` |
| `vendor/tone/` | 官方 5 个分包、`tone-runtime.css` 与离线 MiSans 字体；不手改 |
| `原型工具.bat` | 本地预览与 Cloudflare 上传入口 |
| `public/favicon.svg`、`.gitignore` | 页签图标与忽略规则 |

首次生成与后续重编统一运行 `node $BUNDLE/scripts/ts/prototype-scaffold.ts --project-root . --write`；目录非空且存在 `src/routes.js` 但缺少 `src/generated/scaffold-manifest.json` 时停止并请人工确认。`src/generated/**` 可丢弃；`src/pages/**`、`src/routes.js`、`src/role.js`、`src/workflow.js`、`src/project.config.js` 定制层不覆写。交付前 `scaffold-check.ts --project-root . --target prototype` 清零漂移。

不得把 ECharts 默认放进基础模板；只有 BI 或驾驶舱页面需要交互图表时才复制 `templates/prototype-addons/charts/` 中的 `echarts.min.js`、`LICENSE`、`NOTICE` 到 `output/prototype/assets/`。

## 页面模块契约

页面模块位于 `src/pages/`，默认导出或具名导出 `mount(root, ctx)`，并返回清理函数：

```js
export function mount(root, ctx) {
  const reactRoot = ToneCore.mount(root, ToneCore.h(Section, null,
    ToneCore.h(ToneButton, { 'data-operation': '查询', onClick: () => ctx.refresh() }, '查询'),
  ));
  return () => reactRoot.unmount();
}
```

- `root` 是页面正文容器，不是页面根节点。页面根节点的 `data-page`、`data-primary`、`data-mode` 只由 `src/app.js` 输出，页面模块禁止手写。
- `ctx` 提供 `route`、`search`、`role`、`roles`、`navigate(path)`、`setLeaveChecker(fn)`、`notify`、`confirmDialog`、`workflows`、`isActive()`、`getSearch()`、`getRole()` 与 `refresh()`；旧 `openModal` 随 `src/ui/` 退休，弹窗改用 `ToneDialog` / `ToneConfirmDialog`（`confirmDialog` 经 `tone-bridge.js`）。
- 需要随 query 变化更新时导出 `update(root, ctx)`；需要重新显示后调整图表尺寸时导出 `activate(root, ctx)`。
- 页面模块只写业务内容与业务事件，不把整页封装成可复用组件。

## 路由与壳层

`src/routes.js` 的路由条目：

```js
{
  path: '/orders',
  title: '订单审核',
  page: 'orders',
  menu: true,
  module: '订单管理',
  parent: null,
  roles: ['admin'],
  pinned: true,
  mode: 'operate',
  shell: 'internal-tabs'
}
```

- `page` 是 `pages` 映射中的模块名，不使用 JSX 组件。
- `mode` 取 `operate`、`bi`、`cockpit`。
- `shell` 只有 `cockpit` 是独立整屏模式；其余值统一归一到项目级 `shellMode`。`shellMode` 只允许 `internal-tabs` 或 `clean-single`，`primaryButtonColor` 默认 `ink`。
- `menu: true` 的条目出现在导航；`pinned: true` 的条目作为固定首页页签；`path: '*'` 只用于 404 兜底。

一壳两档与驾驶舱：

| 壳层 | 使用场景 | 一级页标题 |
|---|---|---|
| `internal-tabs` | 默认操作型中后台，内部页签 | 禁止主标题、副标题和返回按钮 |
| `clean-single` | 单页任务、无内部页签 | 禁止主标题、副标题和返回按钮 |
| `cockpit` | 态势驾驶舱大屏 | 允许并应提供标题头；不挂 `ToneAppShell`，无顶栏、侧栏与账户菜单 |

一级页标题按 D-4 = A 执行：有侧栏加页签形态一级页不渲染主标题，页面名由侧栏和页签表达；内页一律有标题和返回。`cockpit` 页面根与壳层同时标记 `data-mode="cockpit"`，不通过 CSS 隐藏顶栏伪装。

## 路由、页签与离页守卫

- 同路径 query 变更必须触发页面重渲染或 `update()`；`data-page` 仍只出现一次。
- 页签由壳层负责；旧「最多 8 个页签 + `sessionStorage` 恢复 + 第 9 个淘汰」规则已按 12-16 决议退休，不再写入页面。
- `setLeaveChecker(fn)` 覆盖 Hash 切换、页签切换/关闭、角色切换，并与 `beforeunload` 互补。脏表单存在时，任何离开动作先弹出 `ToneConfirmDialog`。
- 原生 `alert`/`confirm` 禁用；确认框使用 `confirmDialog`，短表单或自定义意见使用 `ToneDialog`。
- 所有业务弹层走 Tone Portal：外层 `[data-tone-portal-layer="true"]`，角色为 `dialog` 或 `alertdialog`。不写原生 `<dialog>` 结构，也不依赖 `[data-dialog-title]`、`[data-dialog-close]`、`[data-dialog-footer]` 这类旧属性。

## 角色、状态机与动作

- `src/role.js` 的 `ROLES` 来自 Design。无权限菜单和按钮直接隐藏，不渲染禁用态。
- 角色切换后菜单、按钮、页签与数据范围联动刷新；切换即清除当前角色无权限的页签与路由。直达受限路由显示 `[data-result="403"]`；未知路由显示 `[data-result="404"]`。
- 403/404 结果页用 React 挂载 `ToneEmptyState`，结果宿主保留 `data-result`，不用 `innerHTML` 注入 HTML 字符串。
- `src/workflow.js` 的数据形状固定为 `{ key: { label, states, actions } }`。`states` 的键复用 Design 英文状态键，`actions[].label` 复用 Design 动作名。
- 流转动作通过 `runAction()` 执行：`confirm !== false` 时调用 `ToneConfirmDialog`；`confirm: false` 表示自定义弹窗接管确认，避免双确认；成功后调用 `notify(action.successMessage, 'success')`。
- 通用界面动作（查询、重置、返回、取消、保存、查看、新建、编辑、导出）不属于状态机动作。

## 图表

- 迷你趋势、进度、徽标与轻量指示使用 `src/charts.js` 的零依赖内联 SVG 辅助，如 `sparkline()`、`progressBar()`、`progressRing()`。
- BI 与驾驶舱交互图使用本地离线 ECharts UMD 单文件：

```text
templates/prototype-addons/charts/echarts.min.js
  -> output/prototype/assets/echarts.min.js
```

- `src/charts.js` 用 `new URL('../assets/echarts.min.js', import.meta.url)` 创建 `<script>`，返回同一个幂等 Promise 缓存，`onload` 后读 `globalThis.echarts`。
- 禁止 `import * as echarts from './assets/echarts.min.js'`、重复注入脚本、外部 CDN 或 `echarts.esm.min.mjs` 路线。
- 图表主题必须读取页面根节点的 `getComputedStyle`：`--tone-chart-1..8`、`--tone-ink*`、`--tone-bg*`、`--tone-border*`、`--tone-font-sans`；`[data-mode="cockpit"]` 自动读深色覆写值。每个图给 `ariaLabel`。
- 无图表项目不复制 ECharts；基础模板不默认携带图表运行库。

## DOM 锚点契约（执行细则）

短规则唯一单源见 `references/guidelines/Guidelines.md`（`prototype-core-rules`）；本节仅补代码级落地细则：

- `data-field` 仅挂非交互 `div` / `span` 外层（`ToneSelect`、`ToneDatePicker`、`ToneSwitch`、`ToneRadioGroup`、`ToneSlider` 五类输入不转发 `...rest`），原生 `<label for>` 与内部控件用 `id` 关联。
- `data-operation` 值为 Design 操作名，UI 级按钮（页签、导航、角色切换、弹层关闭、确认框按钮）标 `data-ignore-anchor="true"` 跳过 Mark 匹配；非激活页用 `data-page-inactive`。
- 同一 `[data-mark-scope]` 内同类交互锚点及 `<th>`/`<dt>` 表头不重复；跨区块允许重名，由 Mark 第 4 段消歧；表格体 `<td>` 与行内操作允许循环重复。

## 通用界面禁则（执行细则）

短规则唯一单源见 `references/guidelines/tone-zh-habits.md`（含字体、数字、文案、弹层与确认口径）；本节仅补组件级约束：

- 列表用 `ToneVirtualDataGrid`（禁恢复 `filterPanel()` / `bindFilterPanel()`）；操作列宽 210px、最多 3 个操作位（≤3 全部直露，>3 前 2 个 + “更多”）。
- 卡片头禁 `.biz-card-note`、`data-card-note`、`.section-note`；表头/字段名禁止复合命名；分页只显示“共 N 条”，不放“当前可见 X 张”。
- 弹层底部用 `ToneDialog` 自带操作区（右对齐、间距 ≥8px、危险动作单独分组）；关键交互须守 `tone-zh-habits.md` / `PR-18` 口径：左取消右确认、高风险不可逆操作默认焦点在取消、`Esc` 关闭最顶层、区分「移出/删除」、轻量可逆操作 Toast 撤销 vs 高风险不可逆二次确认。

## 自检与交付

一键只读验收（唯一权威验收入口）：`node $BUNDLE/scripts/ts/prototype-verify-all.ts --project-root .`（或经统一入口 `node $BUNDLE/scripts/ts/stage-verify.ts --stage prototype --project-root . [--module <模块名>]`），单次起服串跑官方 audit / verify、ShitPM 静态审计、浏览器巡检、一致性、脚手架与条件 Mark 检查（7 合 1）；无 Design 时加 `--prototype-only`，多状态详情加 `--extra-routes`，多模块存量项目按模块收敛老债加 `--module <模块名>`；视觉盲审/UX/动效协议见 `contracts/prototype-review-checklist.md`「视觉盲审与防摇摆契约」（`--review-pack-dir`、`handoff --to reviewer --mode unscored`、`handoff --to ux`、`--motion`）。脚本退出 `0` 不等于业务语义或审美通过。以下为分项与人工复核：

1. 双击 `output/prototype/原型工具.bat`，选择 `1. 本地预览`。不能直接双击 `index.html`，浏览器会拦截本地 ES 模块；模板会显示中文引导。
2. 遍历全部路由、全部角色、角色切换后的可见范围、关键弹层与折叠态；console 零 error，1440×900 无横向溢出。
3. 在业务项目根目录运行官方脚本（`$BUNDLE` 指 ShitPM 安装目录）：`node $BUNDLE/scripts/tone.mjs audit <项目自有文件或目录...>` 为纯静态只读检查，不传指向仓内缓存的可写 `TONE_UI_CACHE_DIR`，只传项目自有文件、排除 `vendor/tone/`（上游 `tone-runtime.css` 自带 1 条 TONE-003，保持原样不改并单列）；`node $BUNDLE/scripts/tone.mjs verify <本地预览URL> --size desktop --modes light` 传支持 `.md` MIME 且缺失 `/mark/notes.md` 返回 `204` 的本地预览地址（可用 `原型工具.bat` 的 `1. 本地预览`），`TONE_UI_ORIGIN` 设为本地预览 `baseUrl`（`tone-steps-core.ts` 自动设置，手跑同理），不传目录以免上游静态表缺 `.md` 产生假 `404`；默认只验浅色桌面；项目、`DESIGN.md` 或 `页面布局方案.md` 声明移动端/深色，或主人明确要求全量时才去掉限定跑 4 视口。`api` / `recipe` 查件须拷贝 `$BUNDLE/scripts/tone-cache` 到临时目录并同设 `TONE_UI_CACHE_DIR=<tmp>` 与 `TONE_UI_ORIGIN=http://127.0.0.1:1`，绝不写入仓内缓存。视觉与组件结构问题以官方结果为准。
4. 运行 `node $BUNDLE/scripts/ts/spm-prototype-audit.ts --project-root .` 检查 ShitPM 10 条静态规则（`SPM-RAW-001`～`SPM-JSX-001`、`SPM-FAKE-TONE-001`、`SPM-MOBILE-BASE-001`，覆盖 `src/pages/**`、`src/lib/**`、`src/styles/**` 及 `src/**/*.css`；0 文件 fail-closed 退出 `2`；含移动端路由/组件时须在 `index.html` 按需引入 `vendor/tone/tone-mobile.js`），再运行 `node $BUNDLE/scripts/ts/prototype-consistency-check.ts --project-root .` 与 `node $BUNDLE/scripts/ts/prototype-inspect.ts --project-root .`（检查 ShitPM 4 项运行时底线：路由与角色切换、403/404 结果页、控制台/外链/溢出、Portal 弹层与 Mark；详情页缺参/空态须使用 `data-result="empty"` 或 `data-result="param-missing"` 而非 `data-result="403"`，可选在路由声明 `inspectPath`/`sampleQuery` 供巡检直达）；脚本退出 `0` 不等于业务语义或审美通过。
5. 用 `design-set.ts record-inputs --artifact prototype` 登记业务输入（仅既有 `.workflow/status.json` 存在时按兼容更新 `current_stage=prototype`；除 `--artifact` 外还须补齐必填参数 `--project-root --target-id --target-name --output-path --output-locator --inputs`，详见 `design-set.ts record-inputs --help`）。

## D-5 边界

检测到旧 `routes.jsx` 与 `vendor/runtime.js` 时，按 2.1.x 旧模板项目处理，提示人工决定迁移或沿用旧版本分支；不在新工程内同时维护 React 与原生双栈。

## 离线查件与导出清单

写自由页前查组件 API、Recipe 与规则时，默认直接只读 `$BUNDLE/scripts/tone-cache/`（`$BUNDLE` 指 ShitPM 安装目录）：`api/<slug>.md`（Props、最小用法与护栏）、`recipes/{index,settings,dashboard,list-detail,auth,modal-form,landing}.md`、`rules/{color,typography,layout,copy,motion,a11y}.md` 与 `start.md`。已入仓的是 6 份 recipe 引用的全部组件与高频组件（含 `icons`），另含 8 张高频 B 端模式卡：`api/{master-detail,property-inspector,permission-matrix,activity-feed,notification-center,kanban-board,filter-bar,shortcut-sheet}.md`；直接读文件即可，离线不联网。

只有需要用 `tone.mjs api/recipe` 命令取文档时，才把 `$BUNDLE/scripts/tone-cache/` 拷贝到临时目录，并同时设置两个环境变量后再调用：

- `TONE_UI_CACHE_DIR=<临时目录>`：命令只读写临时副本；
- `TONE_UI_ORIGIN=http://127.0.0.1:1`：不可达地址，确保只命中离线缓存、不发外网请求。

不设这两个变量、直接对仓内缓存调用，命令会回写 `state.json` 并可能联网，弄脏仓库缓存。

### 5 个 vendor 包与导出分类

`templates/prototype/vendor/tone/` 提供 5 个官方分包：`tone-core.js`、`tone-workbench.js`、`tone-dashboard.js`、`tone-mobile.js`、`tone-portal.js`。导出分两类：

① **Tone 官方组件**：以 `scripts/tone-cache/slug-index.json` 为唯一导出索引，Props 与用法查 `api/<slug>.md`（如 `ToneButton` 查 `api/button.md`、`ToneKpiCard` 查 `api/kpi-card.md`）。

② **ShitPM 底座与壳层封装（8 个，直接看签名，不走 `tone.mjs api`）**：

| 导出 | 一行签名 | 来源 |
|---|---|---|
| `ToneWorkbenchShell` | `ToneWorkbenchShell(props: ToneWorkbenchShellProps): React.ReactElement` | `spm-shell.tsx` |
| `applyToneProjectConfig` | `applyToneProjectConfig(config?: ToneProjectConfig): ToneProjectConfig` | `spm-shell.tsx` |
| `getPrimaryButtonVariant` | `getPrimaryButtonVariant(config?: ToneProjectConfig): "primary" \| "accent"` | `spm-shell.tsx` |
| `spmAttrs` | `spmAttrs(id?: string, role?: string, state?: string): Record<string, string>` | `spm-shell.tsx` |
| `ToneCore.h` | `h(type, props?, ...children): React.ReactElement` | `tone-core` |
| `ToneCore.mount` | `mount(container: string \| HTMLElement, element: React.ReactNode): Root` | `tone-core` |
| `ToneCore.ToneTheme` | 主题控制器命名空间（如 `applyToneTheme`） | `tone-core` |
| `ToneCore.ToneDomState` | DOM 状态命名空间 | `tone-core` |

这 8 个是 ShitPM 自己的底座与壳层封装，不在 `slug-index.json` 的 Tone 官方导出里，不要用 `tone.mjs api` 查。

**meta 口径**：5 个入口各自带独立 `meta`（如 core 的 `meta.reactVersion` / `meta.bundle`、workbench 的 `meta.reactShared`），这是分包元数据，单独标注，不计入上述 8 个查件导出。

## Copy Diet 减法轮与 4 项真交互检查

写完一页后单独执行本节，不边写边查。Copy Diet 与真实数据引用官方 `TONE-009` / `TONE-010` / `TONE-013`（见 `rules/{copy,typography}.md`），状态点与粉彩状态胶囊引用 `TONE-024` 与运行时 `TONE-VIS-STATUS-SLOP`；本节只写 ShitPM 侧的执行顺序与官方未覆盖的 4 项真交互。

### Copy Diet 减法轮（写完立即做一轮）

1. 删废话副标题与说明条：卡片头、区块标题下没有新信息的说明文字、重复页面名的副标题、`text-xs` 灰色提示。
2. 删占位假数据：`Acme`、`张三`、`1,000`、`+10%`、`2h ago`、`user@example.com`；换成非整数指标、混合时间戳与同一虚构业务世界的连贯数据。
3. 删无语义彩色状态点：彩色小圆点、脉动指示点、粉彩状态胶囊；常规状态用单色墨阶 + 1.5px 线性图标或 `ToneBadge`，颜色只留给异常。

### 4 项真交互检查（逐项过，不留到送审）

1. **保存后刷新保留**：零构建静态原型用 `localStorage`（跨刷新、重开保留）或 `sessionStorage`（仅当前页签）持久化，键统一 `prototype-<页面或功能>-<字段>`；必须提供重置入口（`?reset=1` 或设置页「重置本地数据」按钮，清除全部 `prototype-` 前缀键），跨页同步时监听 `storage` 事件刷新内存状态：

   ```js
   const KEY = 'prototype-orders-filters';
   const load = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? seedFilters;
   const save = (v) => localStorage.setItem(KEY, JSON.stringify(v));
   addEventListener('storage', (e) => { if (e.key === KEY) state = load(); });
   if (new URLSearchParams(location.search).get('reset') === '1') {
     Object.keys(localStorage).filter((k) => k.startsWith('prototype-')).forEach((k) => localStorage.removeItem(k));
   }
   ```

2. **Toast 不遮底部主操作**：触发 `ToneToaster` 后，点击页面最底部或右下角的主操作按钮，确认提示层不遮挡、不拦截点击。
3. **编辑回填与同步**：从列表主入口打开已有记录，字段回填最新值；提交后列表、详情与汇总同步更新，不留旧值。
4. **失败保留输入**：制造一次校验失败或提交失败，确认行内错误可见、用户输入不丢、重试不产生重复数据。

无浏览器验证时在交付中如实写「交互未经浏览器验证」，不宣称通过。

<!-- context:prototype-writing-spec:start -->
## 写作执行细则

### 页面前置

- 按任务运行 `context-pack.ts --stage prototype --pass writing [--card ...] --dry-run`（单页挂 1 张对应端微卡，可加 `prototype-design-md-spec`；跨页型选 2–4 张、四端不叠）；验收与 Review 用 `--pass review`。
- 查件见「离线查件与导出清单」；`tone.mjs api/recipe` 须先拷缓存到临时目录并设 `TONE_UI_CACHE_DIR` 与 `TONE_UI_ORIGIN=http://127.0.0.1:1`。
- 业务页写 `src/pages/<页面名>.js`，并在 `src/routes.js` 登记。

### 视觉定调

- 双标杆截图交独立看图短会话复核，只收纯文字修改建议；先核查视觉层级、主视觉焦点、信息密度与主操作唯一强调，明显退化先收口再批量推进。
- `页面类型` 精确为 `标准台账列表`、`标准详情`、`标准录入表单` 时用 `src/runtime/tone-page-engine.js` 与 `.spec.js`；未声明、空值、旧自由词或 BI/驾驶舱/左树右表一律 `expressive` 并读 `.meta.js`，不按页面名猜。

### 写作

- 按 `页面布局方案.md` 定分区、唯一焦点与动线；可见文案、壳层（`internal-tabs` / `clean-single` / `cockpit`）、三种界面模式、脏表单 `ctx.setLeaveChecker(fn)` 三入口确认、角色切换与路由门禁、403/404、`workflow.js` 与 `runAction()` 一并落实；业务按钮必须有可观察结果。
- 文案禁则见本文「通用界面禁则」，例外写入 `页面布局方案.md`；三场景规则见 `references/prototype-page-types.md`。
- 写完立即过「Copy Diet 减法轮与 4 项真交互检查」：先做一轮减法，再逐项验证保存刷新保留、Toast 不遮主操作、编辑回填同步、失败保留输入。

### 验收

- 一键只读验收见本文「自检与交付」（`stage-verify.ts --stage prototype --project-root .`，盲审/UX/`--motion` 见 `contracts/prototype-review-checklist.md`）；exit 0 不等于语义或审美通过。
<!-- context:prototype-writing-spec:end -->
