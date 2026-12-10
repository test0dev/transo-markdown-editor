import ExcelJS from 'exceljs'
import type { Code, Heading, List, Paragraph, RootContent } from 'mdast'
import { parseMarkdown } from '../parser.ts'
import type { ExportOptions, Exporter } from '../types.ts'
import { collectTables, extractPlainText } from '../utils/ast.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'

/** Sanitize and deduplicate an Excel worksheet name (max 31 chars, no []:*?/\). */
function makeUniqueSheetName(raw: string, used: Set<string>, fallback: string): string {
  const cleaned = raw.replace(/[[\]:*?/\\]+/gu, ' ').replace(/\s+/gu, ' ').trim() || fallback
  const base = cleaned.slice(0, 28).trim() || fallback
  let candidate = base
  let suffix = 2
  while (used.has(candidate.toLowerCase())) {
    const tag = ` (${suffix++})`
    candidate = `${base.slice(0, 31 - tag.length)}${tag}`
  }
  used.add(candidate.toLowerCase())
  return candidate
}

/** Parse plain numeric strings into numbers for Excel calculations while preserving strings with units/leading zeros. */
function coerceCellValue(raw: string): string | number {
  const trimmed = raw.trim()
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(trimmed)) {
    const num = Number(trimmed)
    if (Number.isSafeInteger(num) || (Number.isFinite(num) && Math.abs(num) < 1e12)) {
      return num
    }
  }
  return trimmed
}

/** Approximate display width accounting for wide CJK characters. */
function estimateDisplayWidth(value: string): number {
  let width = 0
  for (const ch of value) {
    width += ch.charCodeAt(0) > 0xff ? 2 : 1
  }
  return width
}

function styleHeaderRow(row: ExcelJS.Row): void {
  row.height = 24
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FF0F172A' }, size: 11 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    }
    cell.alignment = { vertical: 'middle', horizontal: cell.alignment?.horizontal ?? 'left', wrapText: true }
  })
}

function styleDataRow(row: ExcelJS.Row, rowIndex: number): void {
  const fillColor = rowIndex % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF'
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { color: { argb: 'FF1E293B' }, size: 10.5 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillColor } }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    }
    cell.alignment = { vertical: 'top', horizontal: cell.alignment?.horizontal ?? 'left', wrapText: true }
  })
}

function flattenDocumentOutline(
  nodes: readonly RootContent[],
  mathBlocks: ReadonlyMap<string, string>,
): Array<{ section: string; type: string; content: string }> {
  const rows: Array<{ section: string; type: string; content: string }> = []
  let currentSection = '概述'

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const h = node as Heading
        const title = extractPlainText(h, mathBlocks)
        if (title !== '') {
          currentSection = title
          rows.push({ section: currentSection, type: `H${h.depth}`, content: title })
        }
        break
      }
      case 'paragraph': {
        const text = extractPlainText(node as Paragraph, mathBlocks)
        if (text !== '') {
          rows.push({ section: currentSection, type: '段落', content: text })
        }
        break
      }
      case 'list': {
        const list = node as List
        list.children.forEach((item, idx) => {
          const prefix = item.checked === true
            ? '[x] '
            : item.checked === false
              ? '[ ] '
              : list.ordered === true
                ? `${idx + 1}. `
                : '• '
          const text = extractPlainText(item, mathBlocks)
          if (text !== '') {
            rows.push({ section: currentSection, type: '列表', content: `${prefix}${text}` })
          }
        })
        break
      }
      case 'blockquote': {
        const text = extractPlainText(node, mathBlocks)
        if (text !== '') {
          rows.push({ section: currentSection, type: '引用', content: text })
        }
        break
      }
      case 'code': {
        const code = node as Code
        const label = code.lang ? `代码 (${code.lang})` : '代码'
        rows.push({ section: currentSection, type: label, content: code.value })
        break
      }
      case 'table': {
        rows.push({ section: currentSection, type: '表格', content: '（详见独立表格工作表）' })
        break
      }
      default:
        break
    }
  }

  return rows
}

export const xlsxExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.xlsx,
  async export(markdown: string, options: ExportOptions = {}): Promise<Buffer> {
    const { ast, mathBlocks } = parseMarkdown(markdown)
    const tables = collectTables(ast, mathBlocks)

    const ExcelRuntime = (ExcelJS as unknown as { default?: typeof ExcelJS }).default ?? ExcelJS
    const workbook = new ExcelRuntime.Workbook()
    workbook.creator = 'Transo Markdown Editor'
    workbook.created = new Date()
    workbook.title = options.title ?? 'Markdown Export'

    const usedNames = new Set<string>()

    // 1. Export each GFM table as a dedicated styled worksheet
    tables.forEach((table, tableIdx) => {
      const sheetName = makeUniqueSheetName(
        table.heading ?? `Table ${tableIdx + 1}`,
        usedNames,
        `Table ${tableIdx + 1}`,
      )
      const sheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', ySplit: 1 }],
      })

      const colCount = Math.max(table.headers.length, ...table.rows.map(r => r.length), 1)
      const colWidths = Array.from({ length: colCount }, () => 12)

      const headerValues = Array.from({ length: colCount }, (_, i) => table.headers[i] ?? `Column ${i + 1}`)
      headerValues.forEach((val, i) => {
        colWidths[i] = Math.max(colWidths[i]!, Math.min(54, estimateDisplayWidth(val) + 4))
      })
      const headerRow = sheet.addRow(headerValues)
      table.align.forEach((align, i) => {
        if (align !== null) {
          headerRow.getCell(i + 1).alignment = { horizontal: align, vertical: 'middle', wrapText: true }
        }
      })
      styleHeaderRow(headerRow)

      table.rows.forEach((rowCells, rIdx) => {
        const coerced = Array.from({ length: colCount }, (_, i) => {
          const text = rowCells[i] ?? ''
          colWidths[i] = Math.max(colWidths[i]!, Math.min(58, estimateDisplayWidth(text) + 4))
          return coerceCellValue(text)
        })
        const dataRow = sheet.addRow(coerced)
        table.align.forEach((align, i) => {
          if (align !== null) {
            dataRow.getCell(i + 1).alignment = { horizontal: align, vertical: 'top', wrapText: true }
          }
        })
        styleDataRow(dataRow, rIdx)
      })

      sheet.columns = colWidths.map(width => ({ width }))
    })

    // 2. Always include a structured Document Outline worksheet (or primary sheet if no tables exist)
    const outlineRows = flattenDocumentOutline(ast.children, mathBlocks)
    const outlineSheetName = makeUniqueSheetName(
      tables.length === 0 ? (options.title ?? '文档内容') : '文档结构',
      usedNames,
      'Document',
    )
    const outlineSheet = workbook.addWorksheet(outlineSheetName, {
      views: [{ state: 'frozen', ySplit: 1 }],
    })
    outlineSheet.columns = [
      { header: '章节', key: 'section', width: 28 },
      { header: '类型', key: 'type', width: 14 },
      { header: '内容', key: 'content', width: 72 },
    ]
    styleHeaderRow(outlineSheet.getRow(1))
    outlineRows.forEach((item, idx) => {
      const row = outlineSheet.addRow(item)
      styleDataRow(row, idx)
    })

    const arrayBuffer = await workbook.xlsx.writeBuffer()
    return Buffer.from(arrayBuffer)
  },
}
