import type { Root } from 'mdast'
import type { ExportFormat } from '../../shared/protocol.ts'

export type { ExportFormat }

export interface ResolvedExportImage {
  readonly bytes: Uint8Array
  readonly mimeType: string
}

export interface ExportOptions {
  readonly title?: string
  readonly resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>
}

export interface ParsedMarkdown {
  readonly ast: Root
  readonly mathBlocks: ReadonlyMap<string, string>
  readonly preprocessedMarkdown: string
}

export interface Exporter {
  readonly format: ExportFormat
  readonly extension: string
  readonly mimeType: string
  export(markdown: string, options?: ExportOptions): Promise<Buffer>
}
