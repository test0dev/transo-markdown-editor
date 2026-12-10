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
import { marked, type Token, type Tokens } from 'marked'

export interface ResolvedExportImage {
  readonly bytes: Uint8Array
  readonly mimeType: string
}

export interface MarkdownToDocxOptions {
  readonly title?: string
  readonly resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>
}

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

// 1x1 transparent PNG fallback required by OOXML when embedding SVG images.
const SVG_FALLBACK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

const LATEX_SYMBOLS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\\alpha\b/gu, 'α'],
  [/\\beta\b/gu, 'β'],
  [/\\gamma\b/gu, 'γ'],
  [/\\delta\b/gu, 'δ'],
  [/\\Delta\b/gu, 'Δ'],
  [/\\epsilon\b|\\varepsilon\b/gu, 'ε'],
  [/\\theta\b/gu, 'θ'],
  [/\\lambda\b/gu, 'λ'],
  [/\\mu\b/gu, 'μ'],
  [/\\pi\b/gu, 'π'],
  [/\\sigma\b/gu, 'σ'],
  [/\\Sigma\b/gu, 'Σ'],
  [/\\phi\b|\\varphi\b/gu, 'φ'],
  [/\\omega\b/gu, 'ω'],
  [/\\Omega\b/gu, 'Ω'],
  [/\\sum\b/gu, '∑'],
  [/\\prod\b/gu, '∏'],
  [/\\int\b/gu, '∫'],
  [/\\partial\b/gu, '∂'],
  [/\\infty\b/gu, '∞'],
  [/\\times\b/gu, '×'],
  [/\\cdot\b/gu, '·'],
  [/\\pm\b/gu, '±'],
  [/\\leq\b|\\le\b/gu, '≤'],
  [/\\geq\b|\\ge\b/gu, '≥'],
  [/\\neq\b|\\ne\b/gu, '≠'],
  [/\\approx\b/gu, '≈'],
  [/\\equiv\b/gu, '≡'],
  [/\\rightarrow\b|\\to\b/gu, '→'],
  [/\\leftarrow\b/gu, '←'],
  [/\\leftrightarrow\b/gu, '↔'],
  [/\\Rightarrow\b/gu, '⇒'],
  [/\\AA\b|\\text\{\\AA\}/gu, 'Å'],
  [/\\degree\b|\\circ\b/gu, '°'],
  [/\\left\s*/gu, ''],
  [/\\right\s*/gu, ''],
  [/\\[,;!]/gu, ' '],
  [/\\text\{([^}]*)\}/gu, '$1'],
  [/\\mathrm\{([^}]*)\}/gu, '$1'],
  [/\\mathbf\{([^}]*)\}/gu, '$1'],
]

function prettifyLatex(latex: string): string {
  let out = latex.trim()
  // Simplify simple fractions \frac{a}{b} -> (a)/(b)
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/gu, '($1)/($2)')
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/gu, '√($1)')
  for (const [pattern, replacement] of LATEX_SYMBOLS) {
    out = out.replace(pattern, replacement)
  }
  return out.replace(/\s+/gu, ' ').trim()
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&nbsp;/gu, ' ')
}

/** Pre-extract block math (`$$...$$` and `\[...\]`) into unique placeholder tokens so marked does not mangle LaTeX. */
function extractBlockMath(markdown: string): { text: string; blocks: Map<string, string> } {
  const blocks = new Map<string, string>()
  const normalized = markdown.replace(/\r\n?/gu, '\n')
  let idx = 0

  // Avoid replacing inside fenced code blocks
  const lines = normalized.split('\n')
  const out: string[] = []
  let inFence = false
  let fenceMarker = ''

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    const trimmed = line.trim()

    const fenceMatch = /^(`{3,}|~{3,})/u.exec(trimmed)
    if (fenceMatch !== null) {
      if (!inFence) {
        inFence = true
        fenceMarker = fenceMatch[1]![0]!
      } else if (trimmed.startsWith(fenceMarker.repeat(3))) {
        inFence = false
        fenceMarker = ''
      }
      out.push(line)
      continue
    }

    if (inFence) {
      out.push(line)
      continue
    }

    // Single-line $$...$$ or \[...\]
    const singleDollar = /^\$\$(.+?)\$\$\s*$/u.exec(trimmed)
    if (singleDollar !== null && !trimmed.startsWith('$$$')) {
      const token = `TMEDOCXMATHBLOCK${idx++}END`
      blocks.set(token, singleDollar[1]!.trim())
      out.push('', token, '')
      continue
    }
    const singleBracket = /^\\\[(.+?)\\\]\s*$/u.exec(trimmed)
    if (singleBracket !== null) {
      const token = `TMEDOCXMATHBLOCK${idx++}END`
      blocks.set(token, singleBracket[1]!.trim())
      out.push('', token, '')
      continue
    }

    // Multi-line $$ ... $$ or \[ ... \]
    if (trimmed === '$$' || trimmed === '\\[') {
      const closer = trimmed === '$$' ? '$$' : '\\]'
      const body: string[] = []
      let closed = false
      let j = i + 1
      for (; j < lines.length; j += 1) {
        if (lines[j]!.trim() === closer) {
          closed = true
          break
        }
        body.push(lines[j]!)
      }
      if (closed) {
        const token = `TMEDOCXMATHBLOCK${idx++}END`
        blocks.set(token, body.join('\n').trim())
        out.push('', token, '')
        i = j
        continue
      }
    }

    out.push(line)
  }

  return { text: out.join('\n'), blocks }
}

type TextSegment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'math'; readonly value: string }

/** Split inline text into plain segments and inline LaTeX (`$...$` / `\(...\)`) without matching currency literals like `$100`. */
function splitInlineMath(text: string): TextSegment[] {
  const segments: TextSegment[] = []
  let buffer = ''
  const flush = (): void => {
    if (buffer !== '') {
      segments.push({ kind: 'text', value: buffer })
      buffer = ''
    }
  }

  let i = 0
  while (i < text.length) {
    // \( ... \)
    if (text[i] === '\\' && text[i + 1] === '(') {
      const close = text.indexOf('\\)', i + 2)
      if (close !== -1) {
        const candidate = text.slice(i + 2, close).trim()
        if (candidate !== '' && !candidate.includes('\n')) {
          flush()
          segments.push({ kind: 'math', value: candidate })
          i = close + 2
          continue
        }
      }
    }
    // Escaped \$ literal
    if (text[i] === '\\' && text[i + 1] === '$') {
      buffer += '$'
      i += 2
      continue
    }
    // $...$
    if (text[i] === '$' && text[i + 1] !== '$') {
      const nextCh = text[i + 1]
      if (nextCh !== undefined && !/\s/u.test(nextCh)) {
        let close = -1
        for (let j = i + 1; j < text.length; j += 1) {
          if (text[j] === '\n') break
          if (text[j] === '\\') {
            j += 1
            continue
          }
          if (text[j] === '$') {
            if (text[j + 1] === '$') break
            const prevCh = text[j - 1]
            const afterCh = text[j + 1]
            if (prevCh !== undefined && !/\s/u.test(prevCh) && (afterCh === undefined || !/[0-9]/u.test(afterCh))) {
              close = j
            }
            break
          }
        }
        if (close !== -1) {
          const candidate = text.slice(i + 1, close).trim()
          if (candidate !== '') {
            flush()
            segments.push({ kind: 'math', value: candidate })
            i = close + 1
            continue
          }
        }
      }
    }
    buffer += text[i]!
    i += 1
  }
  flush()
  return segments
}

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

function readImageDimensions(bytes: Uint8Array, mimeType: string): { width: number; height: number } {
  const fallback = { width: 480, height: 300 }
  try {
    if (mimeType === 'image/png' && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = view.getUint32(16, false)
      const h = view.getUint32(20, false)
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if (mimeType === 'image/gif' && bytes.length >= 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = view.getUint16(6, true)
      const h = view.getUint16(8, true)
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if (mimeType === 'image/bmp' && bytes.length >= 26) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = Math.abs(view.getInt32(18, true))
      const h = Math.abs(view.getInt32(22, true))
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if ((mimeType === 'image/jpeg' || mimeType === 'image/jpg') && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) break
        const marker = bytes[offset + 1]!
        const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!
        if (marker >= 0xc0 && marker <= 0xc3) {
          const h = (bytes[offset + 5]! << 8) | bytes[offset + 6]!
          const w = (bytes[offset + 7]! << 8) | bytes[offset + 8]!
          if (w > 0 && h > 0) return { width: w, height: h }
          break
        }
        if (length < 2) break
        offset += 2 + length
      }
    }
    if (mimeType === 'image/svg+xml') {
      const header = new TextDecoder('utf-8').decode(bytes.slice(0, 2048))
      const vb = /viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/iu.exec(header)
      if (vb !== null) {
        const w = Number(vb[1])
        const h = Number(vb[2])
        if (w > 0 && h > 0) return { width: w, height: h }
      }
      const wm = /\bwidth=["']([\d.]+)/iu.exec(header)
      const hm = /\bheight=["']([\d.]+)/iu.exec(header)
      if (wm !== null && hm !== null) {
        const w = Number(wm[1])
        const h = Number(hm[1])
        if (w > 0 && h > 0) return { width: w, height: h }
      }
    }
  } catch {
    /* use fallback */
  }
  return fallback
}

function fitToWordPage(width: number, height: number, maxW = 540, maxH = 420): { width: number; height: number } {
  let w = Math.max(16, width)
  let h = Math.max(16, height)
  if (w > maxW) {
    h = Math.round((h * maxW) / w)
    w = maxW
  }
  if (h > maxH) {
    w = Math.round((w * maxH) / h)
    h = maxH
  }
  return { width: Math.max(16, Math.round(w)), height: Math.max(16, Math.round(h)) }
}

async function resolveImageData(
  src: string,
  resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>,
): Promise<ResolvedExportImage | undefined> {
  const trimmed = src.trim()
  if (trimmed === '') return undefined
  const dataUriMatch = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/iu.exec(trimmed)
  if (dataUriMatch !== null) {
    return {
      mimeType: dataUriMatch[1]!.toLowerCase(),
      bytes: Buffer.from(dataUriMatch[2]!, 'base64'),
    }
  }
  if (/^https?:\/\//iu.test(trimmed)) {
    return undefined
  }
  if (resolveImage !== undefined) {
    try {
      return await resolveImage(trimmed)
    } catch {
      return undefined
    }
  }
  return undefined
}

function buildImageRun(resolved: ResolvedExportImage, alt: string): ImageRun | undefined {
  const dims = readImageDimensions(resolved.bytes, resolved.mimeType)
  const transformation = fitToWordPage(dims.width, dims.height)
  const altText = { name: alt || 'image', title: alt || 'image', description: alt || 'image' }

  if (resolved.mimeType === 'image/svg+xml') {
    return new ImageRun({
      type: 'svg',
      data: resolved.bytes,
      fallback: { type: 'png', data: SVG_FALLBACK_PNG },
      transformation,
      altText,
    })
  }
  const type =
    resolved.mimeType === 'image/png'
      ? 'png'
      : resolved.mimeType === 'image/jpeg' || resolved.mimeType === 'image/jpg'
        ? 'jpg'
        : resolved.mimeType === 'image/gif'
          ? 'gif'
          : resolved.mimeType === 'image/bmp'
            ? 'bmp'
            : undefined
  if (type === undefined) return undefined

  return new ImageRun({
    type,
    data: resolved.bytes,
    transformation,
    altText,
  })
}

async function convertInlineTokens(
  tokens: readonly Token[] | undefined,
  style: RunStyle,
  resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>,
): Promise<ParagraphChild[]> {
  if (tokens === undefined || tokens.length === 0) return []
  const result: ParagraphChild[] = []
  let activeStyle: RunStyle = { ...style }

  for (const token of tokens) {
    switch (token.type) {
      case 'text': {
        const textToken = token as Tokens.Text
        if (textToken.tokens !== undefined && textToken.tokens.length > 0) {
          result.push(...(await convertInlineTokens(textToken.tokens, activeStyle, resolveImage)))
        } else {
          result.push(...makeTextRuns(textToken.text, activeStyle))
        }
        break
      }
      case 'escape': {
        result.push(...makeTextRuns((token as Tokens.Escape).text, activeStyle))
        break
      }
      case 'strong': {
        result.push(...(await convertInlineTokens((token as Tokens.Strong).tokens, { ...activeStyle, bold: true }, resolveImage)))
        break
      }
      case 'em': {
        result.push(...(await convertInlineTokens((token as Tokens.Em).tokens, { ...activeStyle, italics: true }, resolveImage)))
        break
      }
      case 'del': {
        result.push(...(await convertInlineTokens((token as Tokens.Del).tokens, { ...activeStyle, strike: true }, resolveImage)))
        break
      }
      case 'codespan': {
        result.push(...makeTextRuns((token as Tokens.Codespan).text, { ...activeStyle, code: true }))
        break
      }
      case 'br': {
        result.push(new TextRun({ break: 1 }))
        break
      }
      case 'link': {
        const link = token as Tokens.Link
        const linkChildren = await convertInlineTokens(link.tokens, { ...activeStyle, underline: true }, resolveImage)
        const textRuns = linkChildren.length > 0
          ? linkChildren
          : [new TextRun({ text: link.text || link.href, font: FONT_BODY, color: '2563EB', underline: { type: UnderlineType.SINGLE } })]
        if (/^https?:\/\/|^mailto:/iu.test(link.href)) {
          result.push(
            new ExternalHyperlink({
              link: link.href,
              children: textRuns.map((child) =>
                child instanceof TextRun
                  ? child
                  : new TextRun({ text: link.text || link.href, font: FONT_BODY, color: '2563EB', underline: { type: UnderlineType.SINGLE } }),
              ),
            }),
          )
        } else {
          result.push(...textRuns)
        }
        break
      }
      case 'image': {
        const img = token as Tokens.Image
        const resolved = await resolveImageData(img.href, resolveImage)
        const imageRun = resolved === undefined ? undefined : buildImageRun(resolved, img.text)
        if (imageRun !== undefined) {
          result.push(imageRun)
        } else {
          result.push(
            new TextRun({
              text: `[${img.text || 'Image'}: ${img.href}]`,
              font: FONT_BODY,
              italics: true,
              color: '6B7280',
            }),
          )
        }
        break
      }
      case 'html': {
        const raw = (token as Tokens.HTML).raw.trim()
        const lower = raw.toLowerCase()
        if (/^<sub\b[^>]*>$/iu.test(lower)) activeStyle = { ...activeStyle, subScript: true }
        else if (/^<\/sub>$/iu.test(lower)) activeStyle = { ...activeStyle, subScript: false }
        else if (/^<sup\b[^>]*>$/iu.test(lower)) activeStyle = { ...activeStyle, superScript: true }
        else if (/^<\/sup>$/iu.test(lower)) activeStyle = { ...activeStyle, superScript: false }
        else if (/^<u\b[^>]*>$/iu.test(lower)) activeStyle = { ...activeStyle, underline: true }
        else if (/^<\/u>$/iu.test(lower)) activeStyle = { ...activeStyle, underline: false }
        else if (/^<mark\b[^>]*>$/iu.test(lower)) activeStyle = { ...activeStyle, highlight: true }
        else if (/^<\/mark>$/iu.test(lower)) activeStyle = { ...activeStyle, highlight: false }
        else if (/^<br\s*\/?>$/iu.test(lower)) result.push(new TextRun({ break: 1 }))
        else if (/^<(?:sub|sup|u|mark)\b/iu.test(lower)) {
          // Self-contained inline HTML like <sub>2</sub>
          const subMatch = /^<sub\b[^>]*>([\s\S]*?)<\/sub>$/iu.exec(raw)
          const supMatch = /^<sup\b[^>]*>([\s\S]*?)<\/sup>$/iu.exec(raw)
          const uMatch = /^<u\b[^>]*>([\s\S]*?)<\/u>$/iu.exec(raw)
          const markMatch = /^<mark\b[^>]*>([\s\S]*?)<\/mark>$/iu.exec(raw)
          if (subMatch !== null) result.push(...makeTextRuns(subMatch[1]!, { ...activeStyle, subScript: true }))
          else if (supMatch !== null) result.push(...makeTextRuns(supMatch[1]!, { ...activeStyle, superScript: true }))
          else if (uMatch !== null) result.push(...makeTextRuns(uMatch[1]!, { ...activeStyle, underline: true }))
          else if (markMatch !== null) result.push(...makeTextRuns(markMatch[1]!, { ...activeStyle, highlight: true }))
        }
        break
      }
      default: {
        if ('text' in token && typeof token.text === 'string') {
          result.push(...makeTextRuns(token.text, activeStyle))
        }
        break
      }
    }
  }
  return result
}

const HEADING_MAP: Readonly<Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]>> = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
}

function tableAlignment(align: 'left' | 'center' | 'right' | null | undefined) {
  if (align === 'center') return AlignmentType.CENTER
  if (align === 'right') return AlignmentType.RIGHT
  return AlignmentType.LEFT
}

async function convertBlockTokens(
  tokens: readonly Token[],
  mathBlocks: ReadonlyMap<string, string>,
  resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>,
  listDepth = 0,
): Promise<FileChild[]> {
  const children: FileChild[] = []

  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        break

      case 'heading': {
        const heading = token as Tokens.Heading
        const runs = await convertInlineTokens(heading.tokens, { bold: true }, resolveImage)
        children.push(
          new Paragraph({
            heading: HEADING_MAP[heading.depth] ?? HeadingLevel.HEADING_6,
            spacing: { before: heading.depth <= 2 ? 280 : 200, after: 120 },
            border: heading.depth === 1
              ? { bottom: { color: 'E5E7EB', space: 4, style: BorderStyle.SINGLE, size: 6 } }
              : undefined,
            children: runs,
          }),
        )
        break
      }

      case 'paragraph': {
        const para = token as Tokens.Paragraph
        const trimmed = para.text.trim()
        const blockLatex = mathBlocks.get(trimmed)
        if (blockLatex !== undefined) {
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 160, after: 160 },
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
              children: [
                new DocxMath({
                  children: [new MathRun(prettifyLatex(blockLatex))],
                }),
              ],
            }),
          )
          break
        }

        // Standalone image paragraph -> center nicely with optional alt caption
        if (para.tokens?.length === 1 && para.tokens[0]?.type === 'image') {
          const img = para.tokens[0] as Tokens.Image
          const resolved = await resolveImageData(img.href, resolveImage)
          const imageRun = resolved === undefined ? undefined : buildImageRun(resolved, img.text)
          if (imageRun !== undefined) {
            children.push(
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 160, after: img.text ? 60 : 160 },
                children: [imageRun],
              }),
            )
            if (img.text.trim() !== '') {
              children.push(
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 0, after: 160 },
                  children: [new TextRun({ text: img.text.trim(), font: FONT_BODY, italics: true, size: 18, color: '6B7280' })],
                }),
              )
            }
            break
          }
        }

        const runs = await convertInlineTokens(para.tokens, {}, resolveImage)
        children.push(
          new Paragraph({
            spacing: { before: 60, after: 120, line: 340 },
            children: runs,
          }),
        )
        break
      }

      case 'blockquote': {
        const bq = token as Tokens.Blockquote
        const nested = await convertBlockTokens(bq.tokens, mathBlocks, resolveImage, listDepth)
        for (const child of nested) {
          if (child instanceof Paragraph) {
            children.push(child)
          } else {
            children.push(child)
          }
        }
        // Apply styled blockquote paragraph directly when blockquote contains plain paragraphs
        if (nested.length === 0) {
          children.push(
            new Paragraph({
              indent: { left: 420 },
              border: { left: { color: '2563EB', space: 10, style: BorderStyle.SINGLE, size: 18 } },
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FAFC' },
              spacing: { before: 100, after: 120, line: 320 },
              children: makeTextRuns(bq.text, { italics: true }),
            }),
          )
        } else {
          // Replace the pushed nested paragraphs with blockquote-styled paragraphs when simple
          children.splice(children.length - nested.length, nested.length)
          for (const subToken of bq.tokens) {
            if (subToken.type === 'paragraph') {
              const runs = await convertInlineTokens((subToken as Tokens.Paragraph).tokens, {}, resolveImage)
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
              children.push(...(await convertBlockTokens([subToken], mathBlocks, resolveImage, listDepth)))
            }
          }
        }
        break
      }

      case 'code': {
        const code = token as Tokens.Code
        const codeLines = code.text.replace(/\r\n?/gu, '\n').split('\n')
        const runs: TextRun[] = []
        if (code.lang !== undefined && code.lang.trim() !== '') {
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
        const list = token as Tokens.List
        const level = Math.min(listDepth, 3)
        for (const item of list.items) {
          const itemTokens = item.tokens ?? []
          const inlineTokens: Token[] = []
          const nestedBlocks: Token[] = []
          for (const child of itemTokens) {
            if (child.type === 'text') {
              const t = child as Tokens.Text
              if (t.tokens !== undefined) inlineTokens.push(...t.tokens)
              else inlineTokens.push(child)
            } else if (child.type === 'paragraph' && nestedBlocks.length === 0 && inlineTokens.length === 0) {
              inlineTokens.push(...((child as Tokens.Paragraph).tokens ?? []))
            } else {
              nestedBlocks.push(child)
            }
          }

          const runs = await convertInlineTokens(inlineTokens, {}, resolveImage)
          if (item.task) {
            const checkbox = item.checked ? '☑ ' : '☐ '
            children.push(
              new Paragraph({
                indent: { left: 360 * (level + 1) },
                spacing: { before: 40, after: 60, line: 320 },
                children: [new TextRun({ text: checkbox, font: FONT_BODY }), ...runs],
              }),
            )
          } else {
            children.push(
              new Paragraph({
                numbering: {
                  reference: list.ordered ? 'tme-ordered-list' : 'tme-bullet-list',
                  level,
                },
                spacing: { before: 40, after: 60, line: 320 },
                children: runs,
              }),
            )
          }

          if (nestedBlocks.length > 0) {
            children.push(...(await convertBlockTokens(nestedBlocks, mathBlocks, resolveImage, listDepth + 1)))
          }
        }
        break
      }

      case 'table': {
        const tbl = token as Tokens.Table
        const colCount = Math.max(1, tbl.header.length)
        const cellBorder = {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'D1D5DB' },
        }
        const cellMargins = { top: 80, bottom: 80, left: 120, right: 120 }

        const headerCells = await Promise.all(
          tbl.header.map(async (cell, colIdx) => {
            const runs = await convertInlineTokens(cell.tokens, { bold: true }, resolveImage)
            return new TableCell({
              borders: cellBorder,
              margins: cellMargins,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F3F4F6' },
              children: [
                new Paragraph({
                  alignment: tableAlignment(tbl.align[colIdx]),
                  spacing: { before: 20, after: 20 },
                  children: runs,
                }),
              ],
            })
          }),
        )

        const bodyRows = await Promise.all(
          tbl.rows.map(async (row) => {
            const cells = await Promise.all(
              Array.from({ length: colCount }, async (_, colIdx) => {
                const cell = row[colIdx]
                const runs = cell === undefined ? [] : await convertInlineTokens(cell.tokens, {}, resolveImage)
                return new TableCell({
                  borders: cellBorder,
                  margins: cellMargins,
                  children: [
                    new Paragraph({
                      alignment: tableAlignment(tbl.align[colIdx]),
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
            rows: [
              new TableRow({ tableHeader: true, children: headerCells }),
              ...bodyRows,
            ],
          }),
        )
        // Small breathing room after table
        children.push(new Paragraph({ spacing: { before: 40, after: 80 }, children: [] }))
        break
      }

      case 'hr': {
        children.push(
          new Paragraph({
            spacing: { before: 160, after: 160 },
            border: { bottom: { color: 'D1D5DB', space: 4, style: BorderStyle.SINGLE, size: 6 } },
            children: [],
          }),
        )
        break
      }

      case 'html': {
        const html = (token as Tokens.HTML).text.replace(/<[^>]+>/gu, '').trim()
        if (html !== '') {
          children.push(
            new Paragraph({
              spacing: { before: 60, after: 100 },
              children: makeTextRuns(html, {}),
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

/**
 * Convert a Markdown document into a formatted Microsoft Word (.docx) binary buffer.
 */
export async function markdownToDocxBuffer(
  markdown: string,
  options: MarkdownToDocxOptions = {},
): Promise<Buffer> {
  const { text, blocks } = extractBlockMath(markdown)
  const tokens = marked.lexer(text, { gfm: true, breaks: false })
  const children = await convertBlockTokens(tokens, blocks, options.resolveImage)

  const doc = new Document({
    title: options.title ?? 'Document',
    creator: '@transo/transo-markdown-editor',
    styles: {
      default: {
        document: {
          run: {
            font: FONT_BODY,
            size: 22, // 11pt
            color: '18181B',
          },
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
          run: { font: FONT_BODY, size: 24, bold: true, color: '374151' },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: 'tme-bullet-list',
          levels: [
            { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 420, hanging: 220 } } } },
            { level: 1, format: LevelFormat.BULLET, text: '◦', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 840, hanging: 220 } } } },
            { level: 2, format: LevelFormat.BULLET, text: '▪', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1260, hanging: 220 } } } },
            { level: 3, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1680, hanging: 220 } } } },
          ],
        },
        {
          reference: 'tme-ordered-list',
          levels: [
            { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 420, hanging: 240 } } } },
            { level: 1, format: LevelFormat.LOWER_LETTER, text: '%2.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 840, hanging: 240 } } } },
            { level: 2, format: LevelFormat.LOWER_ROMAN, text: '%3.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1260, hanging: 240 } } } },
            { level: 3, format: LevelFormat.DECIMAL, text: '%4.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1680, hanging: 240 } } } },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1200, bottom: 1440, left: 1200 },
          },
        },
        children: children.length > 0 ? children : [new Paragraph({ children: [] })],
      },
    ],
  })

  return await Packer.toBuffer(doc)
}
