import { getExporter, listExporters } from './registry.ts'
import type { ExportFormat, ExportOptions, Exporter } from './types.ts'

export { markdownToDocxBuffer } from './exporters/docx.ts'
export { renderMarkdownToStandaloneHtml } from './exporters/html.ts'
export { parseMarkdown } from './parser.ts'
export { getExporter, listExporters }
export { buildContentDisposition, EXPORT_FORMAT_SPECS, sanitizeDownloadStem } from './utils/file.ts'
export type { ExportFormat, ExportOptions, Exporter, ParsedMarkdown, ResolvedExportImage } from './types.ts'

export interface ExportResult {
  readonly format: ExportFormat
  readonly extension: string
  readonly mimeType: string
  readonly buffer: Buffer
}

export async function exportMarkdown(
  format: ExportFormat,
  markdown: string,
  options: ExportOptions = {},
): Promise<ExportResult> {
  const exporter = getExporter(format)
  const buffer = await exporter.export(markdown, options)
  return {
    format: exporter.format,
    extension: exporter.extension,
    mimeType: exporter.mimeType,
    buffer,
  }
}
