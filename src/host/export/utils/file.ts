import type { ExportFormat } from '../types.ts'

export interface ExportFormatSpec {
  readonly format: ExportFormat
  readonly extension: string
  readonly mimeType: string
}

export const EXPORT_FORMAT_SPECS: Record<ExportFormat, ExportFormatSpec> = {
  md: {
    format: 'md',
    extension: '.md',
    mimeType: 'text/markdown; charset=utf-8',
  },
  docx: {
    format: 'docx',
    extension: '.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  xlsx: {
    format: 'xlsx',
    extension: '.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  pptx: {
    format: 'pptx',
    extension: '.pptx',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  pdf: {
    format: 'pdf',
    extension: '.pdf',
    mimeType: 'application/pdf',
  },
  html: {
    format: 'html',
    extension: '.html',
    mimeType: 'text/html; charset=utf-8',
  },
}

export function sanitizeDownloadStem(stem: string): string {
  const cleaned = stem.replace(/[\\/:*?"<>|\r\n]+/gu, '_').trim()
  return cleaned === '' ? 'document' : cleaned
}

export function buildContentDisposition(stem: string, extension: string): string {
  const safeStem = sanitizeDownloadStem(stem)
  const utf8Name = `${safeStem}${extension}`
  const asciiStem = safeStem.replace(/[^\x20-\x7E]/gu, '_').replace(/["\\]/gu, '_').trim() || 'document'
  const asciiFallback = `${asciiStem}${extension}`
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`
}
