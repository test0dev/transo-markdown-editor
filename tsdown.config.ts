import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import { basename, dirname, resolve as resolvePath } from 'node:path'
import { transform } from 'lightningcss'
import { defineConfig, type UserConfig } from 'tsdown'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  name: string
}

const CLIENT_PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-theme',
] as const

const isClientPlatformModule = (specifier: string): boolean =>
  CLIENT_PLATFORM_MODULES.some(mod => specifier === mod || specifier.startsWith(`${mod}/`))

const clientPurityGate = {
  name: 'transo-client-purity-gate',
  resolveId(source: string) {
    if (!source.startsWith('@deepseek-ai/')) return null
    if (isClientPlatformModule(source)) return null
    throw new Error(
      `Client bundle purity violation: "${source}" is not in CLIENT_PLATFORM_MODULES. ` +
      'Use injected Cordis ctx services or add only verified platform modules.',
    )
  },
}

const CSS_MODULE_PREFIX = '\0md-css-mod:'
const CSS_RAW_PREFIX = '\0md-css-raw:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

function styleInjectionModule(tagId: string, css: string, classMap?: Record<string, string>): string {
  const lines = [
    `const css = ${JSON.stringify(css)};`,
    `const tagId = ${JSON.stringify(tagId)};`,
    "if (typeof document !== 'undefined' && document.querySelector('style[data-plugin-css=' + JSON.stringify(tagId) + ']') === null) {",
    "  const tag = document.createElement('style');",
    `  tag.dataset.plugin = ${JSON.stringify(pkg.name)};`,
    '  tag.dataset.pluginCss = tagId;',
    '  tag.textContent = css;',
    '  document.head.appendChild(tag);',
    '}',
  ]
  if (classMap !== undefined) {
    lines.push(`export default ${JSON.stringify(classMap)};`)
  }
  return lines.join('\n')
}

const cssPlugin = {
  name: 'transo-markdown-css',
  resolveId(source: string, importer: string | undefined) {
    if (source.endsWith('.module.css')) {
      const abs = importer === undefined ? source : resolvePath(dirname(importer), source)
      return CSS_MODULE_PREFIX + abs + CSS_VIRTUAL_SUFFIX
    }
    if (source.endsWith('.css')) {
      const abs = importer === undefined ? source : resolvePath(dirname(importer), source)
      return CSS_RAW_PREFIX + abs + CSS_VIRTUAL_SUFFIX
    }
    return null
  },
  async load(this: { addWatchFile(file: string): void }, id: string) {
    if (id.startsWith(CSS_MODULE_PREFIX)) {
      const fileId = id.slice(CSS_MODULE_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
      this.addWatchFile(fileId)
      const { code, exports: cssExports } = transform({
        filename: fileId,
        code: await readFile(fileId),
        cssModules: { pattern: 'tme_[hash]_[local]' },
        minify: true,
      })
      const classMap: Record<string, string> = {}
      for (const [local, exp] of Object.entries(cssExports ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
        classMap[local] = exp.name
      }
      return styleInjectionModule(`${pkg.name}/${basename(fileId)}`, code.toString(), classMap)
    }
    if (id.startsWith(CSS_RAW_PREFIX)) {
      const fileId = id.slice(CSS_RAW_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
      this.addWatchFile(fileId)
      const { code } = transform({
        filename: fileId,
        code: await readFile(fileId),
        minify: true,
      })
      return styleInjectionModule(`${pkg.name}/${basename(fileId)}`, code.toString())
    }
    return null
  },
}

const hostConfig: UserConfig = {
  name: `${pkg.name}/host`,
  entry: { index: 'src/host/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  sourcemap: false,
  deps: {
    neverBundle: [
      /^@deepseek-ai\/cordis(?:\/|$)/,
      /^zod(?:\/|$)/,
    ],
    alwaysBundle: (specifier: string) =>
      !isBuiltin(specifier) &&
      !specifier.startsWith('@deepseek-ai/cordis') &&
      specifier !== 'zod' &&
      !specifier.startsWith('zod/'),
  },
}

const clientConfig: UserConfig = {
  name: `${pkg.name}/client`,
  entry: { client: 'src/client/index.ts' },
  outDir: 'lib',
  format: ['cjs'],
  platform: 'browser',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  sourcemap: false,
  define: {
    'process.env': '{}',
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  plugins: [clientPurityGate, cssPlugin],
  deps: {
    neverBundle: isClientPlatformModule,
    alwaysBundle: (specifier: string) => !isClientPlatformModule(specifier),
  },
  outputOptions: {
    codeSplitting: false,
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: 'return module.exports; } });',
  },
}

const EDITOR_EXTERNAL_MODULES = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  '@tiptap/core',
  '@tiptap/react',
  '@tiptap/pm',
] as const

const isEditorExternalModule = (specifier: string): boolean =>
  EDITOR_EXTERNAL_MODULES.some(mod => specifier === mod || specifier.startsWith(`${mod}/`))

const editorConfig: UserConfig = {
  name: `${pkg.name}/editor`,
  entry: { editor: 'src/client/editor/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'browser',
  target: 'es2024',
  fixedExtension: false,
  dts: true,
  clean: false,
  sourcemap: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
  },
  plugins: [clientPurityGate, cssPlugin],
  deps: {
    onlyBundle: false,
    neverBundle: isEditorExternalModule,
    alwaysBundle: (specifier: string) => !isEditorExternalModule(specifier),
  },
  outputOptions: {
    codeSplitting: false,
  },
}

const docxExportConfig: UserConfig = {
  name: `${pkg.name}/docx-export`,
  entry: { 'docx-export': 'src/host/export/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: true,
  clean: false,
  sourcemap: false,
  deps: {
    onlyBundle: false,
    neverBundle: [/^node:/],
    alwaysBundle: (specifier: string) => !isBuiltin(specifier),
  },
  outputOptions: {
    codeSplitting: false,
  },
}

export default defineConfig([hostConfig, clientConfig, editorConfig, docxExportConfig])
