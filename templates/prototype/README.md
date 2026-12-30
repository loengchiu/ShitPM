# Tone 零构建原型模板

这是 `spm-build`（Prototype 模式）的默认工程模板。页面用浏览器 ES 模块加载，Tone 组件与样式由 `vendor/tone/` 的预编译产物提供，不需要 Node 构建或 `node_modules`。

首次生成不要手工复制本目录：在业务项目根目录运行 `node $BUNDLE/scripts/ts/prototype-scaffold.ts --project-root . --write`（`$BUNDLE` 为 ShitPM 安装目录），由脚手架自动从 `$BUNDLE/templates/prototype/` 初始化并生成 `output/prototype/`。目录非空且存在 `src/routes.js` 但缺少 `src/generated/scaffold-manifest.json` 时脚手架停止，请人工确认。

## 目录

| 路径 | 作用 |
|---|---|
| `index.html` | 静态入口、`#app` 挂载点、`file://` 提示；依次加载本地 MiSans 字体、Tone 运行时 CSS、项目覆写与 Mark 样式 |
| `vendor/tone/` | Tone 5 个分包、运行时 CSS、MiSans 离线字体与 `source-manifest.json`；由 `tools/tone-pack-builder` 重编 |
| `tokens.css` | 只保留项目覆写；`[data-mode="cockpit"]` 覆写 `--tone-*` 深色语义 |
| `src/app.js` | 应用入口：`ToneCore.mount` 挂载 `ToneWorkbenchShell`、会话内页签列表（不写 `sessionStorage`、无 8 页签上限与第 9 个淘汰）、角色切换、离页守卫与 React 卸载 |
| `src/runtime/tone-page-engine.js` | 标准页引擎：只服务 `standard_ledger` / `standard_detail` / `standard_form`，导出 `mountStandardPage(root, ctx, pageSpec, pageMeta)` |
| `src/runtime/tone-bridge.js` | 页面与宿主之间的通知、确认弹窗桥接 |
| `src/router.js` | `#/path?query` 解析、同路径 query 更新、`setLeaveChecker(fn)` |
| `src/role.js` | 角色配置、菜单与路由权限 |
| `src/workflow.js` | `{ key: { label, states, actions } }` 状态机数据与动作执行 |
| `src/routes.js` | 路由表与 `pages` 页面模块映射 |
| `src/project.config.js` | 项目名、页脚、首页路径、`shellMode`、`primaryButtonColor`、`canvas`（画布预设，默认 `neutral` 纯白，可选 `sand` / `slate` / `paper`）与角色 |
| `src/pages/home.js` | 用 `ToneCore.h` 和 Tone 组件的示例页，业务项目替换 |
| `src/charts.js` | 按需离线 ECharts UMD 加载、读取 `--tone-*` 主题变量、内联 SVG 辅助 |
| `mark/` | 旁挂需求批注运行时、样式与空 `notes.md` |
| `原型工具.bat` | 本地预览与 Cloudflare 上传入口 |
| `public/favicon.svg` | 浏览器页签图标 |
| `.gitignore` | 本地预览与上传临时目录忽略规则 |

## 页面模块写法

页面模块用 `ToneCore.h` 创建 React 元素，导出 `mount(root, ctx)` 并返回卸载函数：

```js
const Tone = Object.assign({}, window.ToneCore, window.ToneWorkbench);
const h = Tone.h;

export function mount(root, ctx) {
  const reactRoot = Tone.mount(
    root,
    h(Tone.ToneCard, null, h(Tone.ToneCardContent, null, "业务内容"))
  );
  return () => reactRoot.unmount();
}
```

## Tone 契约

本模板遵循 ShitPM 唯一权威规则，以下仅作上手入口（不重复维护短规则副本）：

- 常驻硬边界、默认浅色 PC 端、锚点、弹层、壳层与中文界面习惯：见 `$BUNDLE/references/guidelines/Guidelines.md`（`prototype-core-rules`）与 `$BUNDLE/references/guidelines/tone-zh-habits.md`。
- 页面契约、列表/操作列、离线查件与 7 合 1 验收细则：见 `$BUNDLE/references/prototype-writing.md`。

## 深色驾驶舱

`app.js` 在驾驶舱路由给页面根与 `html` 同时设置 `data-mode="cockpit"`，`tokens.css` 因此能覆写 Tone 语义变量，并让挂在 `body` 下的 Portal 弹层继承深色。
