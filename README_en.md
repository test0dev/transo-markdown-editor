# Transo Plugin Template

English | [中文](README.md)

The unified open-source standard template repository for all Transo DeepSeek Harness (DSH) plugins.

## Standard Conventions

- **Open Source**: Public GitHub repository, MIT `LICENSE`, and `package.json` must never set `"private": true`.
- **Package Manager**: **`pnpm`** only (`pnpm-lock.yaml`).
- **Build Command**: **`pnpm build`** (`tsdown`), outputting `lib/index.js` (host entry) and `lib/client.js` (browser client entry).
- **Committed Build Output**: `lib/index.js` and required build artifacts under `lib/` must be committed to Git. Never ignore `lib/` in `.gitignore`.
- **Strict Version Bump**: Start at `0.1.0`. Every releasable update must bump `package.json` `version` to a strictly higher stable SemVer (default `+0.0.1`, or an explicitly chosen higher `X.Y.Z`).
- **Built-in Pre-Commit Hook**: `pnpm install` automatically configures `.githooks/pre-commit` to enforce `pnpm build`, `pnpm typecheck`, `pnpm test`, up-to-date staged `lib/` outputs, open-source fields, and version bump checks.

## Scaffolding with Gemini / Codex

Reference `@transo-plugin-template` (or `https://github.com/test0dev/transo-plugin-template`) before describing your plugin requirements so the agent inherits the layout, build configuration, hooks, and [AGENTS.md](AGENTS.md) rules.

## Development

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm verify
```
