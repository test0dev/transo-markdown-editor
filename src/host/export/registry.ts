import { docxExporter } from './exporters/docx.ts'
import { htmlExporter } from './exporters/html.ts'
import { markdownExporter } from './exporters/markdown.ts'
import { pdfExporter } from './exporters/pdf.ts'
import { pptxExporter } from './exporters/pptx.ts'
import { xlsxExporter } from './exporters/xlsx.ts'
import type { ExportFormat, Exporter } from './types.ts'

const exporters = new Map<ExportFormat, Exporter>([
  [markdownExporter.format, markdownExporter],
  [docxExporter.format, docxExporter],
  [xlsxExporter.format, xlsxExporter],
  [pptxExporter.format, pptxExporter],
  [pdfExporter.format, pdfExporter],
  [htmlExporter.format, htmlExporter],
])

export function getExporter(format: ExportFormat): Exporter {
  const exporter = exporters.get(format)
  if (exporter === undefined) {
    throw new Error(`Unsupported export format: ${String(format)}`)
  }
  return exporter
}

export function listExporters(): readonly Exporter[] {
  return [...exporters.values()]
}
