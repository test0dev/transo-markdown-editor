import { readFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { defineConfig, type UserConfig } from 'tsdown'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  name: string
}

/**
 * Shared browser platform modules provided by DSH via window.__ModuleLoader__.
 * Keep these external so the plugin shares the host's React, Cordis, and UI runtime.
 */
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
  plugins: [clientPurityGate],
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

export default defineConfig([hostConfig, clientConfig])
