import type { Exporter } from '../types.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'

export const markdownExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.md,
  async export(markdown: string): Promise<Buffer> {
    return Buffer.from(markdown, 'utf8')
  },
}
