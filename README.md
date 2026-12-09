# @transo/transo-markdown-editor

为 DeepSeek Harness (DSH) 打造的**独立右侧栏 Markdown 专属编辑插件**（纯插件实现，零上游内核改动）。

## 核心特性

- **左侧主会话 + 右侧专属 Markdown 编辑区**：通过 DSH 原生右侧边栏 Tab（`sidebarRightTabs`）与会话顶栏一键入口（`Markdown` 按钮）打开，不抢占、不冲突原生文档预览，原生 DSH 与 Transo DSH 均可直接落盘保存，告别“编辑副本”与保存闪动。
- **完整 Tiptap 富文本编辑**：内置 GFM 表格（含横向滚动与对齐）、KaTeX 行内与块级数学公式（支持点击公式直接编辑 LaTeX，不误伤 `$100` 等货币文本）、任务列表、高亮、上下标（`<sub>`/`<sup>` 无损往返）、代码块、本地相对路径图片渲染。
- **选中文本悬浮框 → 原生引用代入主会话**：在编辑器中选中任意段落或句子，自动弹出悬浮小框（显示文件名、行号区间、字数与快捷指令芯片），可补充修改意见并点击「引用到对话」，以 DSH 原生 Quote 芯片形式代入左侧主会话输入框，确认后再点击发送。
- **零闪动双向同步**：
  - 本地编辑防抖自动保存（支持 `⌘S` / `Ctrl+S` 立即保存）并携带内容版本校验；
  - 插件 Host 侧内置自写回声抑制（Self-Write Echo Suppression），保存绝不触发重载闪动；
  - 当左侧 AI 助手修改磁盘上的 `.md` 文件时，通过 SSE 实时无感原地刷新编辑器内容（如有未保存本地编辑则弹出冲突提示条，避免覆盖）。

## 本地独立预览（Playground）

无需启动完整 DSH，即可在浏览器中直接体验「左侧对话（支持原生 Quote 芯片与模拟 AI 改文件）+ 右侧 Tiptap 编辑区 + 实时 HTTP/SSE 落盘同步」：

```bash
pnpm install
pnpm --dir examples install
pnpm dev
```

启动后访问终端打印的 `http://127.0.0.1:5195`。

## 开发与校验

```bash
pnpm install
pnpm hooks
pnpm build
pnpm typecheck
pnpm test
pnpm verify
```
