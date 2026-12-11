export const PLUGIN_ID = 'transo-markdown-editor'
export const PACKAGE_ID = '@transo/transo-markdown-editor'
export const TAB_KIND = 'transo-markdown-editor'

export const ROUTES = {
  files: '/api/transo-markdown-editor/files',
  read: '/api/transo-markdown-editor/read',
  write: '/api/transo-markdown-editor/write',
  rename: '/api/transo-markdown-editor/rename',
  delete: '/api/transo-markdown-editor/delete',
  asset: '/api/transo-markdown-editor/asset',
  uploadImage: '/api/transo-markdown-editor/upload-image',
  export: '/api/transo-markdown-editor/export',
  exportDocx: '/api/transo-markdown-editor/export-docx',
  mermaidVendor: '/api/transo-markdown-editor/vendor/mermaid.min.js',
  events: '/api/transo-markdown-editor/events',
} as const

export const EXPORT_FORMATS = ['md', 'docx', 'xlsx', 'pptx', 'pdf', 'html'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export interface MarkdownFileEntry {
  readonly path: string
  readonly name: string
  readonly directory: string
  readonly mtimeMs: number
  readonly bytes: number
}

export interface FileListData {
  readonly workspaceRoot: string
  readonly files: readonly MarkdownFileEntry[]
  readonly truncated: boolean
}

export interface FileReadData {
  readonly path: string
  readonly absolutePath: string
  readonly name: string
  readonly content: string
  readonly version: string
  readonly mtimeMs: number
  readonly bytes: number
}

export interface FileWriteRequest {
  readonly sessionId: string
  readonly path: string
  readonly content: string
  readonly expectedVersion?: string
  readonly create?: boolean
}

export interface FileWriteData {
  readonly path: string
  readonly absolutePath: string
  readonly version: string
  readonly mtimeMs: number
  readonly bytes: number
}

export interface FileRenameRequest {
  readonly sessionId: string
  readonly fromPath: string
  readonly toPath: string
}

export interface FileRenameData {
  readonly fromPath: string
  readonly path: string
  readonly absolutePath: string
  readonly name: string
}

export interface FileDeleteRequest {
  readonly sessionId: string
  readonly path: string
}

export interface FileDeleteData {
  readonly path: string
}

export interface ImageUploadRequest {
  readonly sessionId: string
  readonly filePath: string
  readonly fileName: string
  readonly mimeType: string
  readonly dataBase64: string
}

export interface ImageUploadData {
  readonly relativeSrc: string
  readonly absolutePath: string
  readonly bytes: number
  readonly mimeType: string
}

export interface ExportRequest {
  readonly sessionId: string
  readonly filePath: string
  readonly content?: string
  readonly format: ExportFormat
  readonly mode: 'download' | 'save'
}

export interface ExportSaveData {
  readonly format: ExportFormat
  readonly path: string
  readonly absolutePath: string
  readonly bytes: number
  readonly mimeType: string
}

export interface ExportDocxRequest {
  readonly sessionId: string
  readonly filePath: string
  readonly content?: string
  readonly mode: 'download' | 'save'
}

export interface ExportDocxSaveData {
  readonly path: string
  readonly absolutePath: string
  readonly bytes: number
}

export interface ApiError {
  readonly code: string
  readonly message: string
  readonly currentVersion?: string
}

export type ApiEnvelope<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ApiError }

export type MarkdownSseEvent =
  | { readonly type: 'hello'; readonly workspaceRoot: string }
  | {
      readonly type: 'file-changed'
      readonly path: string
      readonly version: string
      readonly mtimeMs: number
      readonly bytes: number
    }
  | {
      readonly type: 'asset-changed'
      readonly path: string
      readonly version: string
      readonly mtimeMs: number
      readonly bytes: number
    }
  | { readonly type: 'tree-changed' }
