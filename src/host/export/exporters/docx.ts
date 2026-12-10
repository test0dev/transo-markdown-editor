import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Math as DocxMath,
  MathRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  type FileChild,
  type ParagraphChild,
} from 'docx'
import type {
  Blockquote,
  Code,
  Heading,
  List,
  Paragraph as MdParagraph,
  PhrasingContent,
  RootContent,
  Table as MdTable,
} from 'mdast'
import { parseMarkdown } from '../parser.ts'
import type { ExportOptions, Exporter, ResolvedExportImage } from '../types.ts'
import { decodeHtmlEntities, prettifyLatex, splitInlineMath } from '../utils/ast.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'
import { fitWithinBounds, readImageDimensions, resolveImageData, SVG_FALLBACK_PNG } from '../utils/image.ts'

interface RunStyle {
  readonly bold?: boolean
  readonly italics?: boolean
  readonly strike?: boolean
  readonly underline?: boolean
  readonly code?: boolean
  readonly highlight?: boolean
  readonly subScript?: boolean
  readonly superScript?: boolean
}

const FONT_BODY = { name: 'Calibri', eastAsia: 'PingFang SC' }
const FONT_CODE = { name: 'Consolas', eastAsia: 'PingFang SC' }

function makeTextRuns(rawText: string, style: RunStyle): ParagraphChild[] {
  const decoded = decodeHtmlEntities(rawText)
  if (style.code) {
    return [
      new TextRun({
        text: decoded,
        font: FONT_CODE,
        size: 19,
        bold: style.bold,
        italics: style.italics,
        strike: style.strike,
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
      }),
    ]
  }
  const segments = splitInlineMath(decoded)
  const runs: ParagraphChild[] = []
  for (const seg of segments) {
    if (seg.kind === 'math') {
      runs.push(
        new DocxMath({
          children: [new MathRun(prettifyLatex(seg.value))],
        }),
      )
    } else {
      runs.push(
        new TextRun({
          text: seg.value,
          font: FONT_BODY,
          bold: style.bold,
          italics: style.italics,
          strike: style.strike,
          underline: style.underline ? { type: UnderlineType.SINGLE } : undefined,
          highlight: style.highlight ? 'yellow' : undefined,
          subScript: style.subScript,
          superScript: style.superScript,
        }),
      )
    }
  }
  return runs
}

function buildImageRun(resolved: ResolvedExportImage, alt: string): ImageRun | undefined {
  const dims = readImageDimensions(resolved.bytes, resolved.mimeType)
  const transformation = fitWithinBounds(dims.width, dims.height, 540, 420)
  const altText = { name: alt || 'image', title: alt || 'image', description: alt || 'image' }

  switch (resolved.mimeType) {
    case 'image/png':
      return new ImageRun({ type: 'png', data: resolved.bytes, transformation, altText })
    case 'image/jpeg':
    case 'image/jpg':
      return new ImageRun({ type: 'jpg', data: resolved.bytes, transformation, altText })
    case 'image/gif':
      return new ImageRun({ type: 'gif', data: resolved.bytes, transformation, altText })
    case 'image/bmp':
      return new ImageRun({ type: 'bmp', data: resolved.bytes, transformation, altText })
    case 'image/svg+xml':
      return new ImageRun({
        type: 'svg',
        data: resolved.bytes,
        fallback: { type: 'png', data: SVG_FALLBACK_PNG },
        transformation,
        altText,
      })
    default:
      return undefined
  }
}

async function convertPhrasing(
  nodes: readonly PhrasingContent[],
  baseStyle: RunStyle,
  resolveImage?: ExportOptions['resolveImage'],
): Promise<ParagraphChild[]> {
  const out: ParagraphChild[] = []
  let activeSub = baseStyle.subScript ?? false
  let activeSup = baseStyle.superScript ?? false
  let activeUnderline = baseStyle.underline ?? false
  let activeHighlight = baseStyle.highlight ?? false

  const currentStyle = (): RunStyle => ({
    ...baseStyle,
    subScript: activeSub || undefined,
    superScript: activeSup || undefined,
    underline: activeUnderline || undefined,
    highlight: activeHighlight || undefined,
  })

  for (const node of nodes) {
    switch (node.type) {
      case 'text': {
        const value = node.value
        const highlightPattern = /==([^=\n]+?)==/gu
        let lastIndex = 0
        let match = highlightPattern.exec(value)
        if (match === null) {
          out.push(...makeTextRuns(value, currentStyle()))
        } else {
          while (match !== null) {
            if (match.index > lastIndex) {
              out.push(...makeTextRuns(value.slice(lastIndex, match.index), currentStyle()))
            }
            out.push(...makeTextRuns(match[1]!, { ...currentStyle(), highlight: true }))
            lastIndex = match.index + match[0].length
            match = highlightPattern.exec(value)
          }
          if (lastIndex < value.length) {
            out.push(...makeTextRuns(value.slice(lastIndex), currentStyle()))
          }
        }
        break
      }

      case 'strong':
        out.push(...(await convertPhrasing(node.children, { ...currentStyle(), bold: true }, resolveImage)))
        break

      case 'emphasis':
        out.push(...(await convertPhrasing(node.children, { ...currentStyle(), italics: true }, resolveImage)))
        break

      case 'delete':
        out.push(...(await convertPhrasing(node.children, { ...currentStyle(), strike: true }, resolveImage)))
        break

      case 'inlineCode':
        out.push(...makeTextRuns(node.value, { ...currentStyle(), code: true }))
        break

      case 'break':
        out.push(new TextRun({ break: 1 }))
        break

      case 'link': {
        const innerRuns = await convertPhrasing(
          node.children,
          { ...currentStyle(), underline: true },
          resolveImage,
        )
        const children = innerRuns.length > 0
          ? innerRuns
          : [new TextRun({ text: node.url, font: FONT_BODY, color: '2563EB', underline: { type: UnderlineType.SINGLE } })]
        if (/^(?:https?:|mailto:)/iu.test(node.url)) {
          out.push(new ExternalHyperlink({ link: node.url, children }))
        } else {
          out.push(...children)
        }
        break
      }

      case 'image': {
        const resolved = await resolveImageData(node.url, resolveImage)
        const imageRun = resolved === undefined ? undefined : buildImageRun(resolved, node.alt || '')
        if (imageRun !== undefined) {
          out.push(imageRun)
        } else {
          out.push(new TextRun({ text: `[图片: ${node.alt || node.url}]`, font: FONT_BODY, italics: true, color: '6B7280' }))
        }
        break
      }

      case 'html': {
        const raw = node.value.trim().toLowerCase()
        if (raw === '<sub>') activeSub = true
        else if (raw === '</sub>') activeSub = false
        else if (raw === '<sup>') activeSup = true
        else if (raw === '</sup>') activeSup = false
        else if (raw === '<u>') activeUnderline = true
        else if (raw === '</u>') activeUnderline = false
        else if (raw === '<mark>') activeHighlight = true
        else if (raw === '</mark>') activeHighlight = false
        else if (/^<br\s*\/?>$/iu.test(raw)) out.push(new TextRun({ break: 1 }))
        break
      }

      default:
        break
    }
  }

  return out
}

function headingLevelForDepth(depth: number): (typeof HeadingLevel)[keyof typeof HeadingLevel] {
  switch (depth) {
    case 1: return HeadingLevel.HEADING_1
    case 2: return HeadingLevel.HEADING_2
    case 3: return HeadingLevel.HEADING_3
    case 4: return HeadingLevel.HEADING_4
    case 5: return HeadingLevel.HEADING_5
    default: return HeadingLevel.HEADING_6
  }
}

function tableAlignment(align: 'left' | 'center' | 'right' | null | undefined): (typeof AlignmentType)[keyof typeof AlignmentType] {
  if (align === 'center') return AlignmentType.CENTER
  if (align === 'right') return AlignmentType.RIGHT
  return AlignmentType.LEFT
}

async function convertBlocks(
  nodes: readonly RootContent[],
  mathBlocks: ReadonlyMap<string, string>,
  resolveImage?: ExportOptions['resolveImage'],
  listDepth = 0,
): Promise<FileChild[]> {
  const children: FileChild[] = []

  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const h = node as Heading
        const runs = await convertPhrasing(h.children, { bold: true }, resolveImage)
        children.push(
          new Paragraph({
            heading: headingLevelForDepth(h.depth),
            spacing: { before: h.depth <= 2 ? 280 : 200, after: 120 },
            border: h.depth === 1
              ? { bottom: { color: 'E5E7EB', space: 4, style: BorderStyle.SINGLE, size: 6 } }
              : undefined,
            children: runs,
          }),
        )
        break
      }

      case 'paragraph': {
        const p = node as MdParagraph
        if (p.children.length === 1 && p.children[0]!.type === 'text') {
          const maybeToken = p.children[0]!.value.trim()
          const blockLatex = mathBlocks.get(maybeToken)
          if (blockLatex !== undefined) {
            children.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 160, after: 160 },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
                children: [new DocxMath({ children: [new MathRun(prettifyLatex(blockLatex))] })],
              }),
            )
            break
          }
        }
        const runs = await convertPhrasing(p.children, {}, resolveImage)
        if (runs.length > 0) {
          children.push(
            new Paragraph({
              spacing: { before: 60, after: 120, line: 340 },
              children: runs,
            }),
          )
        }
        break
      }

      case 'blockquote': {
        const bq = node as Blockquote
        for (const sub of bq.children) {
          if (sub.type === 'paragraph') {
            const runs = await convertPhrasing(sub.children, { italics: true }, resolveImage)
            children.push(
              new Paragraph({
                indent: { left: 420 },
                border: { left: { color: '2563EB', space: 10, style: BorderStyle.SINGLE, size: 18 } },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
                spacing: { before: 80, after: 100, line: 320 },
                children: runs,
              }),
            )
          } else {
            children.push(...(await convertBlocks([sub], mathBlocks, resolveImage, listDepth)))
          }
        }
        break
      }

      case 'code': {
        const code = node as Code
        const codeLines = code.value.replace(/\r\n?/gu, '\n').split('\n')
        const runs: TextRun[] = []
        if (code.lang !== null && code.lang !== undefined && code.lang.trim() !== '') {
          runs.push(
            new TextRun({
              text: code.lang.trim().toUpperCase(),
              font: FONT_CODE,
              size: 16,
              bold: true,
              color: '6B7280',
            }),
          )
          runs.push(new TextRun({ break: 1 }))
        }
        codeLines.forEach((line, idx) => {
          if (idx > 0) runs.push(new TextRun({ break: 1 }))
          runs.push(
            new TextRun({
              text: line.replace(/ /gu, '\u00A0'),
              font: FONT_CODE,
              size: 19,
              color: '1F2937',
            }),
          )
        })
        children.push(
          new Paragraph({
            spacing: { before: 120, after: 140, line: 280 },
            indent: { left: 160, right: 160 },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
            border: {
              top: { color: 'E5E7EB', space: 6, style: BorderStyle.SINGLE, size: 4 },
              bottom: { color: 'E5E7EB', space: 6, style: BorderStyle.SINGLE, size: 4 },
              left: { color: 'E5E7EB', space: 8, style: BorderStyle.SINGLE, size: 4 },
              right: { color: 'E5E7EB', space: 8, style: BorderStyle.SINGLE, size: 4 },
            },
            children: runs,
          }),
        )
        break
      }

      case 'list': {
        const list = node as List
        const level = Math.min(listDepth, 3)
        for (const item of list.children) {
          const [firstBlock, ...restBlocks] = item.children
          const firstRuns = firstBlock?.type === 'paragraph'
            ? await convertPhrasing(firstBlock.children, {}, resolveImage)
            : []

          if (item.checked === true || item.checked === false) {
            const checkbox = item.checked ? '☑ ' : '☐ '
            children.push(
              new Paragraph({
                indent: { left: 360 * (level + 1) },
                spacing: { before: 40, after: 60, line: 320 },
                children: [new TextRun({ text: checkbox, font: FONT_BODY }), ...firstRuns],
              }),
            )
          } else {
            children.push(
              new Paragraph({
                numbering: {
                  reference: list.ordered === true ? 'tme-ordered-list' : 'tme-bullet-list',
                  level,
                },
                spacing: { before: 40, after: 60, line: 320 },
                children: firstRuns,
              }),
            )
          }

          if (firstBlock !== undefined && firstBlock.type !== 'paragraph') {
            children.push(...(await convertBlocks([firstBlock], mathBlocks, resolveImage, listDepth + 1)))
          }
          if (restBlocks.length > 0) {
            children.push(...(await convertBlocks(restBlocks, mathBlocks, resolveImage, listDepth + 1)))
          }
        }
        break
      }

      case 'table': {
        const tbl = node as MdTable
        const [headerRow, ...bodyRows] = tbl.children
        if (headerRow === undefined) break
        const colCount = Math.max(1, headerRow.children.length)
        const cellBorder = {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
        }
        const cellMargins = { top: 80, bottom: 80, left: 120, right: 120 }

        const headerCells = await Promise.all(
          headerRow.children.map(async (cell, colIdx) => {
            const runs = await convertPhrasing(cell.children, { bold: true }, resolveImage)
            return new TableCell({
              borders: cellBorder,
              margins: cellMargins,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
              children: [
                new Paragraph({
                  alignment: tableAlignment(tbl.align?.[colIdx]),
                  spacing: { before: 20, after: 20 },
                  children: runs,
                }),
              ],
            })
          }),
        )

        const dataRows = await Promise.all(
          bodyRows.map(async (row) => {
            const cells = await Promise.all(
              Array.from({ length: colCount }, async (_, colIdx) => {
                const cell = row.children[colIdx]
                const runs = cell === undefined ? [] : await convertPhrasing(cell.children, {}, resolveImage)
                return new TableCell({
                  borders: cellBorder,
                  margins: cellMargins,
                  children: [
                    new Paragraph({
                      alignment: tableAlignment(tbl.align?.[colIdx]),
                      spacing: { before: 20, after: 20 },
                      children: runs,
                    }),
                  ],
                })
              }),
            )
            return new TableRow({ children: cells })
          }),
        )

        children.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [new TableRow({ tableHeader: true, children: headerCells }), ...dataRows],
          }),
        )
        children.push(new Paragraph({ spacing: { before: 0, after: 100 }, children: [] }))
        break
      }

      case 'thematicBreak':
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 160 },
            border: { bottom: { color: 'D1D5DB', space: 1, style: BorderStyle.SINGLE, size: 6 } },
            children: [],
          }),
        )
        break

      case 'html': {
        const plain = decodeHtmlEntities(node.value.replace(/<[^>]+>/gu, '').trim())
        if (plain !== '') {
          children.push(
            new Paragraph({
              spacing: { before: 60, after: 100 },
              children: [new TextRun({ text: plain, font: FONT_BODY })],
            }),
          )
        }
        break
      }

      default:
        break
    }
  }

  return children
}

export async function markdownToDocxBuffer(
  markdown: string,
  options: ExportOptions = {},
): Promise<Buffer> {
  const { ast, mathBlocks } = parseMarkdown(markdown)
  const docChildren = await convertBlocks(ast.children, mathBlocks, options.resolveImage)

  const doc = new Document({
    title: options.title ?? 'Markdown Export',
    creator: 'Transo Markdown Editor',
    styles: {
      default: {
        document: {
          run: { font: FONT_BODY, size: 22, color: '1F2937' },
        },
        heading1: {
          run: { font: FONT_BODY, size: 36, bold: true, color: '111827' },
        },
        heading2: {
          run: { font: FONT_BODY, size: 30, bold: true, color: '111827' },
        },
        heading3: {
          run: { font: FONT_BODY, size: 26, bold: true, color: '1F2937' },
        },
        heading4: {
          run: { font: FONT_BODY, size: 23, bold: true, color: '374151' },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: 'tme-bullet-list',
          levels: [0, 1, 2, 3].map(level => ({
            level,
            format: LevelFormat.BULLET,
            text: level === 0 ? '•' : level === 1 ? '◦' : '▪',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420 * (level + 1), hanging: 240 } } },
          })),
        },
        {
          reference: 'tme-ordered-list',
          levels: [0, 1, 2, 3].map(level => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420 * (level + 1), hanging: 240 } } },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children: docChildren.length > 0 ? docChildren : [new Paragraph({ children: [] })],
      },
    ],
  })

  return await Packer.toBuffer(doc)
}

export const docxExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.docx,
  async export(markdown: string, options: ExportOptions = {}): Promise<Buffer> {
    return await markdownToDocxBuffer(markdown, options)
  },
}
