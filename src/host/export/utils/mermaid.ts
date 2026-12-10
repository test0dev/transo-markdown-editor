import { execFile } from 'node:child_process'
import { accessSync, constants, existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const MERMAID_RENDER_TIMEOUT_MS = 25_000

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function findHeadlessChromiumBinary(): string | undefined {
  const envCandidate = process.env.CHROME_PATH ?? process.env.CHROMIUM_PATH ?? process.env.TME_CHROMIUM_PATH
  if (envCandidate !== undefined && envCandidate.trim() !== '' && isExecutable(envCandidate.trim())) {
    return envCandidate.trim()
  }

  const candidates: string[] = process.platform === 'darwin'
    ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
        '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      ]
    : process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/usr/bin/microsoft-edge',
        ]

  return candidates.find(isExecutable)
}

/** Locate the vendored self-contained mermaid.min.js bundle across built lib/ and dev src/ layouts. */
export function resolveMermaidBundlePath(): string | undefined {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(here, 'vendor/mermaid.min.js'),
    resolve(here, '../vendor/mermaid.min.js'),
    resolve(here, '../../../../lib/vendor/mermaid.min.js'),
    resolve(here, '../../../../node_modules/mermaid/dist/mermaid.min.js'),
    resolve(process.cwd(), 'lib/vendor/mermaid.min.js'),
    resolve(process.cwd(), 'node_modules/mermaid/dist/mermaid.min.js'),
  ]
  return candidates.find(candidate => existsSync(candidate))
}

function buildMermaidRunnerHtml(mermaidBundlePath: string, sources: readonly string[]): string {
  const bundleUrl = pathToFileURL(mermaidBundlePath).href
  const payloadJson = JSON.stringify(sources).replace(/</gu, '\\u003c')
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<script src="${bundleUrl}"></script>
</head>
<body>
<div id="tme-root"></div>
<script id="tme-result" type="application/json"></script>
<script>
(async function () {
  const sources = ${payloadJson};
  const results = new Array(sources.length).fill(null);
  try {
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif',
    });
    for (let i = 0; i < sources.length; i += 1) {
      try {
        const rendered = await window.mermaid.render('tme-export-mmd-' + i, sources[i]);
        results[i] = rendered && typeof rendered.svg === 'string' ? rendered.svg : null;
      } catch (_err) {
        results[i] = null;
      }
    }
  } catch (_err) {}
  document.getElementById('tme-result').textContent = JSON.stringify(results);
  document.documentElement.setAttribute('data-tme-mermaid-done', '1');
})();
</script>
</body>
</html>`
}

const ELECTRON_MERMAID_WORKER = `
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const htmlPath = process.env.TME_MMD_HTML;
const outPath = process.env.TME_MMD_OUT;
if (!htmlPath || !outPath) process.exit(2);
if (app.dock && typeof app.dock.hide === 'function') app.dock.hide();
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 900,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    await win.loadFile(htmlPath);
    const json = await win.webContents.executeJavaScript(\`
      new Promise((resolve) => {
        const check = () => {
          if (document.documentElement.getAttribute('data-tme-mermaid-done') === '1') {
            resolve(document.getElementById('tme-result')?.textContent || '[]');
            return;
          }
          setTimeout(check, 40);
        };
        check();
      })
    \`);
    fs.writeFileSync(outPath, String(json), 'utf8');
    win.destroy();
    app.exit(0);
  } catch (err) {
    console.error(err);
    win.destroy();
    app.exit(1);
  }
}).catch((err) => {
  console.error(err);
  app.exit(1);
});
`.trim()

async function renderViaElectron(htmlPath: string, workDir: string): Promise<(string | null)[] | undefined> {
  const electronExec = process.env.TME_ELECTRON_PATH
    ?? (process.versions.electron !== undefined ? process.execPath : undefined)
  if (electronExec === undefined || !isExecutable(electronExec)) return undefined

  const workerPath = join(workDir, 'mermaid-worker.cjs')
  const outPath = join(workDir, 'mermaid-result.json')
  const profileDir = join(workDir, 'electron-profile')
  await writeFile(workerPath, ELECTRON_MERMAID_WORKER, 'utf8')

  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.ELECTRON_RUN_AS_NODE
  childEnv.TME_MMD_HTML = htmlPath
  childEnv.TME_MMD_OUT = outPath

  try {
    await execFileAsync(
      electronExec,
      [`--user-data-dir=${profileDir}`, workerPath],
      { env: childEnv, timeout: MERMAID_RENDER_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
    )
    const raw = await readFile(outPath, 'utf8')
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map(item => (typeof item === 'string' ? item : null)) : undefined
  } catch {
    return undefined
  }
}

async function renderViaHeadlessChromium(htmlPath: string, workDir: string): Promise<(string | null)[] | undefined> {
  const binary = findHeadlessChromiumBinary()
  if (binary === undefined) return undefined

  const profileDir = join(workDir, 'chrome-profile')
  const fileUrl = pathToFileURL(htmlPath).href
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--virtual-time-budget=5000',
    `--user-data-dir=${profileDir}`,
    '--dump-dom',
    fileUrl,
  ]

  try {
    const { stdout } = await execFileAsync(binary, args, {
      timeout: MERMAID_RENDER_TIMEOUT_MS,
      maxBuffer: 24 * 1024 * 1024,
    })
    const match = /<script id="tme-result" type="application\/json">([\s\S]*?)<\/script>/iu.exec(stdout)
    if (match?.[1] === undefined) return undefined
    const parsed = JSON.parse(match[1].trim()) as unknown
    return Array.isArray(parsed) ? parsed.map(item => (typeof item === 'string' ? item : null)) : undefined
  } catch {
    return undefined
  }
}

/**
 * Render an array of Mermaid diagram sources into offline vector SVG strings using local Electron or Headless Chromium.
 * Returns `null` entries for diagrams that could not be rendered so callers can fall back gracefully.
 */
export async function renderMermaidBlocksToSvg(sources: readonly string[]): Promise<(string | null)[]> {
  if (sources.length === 0) return []
  const bundlePath = resolveMermaidBundlePath()
  if (bundlePath === undefined) {
    return sources.map(() => null)
  }

  const workDir = await mkdtemp(join(tmpdir(), 'tme-mmd-'))
  const htmlPath = join(workDir, 'runner.html')
  try {
    await writeFile(htmlPath, buildMermaidRunnerHtml(bundlePath, sources), 'utf8')
    const viaElectron = await renderViaElectron(htmlPath, workDir)
    if (viaElectron !== undefined) return viaElectron
    const viaChromium = await renderViaHeadlessChromium(htmlPath, workDir)
    if (viaChromium !== undefined) return viaChromium
    return sources.map(() => null)
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
  }
}
