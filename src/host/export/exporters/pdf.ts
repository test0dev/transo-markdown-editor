import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import type { ExportOptions, Exporter } from '../types.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'
import { renderMarkdownToStandaloneHtml } from './html.ts'

const execFileAsync = promisify(execFile)
const PDF_TIMEOUT_MS = 25_000

const ELECTRON_PRINT_WORKER = `
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const htmlPath = process.env.TME_PDF_HTML;
const pdfPath = process.env.TME_PDF_OUT;
if (!htmlPath || !pdfPath) {
  console.error('Missing TME_PDF_HTML or TME_PDF_OUT');
  process.exit(2);
}
if (app.dock && typeof app.dock.hide === 'function') {
  app.dock.hide();
}
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 900,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    await win.loadFile(htmlPath);
    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
    });
    fs.writeFileSync(pdfPath, pdf);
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

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function findHeadlessChromiumBinary(): string | undefined {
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

function isValidPdfBuffer(buffer: Buffer): boolean {
  return buffer.length > 100 && buffer.subarray(0, 5).toString('ascii') === '%PDF-'
}

async function renderPdfViaElectron(htmlPath: string, pdfPath: string, workDir: string): Promise<Buffer | undefined> {
  const electronExec = process.env.TME_ELECTRON_PATH
    ?? (process.versions.electron !== undefined ? process.execPath : undefined)
  if (electronExec === undefined || !isExecutable(electronExec)) {
    return undefined
  }

  const workerPath = join(workDir, 'print-pdf-worker.cjs')
  const profileDir = join(workDir, 'electron-profile')
  await writeFile(workerPath, ELECTRON_PRINT_WORKER, 'utf8')

  const childEnv: NodeJS.ProcessEnv = { ...process.env }
  delete childEnv.ELECTRON_RUN_AS_NODE
  childEnv.TME_PDF_HTML = htmlPath
  childEnv.TME_PDF_OUT = pdfPath

  try {
    await execFileAsync(
      electronExec,
      [`--user-data-dir=${profileDir}`, workerPath],
      { env: childEnv, timeout: PDF_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
    )
    const pdf = await readFile(pdfPath)
    return isValidPdfBuffer(pdf) ? pdf : undefined
  } catch {
    return undefined
  }
}

async function renderPdfViaHeadlessChromium(htmlPath: string, pdfPath: string, workDir: string): Promise<Buffer | undefined> {
  const binary = findHeadlessChromiumBinary()
  if (binary === undefined) return undefined

  const profileDir = join(workDir, 'chrome-profile')
  const fileUrl = pathToFileURL(htmlPath).href
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-pdf-header-footer',
    `--user-data-dir=${profileDir}`,
    `--print-to-pdf=${pdfPath}`,
    fileUrl,
  ]

  try {
    await execFileAsync(binary, args, { timeout: PDF_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 })
    const pdf = await readFile(pdfPath)
    return isValidPdfBuffer(pdf) ? pdf : undefined
  } catch {
    return undefined
  }
}

export const pdfExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.pdf,
  async export(markdown: string, options: ExportOptions = {}): Promise<Buffer> {
    const html = await renderMarkdownToStandaloneHtml(markdown, options)
    const workDir = await mkdtemp(join(tmpdir(), 'tme-pdf-'))
    const htmlPath = join(workDir, 'document.html')
    const pdfPath = join(workDir, 'document.pdf')

    try {
      await writeFile(htmlPath, html, 'utf8')

      // 1. Prefer Electron built-in webContents.printToPDF() when running in Desktop
      const viaElectron = await renderPdfViaElectron(htmlPath, pdfPath, workDir)
      if (viaElectron !== undefined) return viaElectron

      // 2. Fallback to system headless Chromium / Chrome / Edge
      const viaChromium = await renderPdfViaHeadlessChromium(htmlPath, pdfPath, workDir)
      if (viaChromium !== undefined) return viaChromium

      throw new Error('PDF export requires Electron Desktop or a local Chromium/Chrome/Edge browser')
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined)
    }
  },
}
