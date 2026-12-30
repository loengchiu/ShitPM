# Prototype Mark 旁挂标注

## 目录

- 文件与运行方式
- Tone 模板适配
- notes.md 格式
- 锚点与同名消歧
- 双态交付
- 运行时行为
- 文本抽取与重跑合并
- 验收清单

Mark 只改 `output/prototype/mark/notes.md`，不改页面源码、Design、PRD、`index.html` 或 `mark/mark.js`。页面源码中的业务锚点是标注挂载的唯一依据。

## 文件与运行方式

| 文件 | 作用 |
|---|---|
| `templates/prototype/mark/mark.js` | 旁挂运行时，读取 `notes.md`、匹配 DOM、绘制角标与备注面板 |
| `templates/prototype/mark/mark.css` | 角标、浮窗、索引面板样式，全部读 `--tone-*` 变量 |
| `templates/prototype/mark/notes.md` | 标注正文唯一文件 |
| `templates/prototype/index.html` | 尾部加载 `mark/mark.css` 与 `mark/mark.js` |

页面通过 `原型工具.bat` 的本地 HTTP 服务打开。直接 `file://` 打开会显示中文提示，Mark 也不能正常拉取 `notes.md`。

## Tone 模板适配

Mark 运行时必须保持以下适配：

1. 页面名从 `#app [data-page]` 读取；不得硬依赖 `#root`。Mark 根统一 `#proto-mark-root`。
2. `input` 锚点优先匹配：

```text
[data-field-kind="input"][data-field],
input[data-field], select[data-field], textarea[data-field],
label [data-field]
```

并排除 `th`、`td`。`ToneSelect`、`ToneDatePicker`、`ToneSwitch`、`ToneRadioGroup`、`ToneSlider` 不转发 `...rest`，字段锚点由外层 `div` / `span` 承载；`field` 兜底排除 `input`、`select`、`textarea`、`[data-field-kind="input"]`，避免把表单控件误挂成展示字段。

3. `overlayRoots()`、`isRectBadgeable()`、`narrowScopes()` 都要识别 Tone Portal 的 `[data-tone-portal-layer="true"]` 及其中的 `[role="dialog"]` / `[role="alertdialog"]`；弹层打开时只在可见弹层内匹配，遮罩下的页面角标隐藏。裁剪父容器为 `table, [data-tone-virtual-grid], [data-tone-portal-layer], [role="dialog"], [role="alertdialog"]`。
4. `MutationObserver` 的 `attributeFilter` 必须包含 `style`、`class`、`data-page`、`hidden`、`data-mark-scope`、`data-spm-state`，覆盖页签显隐、Portal 弹层开合、动态流转按钮与区块重排。

`mark.css` 不写死纸色和主色，统一读 `--tone-*` 与 `--tone-font-sans`；浅色中后台和深色驾驶舱都能保持角标、浮窗与索引面板清晰可读。

## notes.md 格式

```md
<!-- 备注文字都在这个文件里改，保存后刷新原型即见。
     格式：# 页面名 / ## 编号 控件名 锚点 [区块或弹窗名] / ### 类别 / - 一条内容 -->

# 订单审核工作台

## 1 订单编号 input 筛选条件

### 校验
- 订单编号只允许输入 8 位数字；不足 8 位时不发起查询并提示「请输入完整订单编号」。

## 2 审核通过 action 审核弹窗

### 权限
- 普通操作员可见；非「待审核」状态不渲染该按钮。

### 结果
- 成功后订单状态改为「已通过」，列表当前行同步更新并显示成功提示。

## 3 订单审核工作台 page

### 口径
- 默认按提交时间倒序，每页 20 条；切换页签保留筛选条件。
```

字段约束：

- `# 页面名` 与路由 `title`、页面根节点 `[data-page]` 逐字一致。正常页面由 `src/app.js` 从 `route.title` 写入 `[data-page]`；只读校验器核对 `routes.js` 标题与写入机制，页面根节点值由运行时保证。
- `## 编号 控件名 锚点 [区块或弹窗名]`：编号全局唯一；控件名与 `data-field`、`data-operation` 或页面名一致；锚点只取 `field`、`input`、`action`、`page`。
- `### 类别` 只取 `口径`、`权限`、`流转`、`校验`、`结果`，按此顺序排列，无内容不写。
- 每条 `- ` 必须可转成测试断言，写明确数值、阈值、状态、枚举或条件—结果对。
- 不写画面一眼可见的布局与文案、通用交互常识、背景介绍、版本沿革和重复验收句。

## 锚点与同名消歧

Mark 按“页面名 + 控件名 + 锚点 + 可选第 4 段”匹配：

- `field`：`th [data-field]` → `dt/dd` 字段 → `td [data-field]` → 非表单控件的 `[data-field]`。
- `input`：`[data-field-kind="input"][data-field]`、原生 `input/select/textarea[data-field]`、`label [data-field]`，排除表格单元。
- `action`：`[data-operation]`，排除 `[data-ignore-anchor="true"]`。
- `page`：按页面名归入左下角面板顶部，不出角标。

同页同 `(控件名, 锚点)` 出现在不同区块或弹窗时，在标题末尾加第 4 段，值与 `[data-mark-scope]` 完全一致。默认三段；没有碰撞不加第 4 段。跨区块允许同名，同一 `[data-mark-scope]` 内不允许同类交互锚点或表头锚点重复。

## 双态交付

### 评审版：无标注

1. 确认 `output/prototype/mark/notes.md` 不存在。
2. 通过 `原型工具.bat` 本地预览，确认页面无角标、无备注面板、console 零 error。
3. 上传 Cloudflare 评审地址。

### 交付版：有标注

1. 生成并补全 `output/prototype/mark/notes.md`。
2. 刷新本地预览，确认输入控件、弹层、同名控件第 4 段、隐藏/展示标签都正常。
3. 上传同一 Cloudflare 项目覆写评审版。

同一个工程与同一个地址承载两态，不复制两份代码。上传前 `原型工具.bat` 的 `robocopy /XF` 排除 `README.md`、`wrangler.toml`、`notes.todo.md` 等工具文件。

## 运行时行为

- 启动时 `fetch('./mark/notes.md', { cache: 'no-store' })`；请求失败、HTTP 404/403、`text/html` 或 HTML 正文时静默退出，不报错。
- 仅当 `notes.md` 含至少一条有效 `##` 批注条目时，才默认显示单态「需求批注」开关并挂载 `#proto-mark-root`；默认空模板占位 `templates/prototype/mark/notes.md` 仅 5 行且无 `##` 条目，或移除 `notes.md` 时静默不挂载、不误报。
- 面板先显示解析异常，再显示页面级条目，最后显示控件条目。
- 面板标题右侧提供“隐藏标签/展示标签”；隐藏时只隐藏角标并关闭当前浮窗与高亮框，面板仍可读。
- 弹层打开时只显示弹层内部控件角标；未打开弹层里的条目仍在面板中可读。
- 角标 `fixed` 定位，不修改目标元素 DOM；层级沿用 Tone 语义 `z-index` token，按 `mark.css` 实际映射为 `--tone-z-tooltip`（80）标注根层、`--tone-z-popover`（60）浮窗、`--tone-z-dock`（40）索引面板、`--tone-z-sticky`（20）角标、`--tone-z-base`（0）高亮框（Tone 的 40 档 token 是 `--tone-z-dock`，不使用不存在的 `--tone-z-dropdown`）。
- 本地 `localhost`/`127.0.0.1` 或 `?mark=1` 才输出未命中控件告警；公开域名静默。

## 文本抽取与重跑合并

`prototype-mark-notes.ts` 从 Design 机械抽取备注。源码参考扫描由 `scanSourceMarks()` 承担，使用时必须知道：只认旧 `data-pm-mark` / `data-pm-mark-page` 静态数值属性；只按 `routes.*` 文件名查找；假定 `routes = [...]` 位于文件尾；仅退化匹配扁平对象块。测试用临时目录构造 `src/routes.js`。文本抽取不能作为唯一事实来源，锚点以 `.spec.js` / `.meta.js` 的 `PAGE_META.anchors`、`prototype-mark-check.ts` 的 HTML 扫描与实机 Mark 为准。

`--write` 按 `(页面, 控件名, 锚点, 区块)` 键控合并既有 `notes.md`，不整文件覆写：

- 同键且 Design 派生正文一致：整条保留旧正文与编号。
- 同键但正文不一致：保留旧正文与编号，stdout 告警，并在 `notes.todo.md` 的「待人工合并的备注条目」列出旧/新差异。
- 旧三段键被同名同锚点的四段键承接：自动迁移编号，不重复保留旧三段条目。多个四段候选按区块名最长公共子串相似度排序；旧条目无区块时该值恒为 0，再比正文相似度，仍并列按 Design 出现顺序，承接依据写进待办并告警。
- 本次未命中的旧条目原样保留并告警；确认不需要后手动删除，或加 `--overwrite-reset`。

导出模板按同模块操作表三档匹配：① 操作名去掉动词前缀后与模板名完全相同；② 操作名与模板名互相包含；③ 成功结果或数据与状态变化提到模板名。只在第一个有候选的层级取唯一解，多于一个即歧义。0 命中或歧义都不猜挂点，写进 `notes.todo.md` 的「未匹配或歧义导出模板」。

`--overwrite-reset` 忽略既有 `notes.md` 全量重建，会丢弃所有人工修订、保留条目与稳定编号，只在确认旧备注不需要时使用。

## 验收清单

- 原生 `<input>` 有角标且不误挂到表头。
- Portal 弹层打开后页面角标隐藏、弹层角标出现，关闭后恢复。
- 同页跨区块同名控件按第 4 段准确消歧。
- `notes.md` 含有效 `##` 条目时显示标注；默认空模板占位或移除文件时静默无角标。
- “隐藏标签/展示标签”三态可切换。
- 浅色页面与深色驾驶舱角标、浮窗、面板均可读。

<!-- context:prototype-mark-spec:start -->
## 执行细则

- 前置：确认源码、Design 可读；`mark/mark.js` 与 `mark.css` 就位并在页面尾部引入，按「Tone 模板适配」完成适配并带“隐藏标签/展示标签”开关；缺失时从 `$BUNDLE/templates/prototype/mark/` 同步，不改业务源码。
- 仅当 `notes.md` 含有效 `##` 条目时才默认显示 `#proto-mark-root`。
- 先运行 `node $BUNDLE/scripts/ts/prototype-mark-notes.ts . --write` 做机械抽取，再只补规则正文公式、按状态分角色的权限矩阵与页面取舍，不回写已过滤噪音。
- 核对四级标题与 `口径 → 权限 → 流转 → 校验 → 结果` 顺序；`# 页面名` 与 `routes.js` 的 `title`、`[data-page]` 逐字一致；控件名与锚点一致且不加解释括号；同页同 `(控件名, 锚点)` 碰撞时标题末加第 4 段（值与 `[data-mark-scope]` 相同），否则保持三段。
- 按五类逐控件落笔。本地预览验证角标、Portal 弹层作用域、第 4 段消歧、点击 / `×` / `Esc` / 虚线高亮、单/多类别 tab、面板可读、隐藏标签只隐角标且面板可读、移走 `mark/notes.md` 零角标零报错、手改保存即见。
- 两版同地址交付：评审版移走 `notes.md`，交付版放回；上传时排除工具文件。
<!-- context:prototype-mark-spec:end -->
