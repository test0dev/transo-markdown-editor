# Markdown 编辑器

适用于 DeepSeek Harness 的 Markdown 编辑与预览插件。

## 主要功能

- **富文本与源码双模式编辑**：支持所见即所得富文本编辑与原始 Markdown 源码视图一键切换，支持浅色与深色主题自适应。
- **科研与技术文档支持**：完整支持 GFM 表格（含可视化行列增删与对齐编辑）、KaTeX 行内/块级数学公式（点击即可编辑）、Mermaid 流程图/图表渲染、代码块语法高亮与一键复制、任务列表、高亮、上下标及工作区本地图片预览。
- **选中引用到对话**：选中文档中的任意段落或内容，可附带修改建议一键引用至对话输入框，快速与 AI 协作修改文档。
- **文件管理与实时同步**：支持工作区 Markdown 文件浏览、新建、重命名、删除、防抖自动保存（`⌘S` / `Ctrl+S` 立即保存）及外部改动实时同步。
- **多格式导出**：支持导出为 Markdown（`.md`）、Word（`.docx`）、Excel（`.xlsx`）、PowerPoint（`.pptx`）、PDF（`.pdf`）和 HTML（`.html`），可下载到本地或直接保存至工作区。

## 本地开发与验证

```bash
pnpm install
pnpm hooks
pnpm build
pnpm typecheck
pnpm test
pnpm verify
```
