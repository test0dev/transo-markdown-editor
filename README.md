# Transo Plugin Template

[English](README_en.md) | 中文

Transo DeepSeek Harness (DSH) **统一开源插件标准模板仓库**。所有新增 Transo 插件都以本仓库为标准基线，统一包管理、构建产物、版本递增、开源协议与 Git 钩子约束。

## 核心统一标准

- **开源要求**：Public GitHub 仓库 + MIT `LICENSE` + `package.json` 严禁设置 `"private": true`。
- **包管理器**：统一使用 **`pnpm`**（禁止 `npm` / `yarn` 混用锁文件）。
- **构建命令**：统一使用 **`pnpm build`**（`tsdown`），输出 `lib/index.js`（Host 入口）及 `lib/client.js`（Client 入口）。
- **构建产物入库**：`lib/index.js` 及运行所需产物必须随源码一起提交到 Git，`.gitignore` 严禁忽略 `lib/`。
- **版本递增约束**：从 `0.1.0` 起步，每次功能/修复更新必须在 `package.json` 中递增稳定版 SemVer（默认 `+0.0.1`，或显式指定更高 `X.Y.Z`）。
- **内置 Git Hook**：运行一次 `pnpm hooks` 激活 `.githooks/pre-commit`，提交前强制校验构建、类型检查、测试、`lib/` 最新已暂存、开源配置、版本号递增以及禁止 `prepare`/`postinstall`/`workspace:`（避免 DSH Git 安装时触发 `npm install`）。

## 如何使用（配合 Gemini / Codex 开发新插件）

在 Gemini、Codex 或其他 Coding Agent 中开发新插件时，**先 `@transo-plugin-template`**（或附上仓库地址 `https://github.com/test0dev/transo-plugin-template`），再描述你的插件功能需求。示例提示词：

```text
请先参考 @transo-plugin-template 仓库的目录结构、tsdown 构建配置、.githooks/pre-commit 钩子与 AGENTS.md 规范，
创建一个新的开源 Transo DSH 插件 `@transo/transo-xxx`：
- 功能需求：...
- 保持 pnpm + pnpm build + lib/index.js 提交规范 + MIT 开源协议 + 0.1.0 初始版本。
```

Agent 会按 [AGENTS.md](AGENTS.md) 中的脚手架规范自动替换包名、元数据、入口代码，并保留所有校验钩子与提交约束。

## 目录结构

```text
.
├── .githooks/pre-commit      # 提交前强制校验钩子（构建 / 类型 / 测试 / 产物 / 版本递增）
├── AGENTS.md                 # Agent 开发与提交严格规范
├── LICENSE                   # MIT 开源协议
├── cordis.patch.yml          # Cordis 插件注册配置
├── icon.svg                  # 插件目录图标（<= 32 KiB）
├── lib/                      # pnpm build 产物目录（必须纳入 Git）
│   ├── index.js              # Host ESM 入口
│   └── client.js             # Client CJS 入口（window.__ModuleLoader__ 封装）
├── locale/
│   ├── en.json               # 英文市场元数据
│   └── zh.json               # 中文市场元数据
├── scripts/
│   ├── setup-hooks.mjs       # prepare 自动启用 .githooks
│   └── verify-plugin.mjs     # 开源、版本、产物与元数据严格校验脚本
├── src/
│   ├── host/index.ts         # Host 入口源码
│   ├── client/index.ts       # Client 入口源码
│   ├── client/Panel.tsx      # React 面板示例
│   └── shared/constants.ts   # 插件 ID 与包名常量
├── tests/plugin.test.ts      # 单元测试示例
├── package.json
├── tsconfig.json
└── tsdown.config.ts
```

## 本地开发命令

```sh
pnpm install      # 安装开发依赖
pnpm hooks        # 启用 .githooks/pre-commit
pnpm build        # 构建 lib/index.js 与 lib/client.js
pnpm typecheck    # TypeScript 类型检查
pnpm test         # 运行单元测试
pnpm verify       # 运行插件规范校验
```

## 接入插件市场

新插件完成本地与 DSH 验证并推送到 Public GitHub 仓库后，由目录管理员手动添加到 `test0dev/transo-plugins` 的 `index.json`。此后每次递增 `package.json` 版本并连同 `lib/` 推送到 `main`，都会被 `transo-plugins` 的 GitHub Actions 自动扫描并同步至 COS。
