import PptxGenJS from 'pptxgenjs'
import type { Blockquote, Code, Heading, Image, List, Paragraph, RootContent, Table } from 'mdast'
import { visit } from 'unist-util-visit'
import { parseMarkdown } from '../parser.ts'
import type { ExportOptions, Exporter } from '../types.ts'
import { extractPlainText } from '../utils/ast.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'
import { fitWithinBounds, readImageDimensions, resolveImageData, toImageDataUri } from '../utils/image.ts'

type SlideBlock =
  | { readonly kind: 'subheading'; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'bullets'; readonly items: readonly string[] }
  | { readonly kind: 'quote'; readonly text: string }
  | { readonly kind: 'code'; readonly lang: string; readonly code: string }
  | { readonly kind: 'table'; readonly headers: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly kind: 'image'; readonly url: string; readonly alt: string }

interface SlideDraft {
  readonly title: string
  readonly isCover?: boolean
  subtitle?: string
  readonly blocks: SlideBlock[]
}

const SLIDE_W = 13.333 // inches (16:9 widescreen)
const SLIDE_H = 7.5
const MARGIN_X = 0.7
const CONTENT_W = SLIDE_W - MARGIN_X * 2
const CONTENT_TOP = 1.45
const CONTENT_BOTTOM = 6.85

const COLOR_NAVY = '0F172A'
const COLOR_ACCENT = '2563EB'
const COLOR_BODY = '1E293B'
const COLOR_MUTED = '64748B'
const COLOR_BORDER = 'CBD5E1'
const COLOR_SURFACE = 'F8FAFC'
const COLOR_TABLE_HDR = 'E2E8F0'
const FONT_SANS = 'PingFang SC'
const FONT_MONO = 'Menlo'

function estimateTextHeight(text: string, fontSizePt: number, widthInches: number): number {
  const charsPerLine = Math.max(18, Math.floor((widthInches * 72) / (fontSizePt * 0.72)))
  let lines = 0
  for (const rawLine of text.split('\n')) {
    let weighted = 0
    for (const ch of rawLine) {
      weighted += ch.charCodeAt(0) > 0xff ? 1.7 : 1
    }
    lines += Math.max(1, Math.ceil(weighted / charsPerLine))
  }
  const lineHeightIn = (fontSizePt * 1.42) / 72
  return Math.max(0.32, lines * lineHeightIn + 0.12)
}

function buildSlideDrafts(
  nodes: readonly RootContent[],
  mathBlocks: ReadonlyMap<string, string>,
  fallbackTitle: string,
): SlideDraft[] {
  const slides: SlideDraft[] = []
  let current: SlideDraft | null = null

  const currentSlide = (): SlideDraft | null => current

  const ensureSlide = (title: string): SlideDraft => {
    if (current === null) {
      current = { title, blocks: [] }
      slides.push(current)
    }
    return current
  }

  const startSlide = (title: string, isCover = false): SlideDraft => {
    current = { title, isCover, blocks: [] }
    slides.push(current)
    return current
  }

  for (const node of nodes) {
    if (node.type === 'heading') {
      const h = node as Heading
      const title = extractPlainText(h, mathBlocks) || fallbackTitle
      if (h.depth === 1) {
        startSlide(title, slides.length === 0)
        continue
      }
      if (h.depth === 2) {
        startSlide(title, false)
        continue
      }
      ensureSlide(fallbackTitle).blocks.push({ kind: 'subheading', text: title })
      continue
    }

    if (node.type === 'thematicBreak') {
      current = null
      continue
    }

    if (node.type === 'paragraph') {
      const p = node as Paragraph
      const images: Image[] = []
      visit(p, 'image', (img: Image) => { images.push(img) })
      const text = extractPlainText(p, mathBlocks)

      const active = currentSlide()
      if (active !== null && active.isCover === true && active.subtitle === undefined && active.blocks.length === 0 && text !== '' && images.length === 0) {
        active.subtitle = text
        continue
      }

      const target = ensureSlide(fallbackTitle)
      if (text !== '') {
        target.blocks.push({ kind: 'paragraph', text })
      }
      for (const img of images) {
        target.blocks.push({ kind: 'image', url: img.url, alt: img.alt || '' })
      }
      continue
    }

    if (node.type === 'blockquote') {
      const text = extractPlainText(node as Blockquote, mathBlocks)
      if (text === '') continue
      const active = currentSlide()
      if (active !== null && active.isCover === true && active.subtitle === undefined && active.blocks.length === 0) {
        active.subtitle = text
        continue
      }
      ensureSlide(fallbackTitle).blocks.push({ kind: 'quote', text })
      continue
    }

    if (node.type === 'list') {
      const list = node as List
      const items: string[] = []
      list.children.forEach((item, idx) => {
        const prefix = item.checked === true
          ? '☑ '
          : item.checked === false
            ? '☐ '
            : list.ordered === true
              ? `${idx + 1}. `
              : ''
        const text = extractPlainText(item, mathBlocks)
        if (text !== '') items.push(`${prefix}${text}`)
      })
      if (items.length > 0) {
        ensureSlide(fallbackTitle).blocks.push({ kind: 'bullets', items })
      }
      continue
    }

    if (node.type === 'code') {
      const code = node as Code
      ensureSlide(fallbackTitle).blocks.push({
        kind: 'code',
        lang: code.lang ?? '',
        code: code.value,
      })
      continue
    }

    if (node.type === 'table') {
      const table = node as Table
      const rawRows = table.children.map(row => row.children.map(cell => extractPlainText(cell, mathBlocks)))
      const [headers = [], ...rows] = rawRows
      if (headers.length > 0) {
        ensureSlide(fallbackTitle).blocks.push({ kind: 'table', headers, rows })
      }
      continue
    }
  }

  if (slides.length === 0) {
    slides.push({ title: fallbackTitle, isCover: true, blocks: [] })
  }

  return slides
}

function addSlideChrome(
  slide: PptxGenJS.Slide,
  title: string,
  pageNumber: number,
  continued = false,
): void {
  slide.background = { color: 'FFFFFF' }
  // Top accent bar
  slide.addShape('rect', {
    x: 0,
    y: 0,
    w: SLIDE_W,
    h: 0.08,
    fill: { color: COLOR_ACCENT },
    line: { type: 'none' },
  })
  // Title
  slide.addText(continued ? `${title} (续)` : title, {
    x: MARGIN_X,
    y: 0.32,
    w: CONTENT_W,
    h: 0.72,
    fontFace: FONT_SANS,
    fontSize: 24,
    bold: true,
    color: COLOR_NAVY,
    valign: 'middle',
    breakLine: true,
  })
  // Subtle rule under title
  slide.addShape('line', {
    x: MARGIN_X,
    y: 1.16,
    w: CONTENT_W,
    h: 0,
    line: { color: COLOR_BORDER, width: 0.75 },
  })
  // Footer page number
  slide.addText(String(pageNumber), {
    x: SLIDE_W - 1.2,
    y: SLIDE_H - 0.45,
    w: 0.6,
    h: 0.3,
    fontFace: FONT_SANS,
    fontSize: 10,
    color: COLOR_MUTED,
    align: 'right',
  })
}

export const pptxExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.pptx,
  async export(markdown: string, options: ExportOptions = {}): Promise<Buffer> {
    const PptxCtor = (PptxGenJS as unknown as { default?: typeof PptxGenJS }).default ?? PptxGenJS
    const pptx = new PptxCtor()
    pptx.layout = 'LAYOUT_WIDE'
    pptx.author = 'Transo Markdown Editor'
    pptx.title = options.title ?? 'Markdown Presentation'

    const { ast, mathBlocks } = parseMarkdown(markdown)
    const fallbackTitle = options.title?.trim() || 'Markdown Presentation'
    const drafts = buildSlideDrafts(ast.children, mathBlocks, fallbackTitle)

    let pageNum = 0

    for (const draft of drafts) {
      if (draft.isCover && draft.blocks.length === 0) {
        pageNum += 1
        const cover = pptx.addSlide()
        cover.background = { color: 'FFFFFF' }
        cover.addShape('rect', {
          x: 0,
          y: 0,
          w: 0.28,
          h: SLIDE_H,
          fill: { color: COLOR_ACCENT },
          line: { type: 'none' },
        })
        cover.addText(draft.title, {
          x: 1.1,
          y: 2.1,
          w: 11.2,
          h: 1.8,
          fontFace: FONT_SANS,
          fontSize: 36,
          bold: true,
          color: COLOR_NAVY,
          valign: 'middle',
        })
        if (draft.subtitle !== undefined && draft.subtitle !== '') {
          cover.addText(draft.subtitle, {
            x: 1.1,
            y: 4.05,
            w: 10.6,
            h: 1.6,
            fontFace: FONT_SANS,
            fontSize: 16,
            color: COLOR_MUTED,
            valign: 'top',
          })
        }
        continue
      }

      // If cover slide ALSO had immediate body blocks, create cover first then body slides
      if (draft.isCover && draft.blocks.length > 0) {
        pageNum += 1
        const cover = pptx.addSlide()
        cover.background = { color: 'FFFFFF' }
        cover.addShape('rect', {
          x: 0,
          y: 0,
          w: 0.28,
          h: SLIDE_H,
          fill: { color: COLOR_ACCENT },
          line: { type: 'none' },
        })
        cover.addText(draft.title, {
          x: 1.1,
          y: 2.2,
          w: 11.2,
          h: 1.7,
          fontFace: FONT_SANS,
          fontSize: 36,
          bold: true,
          color: COLOR_NAVY,
          valign: 'middle',
        })
        if (draft.subtitle !== undefined && draft.subtitle !== '') {
          cover.addText(draft.subtitle, {
            x: 1.1,
            y: 4.1,
            w: 10.6,
            h: 1.5,
            fontFace: FONT_SANS,
            fontSize: 16,
            color: COLOR_MUTED,
            valign: 'top',
          })
        }
      }

      let slide = pptx.addSlide()
      pageNum += 1
      addSlideChrome(slide, draft.title, pageNum, false)
      let cursorY = CONTENT_TOP

      const nextPage = (): void => {
        slide = pptx.addSlide()
        pageNum += 1
        addSlideChrome(slide, draft.title, pageNum, true)
        cursorY = CONTENT_TOP
      }

      for (const block of draft.blocks) {
        switch (block.kind) {
          case 'subheading': {
            const h = 0.42
            if (cursorY + h > CONTENT_BOTTOM) nextPage()
            slide.addText(block.text, {
              x: MARGIN_X,
              y: cursorY,
              w: CONTENT_W,
              h,
              fontFace: FONT_SANS,
              fontSize: 16,
              bold: true,
              color: COLOR_ACCENT,
              valign: 'middle',
            })
            cursorY += h + 0.08
            break
          }

          case 'paragraph': {
            const h = Math.min(2.6, estimateTextHeight(block.text, 14, CONTENT_W))
            if (cursorY + h > CONTENT_BOTTOM) nextPage()
            slide.addText(block.text, {
              x: MARGIN_X,
              y: cursorY,
              w: CONTENT_W,
              h,
              fontFace: FONT_SANS,
              fontSize: 14,
              color: COLOR_BODY,
              valign: 'top',
            })
            cursorY += h + 0.14
            break
          }

          case 'bullets': {
            const chunkSize = 7
            for (let start = 0; start < block.items.length; start += chunkSize) {
              const slice = block.items.slice(start, start + chunkSize)
              const est = slice.reduce((acc, item) => acc + estimateTextHeight(item, 13.5, CONTENT_W - 0.35), 0.15)
              const boxH = Math.min(CONTENT_BOTTOM - CONTENT_TOP, est)
              if (cursorY + boxH > CONTENT_BOTTOM && cursorY > CONTENT_TOP + 0.2) nextPage()
              slide.addText(
                slice.map(item => ({
                  text: item,
                  options: { bullet: !/^(?:☑|☐|\d+\.)\s/u.test(item), breakLine: true, paraSpaceAfter: 6 },
                })),
                {
                  x: MARGIN_X + 0.1,
                  y: cursorY,
                  w: CONTENT_W - 0.1,
                  h: Math.min(CONTENT_BOTTOM - cursorY, boxH),
                  fontFace: FONT_SANS,
                  fontSize: 13.5,
                  color: COLOR_BODY,
                  valign: 'top',
                },
              )
              cursorY += Math.min(CONTENT_BOTTOM - cursorY, boxH) + 0.14
            }
            break
          }

          case 'quote': {
            const h = Math.min(2.0, estimateTextHeight(block.text, 13, CONTENT_W - 0.4) + 0.2)
            if (cursorY + h > CONTENT_BOTTOM) nextPage()
            slide.addShape('rect', {
              x: MARGIN_X,
              y: cursorY,
              w: CONTENT_W,
              h,
              fill: { color: COLOR_SURFACE },
              line: { color: COLOR_BORDER, width: 0.5 },
            })
            slide.addShape('rect', {
              x: MARGIN_X,
              y: cursorY,
              w: 0.08,
              h,
              fill: { color: COLOR_ACCENT },
              line: { type: 'none' },
            })
            slide.addText(block.text, {
              x: MARGIN_X + 0.22,
              y: cursorY + 0.06,
              w: CONTENT_W - 0.32,
              h: h - 0.12,
              fontFace: FONT_SANS,
              fontSize: 13,
              italic: true,
              color: COLOR_MUTED,
              valign: 'middle',
            })
            cursorY += h + 0.16
            break
          }

          case 'code': {
            const lines = block.code.split('\n').slice(0, 14)
            const displayCode = lines.join('\n')
            const h = Math.min(3.8, Math.max(0.75, lines.length * 0.22 + 0.35))
            if (cursorY + h > CONTENT_BOTTOM && cursorY > CONTENT_TOP + 0.2) nextPage()
            slide.addShape('rect', {
              x: MARGIN_X,
              y: cursorY,
              w: CONTENT_W,
              h,
              fill: { color: COLOR_SURFACE },
              line: { color: COLOR_BORDER, width: 0.75 },
            })
            slide.addText(displayCode, {
              x: MARGIN_X + 0.18,
              y: cursorY + 0.1,
              w: CONTENT_W - 0.36,
              h: h - 0.2,
              fontFace: FONT_MONO,
              fontSize: 10.5,
              color: COLOR_NAVY,
              valign: 'top',
            })
            cursorY += h + 0.16
            break
          }

          case 'table': {
            // Paginate large tables cleanly across slides (max 8 data rows per slide)
            const maxRowsPerSlide = 8
            const totalRows = Math.max(1, block.rows.length)
            for (let start = 0; start < totalRows; start += maxRowsPerSlide) {
              const rowSlice = block.rows.slice(start, start + maxRowsPerSlide)
              const tableH = Math.min(CONTENT_BOTTOM - CONTENT_TOP, (rowSlice.length + 1) * 0.42 + 0.15)
              if (cursorY + tableH > CONTENT_BOTTOM && cursorY > CONTENT_TOP + 0.2) nextPage()

              const tableData: PptxGenJS.TableRow[] = [
                block.headers.map(text => ({
                  text,
                  options: {
                    bold: true,
                    fill: { color: COLOR_TABLE_HDR },
                    color: COLOR_NAVY,
                    fontFace: FONT_SANS,
                    fontSize: 11,
                    valign: 'middle' as const,
                  },
                })),
                ...rowSlice.map((row, rIdx) =>
                  block.headers.map((_, colIdx) => ({
                    text: row[colIdx] ?? '',
                    options: {
                      fill: { color: rIdx % 2 === 1 ? COLOR_SURFACE : 'FFFFFF' },
                      color: COLOR_BODY,
                      fontFace: FONT_SANS,
                      fontSize: 10.5,
                      valign: 'middle' as const,
                    },
                  })),
                ),
              ]

              slide.addTable(tableData, {
                x: MARGIN_X,
                y: cursorY,
                w: CONTENT_W,
                border: { type: 'solid', pt: 0.5, color: COLOR_BORDER },
                margin: [0.06, 0.1, 0.06, 0.1],
                autoPage: false,
              })
              cursorY += tableH + 0.2
            }
            break
          }

          case 'image': {
            const resolved = await resolveImageData(block.url, options.resolveImage)
            if (resolved === undefined || resolved.mimeType === 'image/svg+xml') {
              const label = `[图片: ${block.alt || block.url}]`
              if (cursorY + 0.38 > CONTENT_BOTTOM) nextPage()
              slide.addText(label, {
                x: MARGIN_X,
                y: cursorY,
                w: CONTENT_W,
                h: 0.35,
                fontFace: FONT_SANS,
                fontSize: 12,
                italic: true,
                color: COLOR_MUTED,
              })
              cursorY += 0.42
              break
            }
            const dims = readImageDimensions(resolved.bytes, resolved.mimeType)
            const fittedPx = fitWithinBounds(dims.width, dims.height, 860, 380)
            const imgW = fittedPx.width / 96
            const imgH = fittedPx.height / 96
            if (cursorY + imgH > CONTENT_BOTTOM && cursorY > CONTENT_TOP + 0.2) nextPage()
            slide.addImage({
              data: toImageDataUri(resolved),
              x: MARGIN_X + (CONTENT_W - imgW) / 2,
              y: cursorY,
              w: imgW,
              h: imgH,
            })
            cursorY += imgH + 0.18
            break
          }
        }
      }
    }

    const output = await pptx.write({ outputType: 'nodebuffer' })
    if (Buffer.isBuffer(output)) return output
    if (output instanceof Uint8Array) return Buffer.from(output)
    if (output instanceof ArrayBuffer) return Buffer.from(output)
    return Buffer.from(String(output), 'binary')
  },
}
