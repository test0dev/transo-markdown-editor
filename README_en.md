# Markdown Editor

A Markdown editor and preview plugin for DeepSeek Harness.

## Features

- **Rich-Text & Raw Markdown Modes**: Switch seamlessly between WYSIWYG rich-text editing and raw Markdown source editing, with full light and dark mode support.
- **Technical & Scientific Markdown**: Supports GFM tables with visual row/column editing, KaTeX inline and block math formulas (click to edit), Mermaid diagrams, syntax-highlighted code blocks with one-click copy, task lists, highlights, subscripts/superscripts, and workspace-relative local images.
- **Quote Selection to Chat**: Select any text in a document to attach edit notes and insert it directly into the chat composer as a quote.
- **File Management & Live Sync**: Browse, create, rename, and delete workspace Markdown files with auto-save (`⌘S` / `Ctrl+S` for immediate save) and real-time sync when files change on disk. The editor watches visible tabs and checks for changes when they return. During desktop update preparation it pauses file watching and stores pending edits locally. Reopen the file in the same session to recover them. Saving or choosing the disk version clears the draft.
- **Multi-Format Export**: Export documents to Markdown (`.md`), Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), PDF (`.pdf`), and HTML (`.html`), either as a browser download or saved directly into the workspace.

## Development & Verification

```bash
pnpm install
pnpm hooks
pnpm build
pnpm typecheck
pnpm test
pnpm verify
```
