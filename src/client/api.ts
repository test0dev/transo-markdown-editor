import {
  ROUTES,
  type ApiEnvelope,
  type ApiError,
  type ExportDocxSaveData,
  type ExportFormat,
  type ExportSaveData,
  type FileDeleteData,
  type FileListData,
  type FileReadData,
  type FileRenameData,
  type FileWriteData,
  type ImageUploadData,
  type MarkdownSseEvent,
} from '../shared/protocol.ts'

export interface ExportDownloadData {
  readonly format: ExportFormat
  readonly fileName: string
  readonly bytes: number
}

export type ExportDocxDownloadData = ExportDownloadData

export type ApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ApiError }

async function parseEnvelope<T>(response: Response): Promise<ApiResult<T>> {
  const text = await response.text()
  let envelope: ApiEnvelope<T> | undefined
  try {
    envelope = JSON.parse(text) as ApiEnvelope<T>
  } catch {
    envelope = undefined
  }
  if (envelope === undefined) {
    return { ok: false, error: { code: 'io', message: `HTTP ${String(response.status)}` } }
  }
  if (envelope.ok) {
    return { ok: true, data: envelope.data }
  }
  return { ok: false, error: envelope.error }
}

export async function listWorkspaceMarkdownFiles(
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<FileListData>> {
  try {
    const url = `${ROUTES.files}?sessionId=${encodeURIComponent(sessionId)}`
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      signal: signal ?? null,
    })
    return await parseEnvelope<FileListData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function readWorkspaceMarkdownFile(
  sessionId: string,
  filePath: string,
  signal?: AbortSignal,
): Promise<ApiResult<FileReadData>> {
  try {
    const url = `${ROUTES.read}?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(filePath)}`
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
      signal: signal ?? null,
    })
    return await parseEnvelope<FileReadData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function writeWorkspaceMarkdownFile(
  sessionId: string,
  filePath: string,
  content: string,
  options: { expectedVersion?: string; create?: boolean } = {},
  signal?: AbortSignal,
): Promise<ApiResult<FileWriteData>> {
  try {
    const response = await fetch(ROUTES.write, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sessionId,
        path: filePath,
        content,
        ...(options.expectedVersion === undefined ? {} : { expectedVersion: options.expectedVersion }),
        ...(options.create === true ? { create: true } : {}),
      }),
      signal: signal ?? null,
    })
    return await parseEnvelope<FileWriteData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function renameWorkspaceMarkdownFile(
  sessionId: string,
  fromPath: string,
  toPath: string,
  signal?: AbortSignal,
): Promise<ApiResult<FileRenameData>> {
  try {
    const response = await fetch(ROUTES.rename, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sessionId, fromPath, toPath }),
      signal: signal ?? null,
    })
    return await parseEnvelope<FileRenameData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function deleteWorkspaceMarkdownFile(
  sessionId: string,
  filePath: string,
  signal?: AbortSignal,
): Promise<ApiResult<FileDeleteData>> {
  try {
    const response = await fetch(ROUTES.delete, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sessionId, path: filePath }),
      signal: signal ?? null,
    })
    return await parseEnvelope<FileDeleteData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

/**
 * Resolve a Markdown image destination relative to `baseMarkdownPath` into a
 * workspace-relative POSIX path matching host `asset-changed` SSE events.
 * Returns `undefined` for external/inline URLs or paths escaping the workspace.
 */
export function resolveWorkspaceAssetPath(baseMarkdownPath: string, rawSrc: string): string | undefined {
  const trimmed = rawSrc.trim()
  if (trimmed === '' || /^(?:https?:|data:|blob:)/iu.test(trimmed)) return undefined
  const withoutQuery = trimmed.split(/[?#]/u)[0] ?? ''
  if (withoutQuery === '') return undefined
  let decoded = withoutQuery
  try {
    decoded = decodeURIComponent(withoutQuery)
  } catch {
    /* keep raw string if percent-encoding is malformed */
  }
  const normalizedSrc = decoded.replaceAll('\\', '/')
  if (normalizedSrc.includes('\0')) return undefined

  const baseNorm = baseMarkdownPath.trim().replaceAll('\\', '/').replace(/^\/+/u, '')
  const baseSlash = baseNorm.lastIndexOf('/')
  const baseDir = baseSlash === -1 ? '' : baseNorm.slice(0, baseSlash)

  const combined = normalizedSrc.startsWith('/')
    ? normalizedSrc.replace(/^\/+/u, '')
    : baseDir === ''
      ? normalizedSrc
      : `${baseDir}/${normalizedSrc}`

  const segments: string[] = []
  for (const part of combined.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (segments.length === 0) return undefined
      segments.pop()
    } else {
      segments.push(part)
    }
  }
  return segments.length === 0 ? undefined : segments.join('/')
}

export function buildAssetImageUrl(
  sessionId: string,
  baseMarkdownPath: string,
  src: string,
  version?: string,
): string | undefined {
  const trimmed = src.trim()
  if (trimmed === '') return undefined
  if (/^(?:https?:|data:|blob:)/iu.test(trimmed)) return trimmed
  const base = `${ROUTES.asset}?sessionId=${encodeURIComponent(sessionId)}&file=${encodeURIComponent(baseMarkdownPath)}&src=${encodeURIComponent(trimmed)}`
  return version === undefined || version === '' ? base : `${base}&v=${encodeURIComponent(version)}`
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('error', () => { reject(reader.error ?? new Error('Unable to read image')) })
    reader.addEventListener('load', () => {
      const result = String(reader.result ?? '')
      const comma = result.indexOf(',')
      resolve(comma === -1 ? result : result.slice(comma + 1))
    })
    reader.readAsDataURL(file)
  })
}

export async function uploadWorkspaceImage(
  sessionId: string,
  filePath: string,
  file: File,
  signal?: AbortSignal,
): Promise<ApiResult<ImageUploadData>> {
  try {
    const dataBase64 = await fileToBase64(file)
    const response = await fetch(ROUTES.uploadImage, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sessionId,
        filePath,
        fileName: file.name || 'image.png',
        mimeType: file.type || 'image/png',
        dataBase64,
      }),
      signal: signal ?? null,
    })
    return await parseEnvelope<ImageUploadData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function exportMarkdownToWorkspace(
  sessionId: string,
  filePath: string,
  content: string,
  format: ExportFormat,
  signal?: AbortSignal,
): Promise<ApiResult<ExportSaveData>> {
  try {
    const response = await fetch(ROUTES.export, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sessionId,
        filePath,
        content,
        format,
        mode: 'save',
      }),
      signal: signal ?? null,
    })
    return await parseEnvelope<ExportSaveData>(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

function defaultExportFileName(filePath: string, format: ExportFormat): string {
  const base = filePath.split('/').at(-1) ?? 'document'
  const stem = base.replace(/\.m(?:d|arkdown)$/iu, '') || 'document'
  return `${stem}.${format}`
}

function parseContentDispositionFileName(header: string | null): string | undefined {
  if (header === null || header === '') return undefined
  const utf8Match = /filename\*\s*=\s*UTF-8''([^;\r\n]+)/iu.exec(header)
  if (utf8Match?.[1] !== undefined) {
    try {
      return decodeURIComponent(utf8Match[1].trim())
    } catch {
      /* ignore malformed encoding */
    }
  }
  const plainMatch = /filename\s*=\s*"([^"]+)"/iu.exec(header)
  return plainMatch?.[1]?.trim() || undefined
}

export async function exportMarkdownDownload(
  sessionId: string,
  filePath: string,
  content: string,
  format: ExportFormat,
  signal?: AbortSignal,
): Promise<ApiResult<ExportDownloadData>> {
  try {
    const response = await fetch(ROUTES.export, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        filePath,
        content,
        format,
        mode: 'download',
      }),
      signal: signal ?? null,
    })
    if (!response.ok) {
      return await parseEnvelope<ExportDownloadData>(response)
    }
    const blob = await response.blob()
    const fileName = parseContentDispositionFileName(response.headers.get('content-disposition'))
      ?? defaultExportFileName(filePath, format)
    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = fileName
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => { URL.revokeObjectURL(objectUrl) }, 1000)
    return { ok: true, data: { format, fileName, bytes: blob.size } }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { code: 'aborted', message: 'aborted' } }
    }
    return { ok: false, error: { code: 'io', message: error instanceof Error ? error.message : String(error) } }
  }
}

export async function exportMarkdownDocxToWorkspace(
  sessionId: string,
  filePath: string,
  content: string,
  signal?: AbortSignal,
): Promise<ApiResult<ExportDocxSaveData>> {
  return await exportMarkdownToWorkspace(sessionId, filePath, content, 'docx', signal)
}

export async function exportMarkdownDocxDownload(
  sessionId: string,
  filePath: string,
  content: string,
  signal?: AbortSignal,
): Promise<ApiResult<ExportDocxDownloadData>> {
  return await exportMarkdownDownload(sessionId, filePath, content, 'docx', signal)
}

export async function consumeWorkspaceEvents(
  sessionId: string,
  signal: AbortSignal,
  onEvent: (event: MarkdownSseEvent) => void,
): Promise<void> {
  const url = `${ROUTES.events}?sessionId=${encodeURIComponent(sessionId)}`
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: { accept: 'text/event-stream' },
    signal,
  })
  if (!response.ok || response.body === null) {
    throw new Error(`events HTTP ${String(response.status)}`)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const data = frame
          .split(/\r?\n/u)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart())
          .join('\n')
        if (data !== '') {
          try {
            onEvent(JSON.parse(data) as MarkdownSseEvent)
          } catch {
            /* ignore malformed SSE frames */
          }
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}
