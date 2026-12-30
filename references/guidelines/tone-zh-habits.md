<!-- context:tone-zh-habits:start -->
# Tone 中文界面习惯

- 字体只用 Tone CJK Sans（MiSans）与 `--tone-font-sans`；字号从 Tone 字阶取值，中文标题行高 1.3–1.4，正文 1.7–1.8，禁负字距。
- 字重只用 400 / 500 / 600 三档；最小字号 12px，不写 12px 长段落，不用微型大写眉标。
- 数字用同一字体族并开 `tabular-nums`；金额与指标右对齐；负数用真减号 `−`；空值统一 `—`，不写 `N/A`、`null`、`--`。
- 中文句子用全角标点，英文与代码用半角；中西文间距交给 `text-autospace`，不手插空格。
- 图标用数字像素（如 `16`），按钮与控件用 `xs|sm|md|lg`；导航项不叠两个以上图标，不输出业务锚点。
- 表格：表头不折行，数值列右对齐，短值不折行，长文本截断并给全文入口；操作列由 `ToneVirtualDataGrid` 给出，宽度 210px。
- 图表只读 `--tone-chart-1..8`、`--tone-font-sans`、`--tone-ink*`、`--tone-border*`、`--tone-bg*`；图形要给 `ariaLabel`，不在页面另起一套色板。
- 文案先说动作与结果，标题自明不加解释副标题；按钮写「动词 + 对象」，禁孤立「提交/确认/确定」与 `01 ·` 眉标；图标已自明不复述文字并留 `aria-label`；默认项静默生效，首屏不塞“已自动匹配…”提示条或低频参数。
- 存在全局搜索/命令面板时支持 `⌘K`/`Ctrl+K`；所有弹层支持 `Esc` 关闭最顶层；确认弹层左取消右确认，区分「移出/删除」。状态机流转动作沿 `workflow.js` `runAction()` 契约确认；其余单条无财务/权限副作用的轻量可逆操作直接执行 + Toast 撤销，高风险不可逆破坏操作二次确认且默认焦点在取消（高风险按 `页面布局方案.md` 选档须输入目标名称核对）。
- 带 Tab/筛选/折叠区的容器顶对齐禁垂直居中；按钮加载锁宽；保留 `:focus-visible`/`.tone-focus` 焦点框与 AA 对比度（正文 ≥4.5:1、控件边框 ≥3.0:1，豁免禁用态）。
- 输入框回车先判输入法组合态（`isComposing`），中文选词不得误提交。
- 含移动端页面时须在 `index.html` 按需引入 `vendor/tone/tone-mobile.js` 并优先使用 `ToneMobile.*` 组件（如 `ToneBottomTabBar`、`ToneMobileHeader`、`ToneActionSheet`），禁止用原生 `<button>` / `<input>` 手搓底部栏或列表项。
- 详情页缺参或记录不存在时使用 `data-result="empty"` 或 `data-result="param-missing"`，不得伪造 `data-result="403"`（`403` 仅限角色越权拦截）。
<!-- context:tone-zh-habits:end -->
