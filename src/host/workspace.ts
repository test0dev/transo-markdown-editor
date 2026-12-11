import { createHash, randomBytes } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { FileDeleteData, FileListData, FileReadData, FileRenameData, FileWriteData, MarkdownFileEntry, MarkdownSseEvent } from '../shared/protocol.ts'

const MAX_DEPTH = 8
const MAX_FILES = 500
const MAX_FILE_BYTES = 10 * 1024 * 1024
const SELF_WRITE_TTL_MS = 6_000
const WATCH_DEBOUNCE_MS = 120

const IGNORED_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
  '.vscode',
])

const IMAGE_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
}

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
}

const MAX_UPLOAD_IMAGE_BYTES = 8 * 1024 * 1024

export class WorkspaceError extends Error {
  readonly code: string
  readonly status: number
  readonly currentVersion?: string

  constructor(code: string, message: string, status = 400, currentVersion?: string) {
    super(message)
    this.name = 'WorkspaceError'
    this.code = code
    this.status = status
    this.currentVersion = currentVersion
  }
}

export function isMarkdownPath(filePath: string): boolean {
  const lower = filePath.toLowerCase()
  return lower.endsWith('.md') || lower.endsWith('.markdown')
}

export function isImageAssetPath(filePath: string): boolean {
  return IMAGE_MIME[extname(filePath).toLowerCase()] !== undefined
}

export function sha256Hex(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex')
}

function toPosix(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/')
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  if (candidateReal === rootReal) return true
  const prefix = rootReal.endsWith(sep) ? rootReal : `${rootReal}${sep}`
  return candidateReal.startsWith(prefix)
}

function sanitizeRelativeInput(input: string): string {
  const trimmed = input.trim().replaceAll('\\', '/')
  if (trimmed === '' || trimmed.includes('\0')) {
    throw new WorkspaceError('invalid-path', 'File path is required', 400)
  }
  const stripped = trimmed.replace(/^\/+/u, '')
  if (stripped === '' || stripped === '.' || stripped === '..') {
    throw new WorkspaceError('invalid-path', 'Invalid file path', 400)
  }
  return stripped
}

interface SelfWriteRecord {
  readonly version: string
  readonly expiresAt: number
}

interface WatchedRoot {
  watcher: FSWatcher | null
  subscribers: Set<(event: MarkdownSseEvent) => void>
  pendingFiles: Set<string>
  pendingAssets: Set<string>
  pendingTree: boolean
  timer: NodeJS.Timeout | undefined
}

/**
 * Manages safe workspace-scoped Markdown file access, optimistic saves,
 * self-write echo suppression, and external file-change notifications.
 */
export class MarkdownWorkspaceManager {
  private readonly selfWrites = new Map<string, SelfWriteRecord>()
  private readonly watches = new Map<string, WatchedRoot>()

  private selfWriteKey(rootReal: string, relPosix: string): string {
    return `${rootReal}\0${relPosix}`
  }

  private recordSelfWrite(rootReal: string, relPosix: string, version: string): void {
    const key = this.selfWriteKey(rootReal, relPosix)
    this.selfWrites.set(key, { version, expiresAt: Date.now() + SELF_WRITE_TTL_MS })
    this.pruneExpiredSelfWrites()
  }

  private isSelfWriteEcho(rootReal: string, relPosix: string, diskVersion: string): boolean {
    const key = this.selfWriteKey(rootReal, relPosix)
    const entry = this.selfWrites.get(key)
    if (entry === undefined) return false
    if (Date.now() > entry.expiresAt) {
      this.selfWrites.delete(key)
      return false
    }
    return entry.version === diskVersion
  }

  private pruneExpiredSelfWrites(): void {
    const now = Date.now()
    for (const [key, entry] of this.selfWrites) {
      if (now > entry.expiresAt) this.selfWrites.delete(key)
    }
  }

  private async resolveRoot(workspaceRoot: string): Promise<string> {
    if (workspaceRoot.trim() === '') {
      throw new WorkspaceError('no-workspace', 'Session has no workspace directory', 404)
    }
    try {
      const rootReal = await realpath(workspaceRoot)
      const info = await stat(rootReal)
      if (!info.isDirectory()) {
        throw new WorkspaceError('not-directory', 'Workspace root is not a directory', 400)
      }
      return rootReal
    } catch (error) {
      if (error instanceof WorkspaceError) throw error
      throw new WorkspaceError('workspace-unavailable', `Workspace directory is not accessible: ${workspaceRoot}`, 404)
    }
  }

  private async resolveExistingFile(workspaceRoot: string, rawPath: string, requireMarkdown: boolean): Promise<{
    rootReal: string
    absReal: string
    relPosix: string
  }> {
    const rootReal = await this.resolveRoot(workspaceRoot)
    const trimmed = rawPath.trim()
    if (trimmed === '' || trimmed.includes('\0')) {
      throw new WorkspaceError('invalid-path', 'File path is required', 400)
    }
    const candidate = isAbsolute(trimmed) ? resolve(trimmed) : resolve(rootReal, sanitizeRelativeInput(trimmed))
    if (!isAbsolute(trimmed) && !isWithinRoot(rootReal, candidate)) {
      throw new WorkspaceError('outside-workspace', 'Path escapes the workspace', 403)
    }
    let absReal: string
    try {
      absReal = await realpath(candidate)
    } catch {
      throw new WorkspaceError('not-found', `File not found: ${trimmed}`, 404)
    }
    if (!isWithinRoot(rootReal, absReal)) {
      throw new WorkspaceError('outside-workspace', 'Path is outside the workspace', 403)
    }
    const info = await stat(absReal)
    if (!info.isFile()) {
      throw new WorkspaceError('not-file', `Path is not a regular file: ${trimmed}`, 400)
    }
    const relPosix = toPosix(relative(rootReal, absReal))
    if (requireMarkdown && !isMarkdownPath(relPosix)) {
      throw new WorkspaceError('not-markdown', 'Only .md and .markdown files are supported', 400)
    }
    return { rootReal, absReal, relPosix }
  }

  private async resolveWritableTarget(workspaceRoot: string, rawPath: string, create: boolean): Promise<{
    rootReal: string
    targetAbs: string
    relPosix: string
    exists: boolean
  }> {
    const rootReal = await this.resolveRoot(workspaceRoot)
    const clean = sanitizeRelativeInput(rawPath)
    if (!isMarkdownPath(clean)) {
      throw new WorkspaceError('not-markdown', 'File name must end with .md or .markdown', 400)
    }
    const candidate = resolve(rootReal, clean)
    if (!isWithinRoot(rootReal, candidate)) {
      throw new WorkspaceError('outside-workspace', 'Path escapes the workspace', 403)
    }
    try {
      const absReal = await realpath(candidate)
      if (!isWithinRoot(rootReal, absReal)) {
        throw new WorkspaceError('outside-workspace', 'Resolved symlink escapes the workspace', 403)
      }
      const info = await stat(absReal)
      if (!info.isFile()) {
        throw new WorkspaceError('not-file', `Path is not a regular file: ${clean}`, 400)
      }
      return { rootReal, targetAbs: absReal, relPosix: toPosix(relative(rootReal, absReal)), exists: true }
    } catch (error) {
      if (error instanceof WorkspaceError) throw error
      if (!create) {
        throw new WorkspaceError('not-found', `File not found: ${clean}`, 404)
      }
      const parentDir = dirname(candidate)
      if (!isWithinRoot(rootReal, parentDir)) {
        throw new WorkspaceError('outside-workspace', 'Parent directory escapes the workspace', 403)
      }
      await mkdir(parentDir, { recursive: true })
      const parentReal = await realpath(parentDir)
      if (!isWithinRoot(rootReal, parentReal)) {
        throw new WorkspaceError('outside-workspace', 'Resolved parent directory escapes the workspace', 403)
      }
      const targetAbs = join(parentReal, basename(candidate))
      return { rootReal, targetAbs, relPosix: toPosix(relative(rootReal, targetAbs)), exists: false }
    }
  }

  /** List all .md / .markdown files inside the session workspace, sorted by most recently modified first. */
  async listMarkdownFiles(workspaceRoot: string): Promise<FileListData> {
    const rootReal = await this.resolveRoot(workspaceRoot)
    const files: MarkdownFileEntry[] = []
    let truncated = false

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (depth > MAX_DEPTH || truncated) return
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (truncated) return
        if (entry.name.startsWith('.') && entry.isDirectory()) continue
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name)) continue
          await walk(join(dir, entry.name), depth + 1)
          continue
        }
        if (!entry.isFile() || !isMarkdownPath(entry.name)) continue
        const full = join(dir, entry.name)
        let info
        try {
          info = await stat(full)
        } catch {
          continue
        }
        const relPosix = toPosix(relative(rootReal, full))
        const dirPosix = dirname(relPosix)
        files.push({
          path: relPosix,
          name: entry.name,
          directory: dirPosix === '.' ? '' : dirPosix,
          mtimeMs: info.mtimeMs,
          bytes: info.size,
        })
        if (files.length >= MAX_FILES) {
          truncated = true
          return
        }
      }
    }

    await walk(rootReal, 0)
    files.sort((a, b) => (b.mtimeMs - a.mtimeMs) || a.path.localeCompare(b.path))
    return { workspaceRoot: rootReal, files, truncated }
  }

  /** Read a workspace Markdown file and compute its content version hash. */
  async readMarkdownFile(workspaceRoot: string, filePath: string): Promise<FileReadData> {
    const { absReal, relPosix } = await this.resolveExistingFile(workspaceRoot, filePath, true)
    const info = await stat(absReal)
    if (info.size > MAX_FILE_BYTES) {
      throw new WorkspaceError('too-large', `File exceeds ${MAX_FILE_BYTES} bytes limit`, 413)
    }
    const raw = await readFile(absReal)
    if (raw.includes(0)) {
      throw new WorkspaceError('not-text', 'File appears to be binary', 400)
    }
    const content = new TextDecoder('utf-8', { fatal: false }).decode(raw)
    const version = sha256Hex(content)
    return {
      path: relPosix,
      absolutePath: absReal,
      name: basename(absReal),
      content,
      version,
      mtimeMs: info.mtimeMs,
      bytes: info.size,
    }
  }

  /**
   * Write a Markdown file atomically with optimistic concurrency control.
   * Records the written content hash so our workspace watcher suppresses the self-save echo.
   */
  async writeMarkdownFile(
    workspaceRoot: string,
    filePath: string,
    content: string,
    options: { expectedVersion?: string; create?: boolean } = {},
  ): Promise<FileWriteData> {
    const byteLength = Buffer.byteLength(content, 'utf8')
    if (byteLength > MAX_FILE_BYTES) {
      throw new WorkspaceError('too-large', `Content exceeds ${MAX_FILE_BYTES} bytes limit`, 413)
    }
    const { rootReal, targetAbs, relPosix, exists } = await this.resolveWritableTarget(
      workspaceRoot,
      filePath,
      options.create === true,
    )
    if (exists && options.expectedVersion !== undefined) {
      const currentText = await readFile(targetAbs, 'utf8')
      const currentVersion = sha256Hex(currentText)
      if (currentVersion !== options.expectedVersion) {
        throw new WorkspaceError(
          'conflict',
          'File was modified on disk since it was last loaded',
          409,
          currentVersion,
        )
      }
    }
    if (exists && options.create === true && options.expectedVersion === undefined) {
      throw new WorkspaceError('already-exists', `File already exists: ${relPosix}`, 409)
    }

    const nextVersion = sha256Hex(content)
    // Record BEFORE writing so immediate FSEvents callbacks see the suppression token.
    this.recordSelfWrite(rootReal, relPosix, nextVersion)

    const tmpPath = join(dirname(targetAbs), `.${basename(targetAbs)}.${randomBytes(6).toString('hex')}.tmp`)
    try {
      await writeFile(tmpPath, content, 'utf8')
      await rename(tmpPath, targetAbs)
    } catch {
      await unlink(tmpPath).catch(() => undefined)
      await writeFile(targetAbs, content, 'utf8')
    }

    const info = await stat(targetAbs)
    // Refresh timestamp after rename so macOS delayed FSEvents stay within TTL.
    this.recordSelfWrite(rootReal, relPosix, nextVersion)

    if (!exists) {
      this.notifyTreeChanged(rootReal)
    }

    return {
      path: relPosix,
      absolutePath: targetAbs,
      version: nextVersion,
      mtimeMs: info.mtimeMs,
      bytes: info.size,
    }
  }

  /** Read a local image asset referenced relative to a Markdown file inside the workspace. */
  async readRelativeImage(workspaceRoot: string, baseMarkdownPath: string, src: string): Promise<{
    bytes: Uint8Array
    mimeType: string
  }> {
    const { rootReal, absReal: mdAbs } = await this.resolveExistingFile(workspaceRoot, baseMarkdownPath, true)
    const decodedSrc = decodeURIComponent(src.split(/[?#]/u)[0] ?? '')
    if (decodedSrc.trim() === '' || decodedSrc.includes('\0')) {
      throw new WorkspaceError('invalid-asset', 'Invalid image source', 400)
    }
    const candidate = decodedSrc.startsWith('/')
      ? resolve(rootReal, decodedSrc.replace(/^\/+/u, ''))
      : resolve(dirname(mdAbs), decodedSrc)
    if (!isWithinRoot(rootReal, candidate)) {
      throw new WorkspaceError('outside-workspace', 'Image escapes the workspace', 403)
    }
    let imgReal: string
    try {
      imgReal = await realpath(candidate)
    } catch {
      throw new WorkspaceError('not-found', 'Image not found', 404)
    }
    if (!isWithinRoot(rootReal, imgReal)) {
      throw new WorkspaceError('outside-workspace', 'Image symlink escapes the workspace', 403)
    }
    const mimeType = IMAGE_MIME[extname(imgReal).toLowerCase()]
    if (mimeType === undefined) {
      throw new WorkspaceError('unsupported-asset', 'Unsupported image format', 415)
    }
    const info = await stat(imgReal)
    if (!info.isFile() || info.size > MAX_FILE_BYTES) {
      throw new WorkspaceError('invalid-asset', 'Image is unreadable or too large', 400)
    }
    return { bytes: await readFile(imgReal), mimeType }
  }

  /** Save an uploaded image into `<dirname(mdFile)>/assets/` inside the workspace and return its relative path. */
  async saveRelativeImage(
    workspaceRoot: string,
    baseMarkdownPath: string,
    upload: { readonly fileName: string; readonly mimeType: string; readonly bytes: Uint8Array },
  ): Promise<{ readonly relativeSrc: string; readonly absolutePath: string; readonly bytes: number; readonly mimeType: string }> {
    if (upload.bytes.byteLength === 0) {
      throw new WorkspaceError('empty-image', 'Image file is empty', 400)
    }
    if (upload.bytes.byteLength > MAX_UPLOAD_IMAGE_BYTES) {
      throw new WorkspaceError('too-large', `Image exceeds ${MAX_UPLOAD_IMAGE_BYTES / (1024 * 1024)} MB limit`, 413)
    }
    const normalizedMime = upload.mimeType.toLowerCase().split(';')[0]?.trim() ?? ''
    const rawExt = extname(upload.fileName).toLowerCase()
    const ext = MIME_TO_EXT[normalizedMime] ?? (IMAGE_MIME[rawExt] !== undefined ? rawExt : undefined)
    if (ext === undefined) {
      throw new WorkspaceError('unsupported-asset', 'Unsupported image format', 415)
    }
    const resolvedMime = IMAGE_MIME[ext] ?? normalizedMime

    const { rootReal, absReal: mdAbs } = await this.resolveExistingFile(workspaceRoot, baseMarkdownPath, true)
    const assetsDir = join(dirname(mdAbs), 'assets')
    if (!isWithinRoot(rootReal, assetsDir)) {
      throw new WorkspaceError('outside-workspace', 'Assets directory escapes the workspace', 403)
    }
    await mkdir(assetsDir, { recursive: true })
    const assetsReal = await realpath(assetsDir)
    if (!isWithinRoot(rootReal, assetsReal)) {
      throw new WorkspaceError('outside-workspace', 'Resolved assets directory escapes the workspace', 403)
    }

    const baseRaw = basename(upload.fileName, extname(upload.fileName))
      .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]+/gu, '-')
      .replace(/^-+|-+$/gu, '')
      .slice(0, 48) || 'image'
    const hash = sha256Hex(upload.bytes).slice(0, 8)
    const storedName = `${baseRaw}-${hash}${ext}`
    const targetAbs = join(assetsReal, storedName)

    await writeFile(targetAbs, upload.bytes)
    return {
      relativeSrc: `assets/${storedName}`,
      absolutePath: targetAbs,
      bytes: upload.bytes.byteLength,
      mimeType: resolvedMime,
    }
  }

  /** Save an exported sibling file (`.md` / `.docx` / `.xlsx` / `.pptx` / `.pdf` / `.html`) next to `baseMarkdownPath` inside the workspace. */
  async saveExportedSibling(
    workspaceRoot: string,
    baseMarkdownPath: string,
    extension: '.md' | '.docx' | '.xlsx' | '.pptx' | '.pdf' | '.html',
    bytes: Uint8Array,
  ): Promise<{ readonly path: string; readonly absolutePath: string; readonly bytes: number }> {
    const { rootReal, absReal: mdAbs } = await this.resolveExistingFile(workspaceRoot, baseMarkdownPath, true)
    const dirReal = await realpath(dirname(mdAbs))
    if (!isWithinRoot(rootReal, dirReal)) {
      throw new WorkspaceError('outside-workspace', 'Export directory escapes the workspace', 403)
    }
    const stem = basename(mdAbs, extname(mdAbs)) || 'document'
    const candidateAbs = join(dirReal, `${stem}${extension}`)
    const targetAbs = candidateAbs === mdAbs ? join(dirReal, `${stem}-export${extension}`) : candidateAbs
    await writeFile(targetAbs, bytes)
    return {
      path: toPosix(relative(rootReal, targetAbs)),
      absolutePath: targetAbs,
      bytes: bytes.byteLength,
    }
  }

  /** Rename or move an existing Markdown file inside the session workspace. */
  async renameMarkdownFile(
    workspaceRoot: string,
    fromPath: string,
    toPath: string,
  ): Promise<FileRenameData> {
    const src = await this.resolveExistingFile(workspaceRoot, fromPath, true)
    const dst = await this.resolveWritableTarget(workspaceRoot, toPath, true)

    if (src.absReal === dst.targetAbs) {
      return {
        fromPath: src.relPosix,
        path: dst.relPosix,
        absolutePath: dst.targetAbs,
        name: basename(dst.targetAbs),
      }
    }

    if (dst.exists) {
      throw new WorkspaceError('already-exists', `Target file already exists: ${dst.relPosix}`, 409)
    }

    const parentDir = dirname(dst.targetAbs)
    await mkdir(parentDir, { recursive: true })
    const parentReal = await realpath(parentDir)
    if (!isWithinRoot(src.rootReal, parentReal)) {
      throw new WorkspaceError('outside-workspace', 'Target parent directory escapes the workspace', 403)
    }
    const finalAbs = join(parentReal, basename(dst.targetAbs))
    await rename(src.absReal, finalAbs)
    const finalRel = toPosix(relative(src.rootReal, finalAbs))
    this.notifyTreeChanged(src.rootReal)
    return {
      fromPath: src.relPosix,
      path: finalRel,
      absolutePath: finalAbs,
      name: basename(finalAbs),
    }
  }

  /** Delete an existing Markdown file inside the session workspace. */
  async deleteMarkdownFile(workspaceRoot: string, filePath: string): Promise<FileDeleteData> {
    const src = await this.resolveExistingFile(workspaceRoot, filePath, true)
    await unlink(src.absReal)
    this.notifyTreeChanged(src.rootReal)
    return { path: src.relPosix }
  }

  /**
   * Subscribe to external Markdown changes in `workspaceRoot`.
   * Self-writes made via `writeMarkdownFile` are suppressed cleanly.
   */
  async subscribe(workspaceRoot: string, listener: (event: MarkdownSseEvent) => void): Promise<{
    workspaceRoot: string
    unsubscribe: () => void
  }> {
    const rootReal = await this.resolveRoot(workspaceRoot)
    let entry = this.watches.get(rootReal)
    if (entry === undefined) {
      entry = {
        watcher: null,
        subscribers: new Set(),
        pendingFiles: new Set(),
        pendingAssets: new Set(),
        pendingTree: false,
        timer: undefined,
      }
      this.watches.set(rootReal, entry)
      try {
        entry.watcher = watch(rootReal, { recursive: true }, (_eventType, filename) => {
          this.handleFsEvent(rootReal, filename)
        })
        entry.watcher.on('error', () => {
          /* Ignore transient watcher errors; clients can still refresh manually. */
        })
      } catch {
        // Fallback when recursive watch is unavailable on a platform.
        try {
          entry.watcher = watch(rootReal, (_eventType, filename) => {
            this.handleFsEvent(rootReal, filename)
          })
          entry.watcher.on('error', () => undefined)
        } catch {
          entry.watcher = null
        }
      }
    }
    entry.subscribers.add(listener)
    return {
      workspaceRoot: rootReal,
      unsubscribe: () => {
        const current = this.watches.get(rootReal)
        if (current === undefined) return
        current.subscribers.delete(listener)
        if (current.subscribers.size === 0) {
          if (current.timer !== undefined) clearTimeout(current.timer)
          current.watcher?.close()
          this.watches.delete(rootReal)
        }
      },
    }
  }

  private notifyTreeChanged(rootReal: string): void {
    const watched = this.watches.get(rootReal)
    if (watched === undefined) return
    for (const sub of watched.subscribers) sub({ type: 'tree-changed' })
  }

  private handleFsEvent(rootReal: string, rawFilename: string | Buffer | null): void {
    const watched = this.watches.get(rootReal)
    if (watched === undefined || rawFilename === null) return
    const relPosix = toPosix(String(rawFilename)).replace(/^\/+/u, '')
    if (relPosix === '') return
    const segments = relPosix.split('/')
    if (segments.some(seg => seg === '' || IGNORED_DIRS.has(seg) || (seg.startsWith('.') && seg !== '.'))) {
      return
    }
    if (isMarkdownPath(relPosix)) {
      watched.pendingFiles.add(relPosix)
      watched.pendingTree = true
    } else if (isImageAssetPath(relPosix)) {
      watched.pendingAssets.add(relPosix)
    } else {
      return
    }
    if (watched.timer !== undefined) clearTimeout(watched.timer)
    watched.timer = setTimeout(() => {
      watched.timer = undefined
      void this.flushWatchEvents(rootReal)
    }, WATCH_DEBOUNCE_MS)
  }

  private async flushWatchEvents(rootReal: string): Promise<void> {
    const watched = this.watches.get(rootReal)
    if (watched === undefined) return
    const files = [...watched.pendingFiles]
    const assets = [...watched.pendingAssets]
    const treeChanged = watched.pendingTree
    watched.pendingFiles.clear()
    watched.pendingAssets.clear()
    watched.pendingTree = false

    let emittedExternal = false
    for (const relPosix of files) {
      const full = join(rootReal, relPosix)
      try {
        const info = await stat(full)
        if (!info.isFile() || info.size > MAX_FILE_BYTES) continue
        const content = await readFile(full, 'utf8')
        const version = sha256Hex(content)
        if (this.isSelfWriteEcho(rootReal, relPosix, version)) {
          continue
        }
        emittedExternal = true
        const event: MarkdownSseEvent = {
          type: 'file-changed',
          path: relPosix,
          version,
          mtimeMs: info.mtimeMs,
          bytes: info.size,
        }
        for (const sub of watched.subscribers) sub(event)
      } catch {
        // File was deleted or renamed away -> notify tree changed.
        emittedExternal = true
      }
    }

    if (treeChanged && emittedExternal) {
      for (const sub of watched.subscribers) sub({ type: 'tree-changed' })
    }

    for (const relPosix of assets) {
      const full = join(rootReal, relPosix)
      try {
        const info = await stat(full)
        if (!info.isFile() || info.size === 0 || info.size > MAX_FILE_BYTES) continue
        const bytes = await readFile(full)
        const version = sha256Hex(bytes).slice(0, 16)
        const event: MarkdownSseEvent = {
          type: 'asset-changed',
          path: relPosix,
          version,
          mtimeMs: info.mtimeMs,
          bytes: info.size,
        }
        for (const sub of watched.subscribers) sub(event)
      } catch {
        // Asset removed or transiently inaccessible during write; ignore until recreated.
      }
    }
  }

  dispose(): void {
    for (const watched of this.watches.values()) {
      if (watched.timer !== undefined) clearTimeout(watched.timer)
      watched.watcher?.close()
    }
    this.watches.clear()
    this.selfWrites.clear()
  }
}
