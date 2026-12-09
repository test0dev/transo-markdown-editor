# @transo/transo-markdown-editor

A standalone, zero-kernel-modification right-sidebar **Tiptap Markdown Editor** plugin for DeepSeek Harness (DSH).

## Highlights

- **Main Chat on the Left + Dedicated Markdown Studio on the Right**: Registers its own right-sidebar tab (`sidebarRightTabs`) and a one-click `Markdown` button in the conversation header bar — completely independent of the built-in document preview, enabling direct in-place saving with zero flicker on both vanilla DSH and Transo DSH.
- **Full Tiptap Scientific Markdown Support**: GFM tables, KaTeX inline & block math (with click-to-edit LaTeX bar and currency-safe tokenization), task lists, highlights, lossless `<sub>`/`<sup>`, code blocks, and workspace-relative local images.
- **Selection Floating Quote Popover**: Selecting any text pops up a compact floating card with file/line-range detection, quick edit chips, and an optional adjustment note input. Clicking **Quote to Chat** inserts a native DSH Quote chip + instruction into the main session composer so you can review and send manually.
- **Flicker-Free Bidirectional Sync**: Atomic writes with optimistic version checks, self-write echo suppression on the Host watcher, and live SSE refresh when the AI agent edits the file on disk.

## Standalone Local Playground

Preview the full left-chat + right-Tiptap-studio workflow (with real workspace HTTP/SSE sync and native-style Quote chips) directly in your browser without launching DSH:

```bash
pnpm install
pnpm --dir examples install
pnpm dev
```

Then open `http://127.0.0.1:5195`.

## Development

```bash
pnpm install
pnpm hooks
pnpm build
pnpm typecheck
pnpm test
pnpm verify
```
