import type { Nodes, PhrasingContent, Root, Table } from 'mdast'
import { visit } from 'unist-util-visit'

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

export function prettifyLatex(latex: string): string {
  let out = latex.trim()
  for (let pass = 0; pass < 3; pass += 1) {
    out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/gu, '($1)/($2)')
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/gu, '√($1)')
  for (const [pattern, replacement] of LATEX_SYMBOLS) {
    out = out.replace(pattern, replacement)
  }
  return out.replace(/\s+/gu, ' ').trim()
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/&nbsp;/gu, ' ')
}

export type TextSegment =
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'math'; readonly value: string }

/** Split inline text into plain segments and inline LaTeX (`$...$` / `\(...\)`) without matching currency literals like `$100`. */
export function splitInlineMath(text: string): TextSegment[] {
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
    if (text[i] === '\\' && text[i + 1] === '$') {
      buffer += '$'
      i += 2
      continue
    }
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

/** Extract clean human-readable plain text from any MDAST node or phrasing list. */
export function extractPlainText(
  node: Nodes | readonly PhrasingContent[],
  mathBlocks?: ReadonlyMap<string, string>,
): string {
  const parts: string[] = []
  const walk = (current: Nodes): void => {
    switch (current.type) {
      case 'text': {
        const trimmed = current.value.trim()
        if (mathBlocks !== undefined && mathBlocks.has(trimmed)) {
          parts.push(prettifyLatex(mathBlocks.get(trimmed)!))
          return
        }
        const segments = splitInlineMath(decodeHtmlEntities(current.value))
        for (const seg of segments) {
          parts.push(seg.kind === 'math' ? prettifyLatex(seg.value) : seg.value)
        }
        return
      }
      case 'inlineCode':
      case 'code':
        parts.push(current.value)
        return
      case 'break':
        parts.push('\n')
        return
      case 'image':
        parts.push(current.alt || '')
        return
      case 'html': {
        const stripped = current.value.replace(/<[^>]+>/gu, '')
        if (stripped !== '') parts.push(decodeHtmlEntities(stripped))
        return
      }
      default: {
        if ('children' in current && Array.isArray(current.children)) {
          for (const child of current.children as Nodes[]) {
            walk(child)
          }
        }
      }
    }
  }

  if (Array.isArray(node)) {
    for (const item of node) walk(item)
  } else {
    walk(node as Nodes)
  }
  return parts.join('').replace(/[ \t]+/gu, ' ').trim()
}

export interface ExtractedTable {
  readonly heading: string | undefined
  readonly align: readonly ('left' | 'center' | 'right' | null)[]
  readonly headers: readonly string[]
  readonly rows: readonly (readonly string[])[]
}

/** Collect all GFM tables from a Markdown AST along with their nearest preceding heading. */
export function collectTables(ast: Root, mathBlocks?: ReadonlyMap<string, string>): ExtractedTable[] {
  const tables: ExtractedTable[] = []
  let lastHeading: string | undefined

  visit(ast, (node) => {
    if (node.type === 'heading') {
      lastHeading = extractPlainText(node, mathBlocks) || lastHeading
      return
    }
    if (node.type === 'table') {
      const tableNode = node as Table
      const rawRows = tableNode.children.map(row =>
        row.children.map(cell => extractPlainText(cell, mathBlocks)),
      )
      const [headerRow = [], ...bodyRows] = rawRows
      const align = (tableNode.align ?? []).map(a => (a === 'left' || a === 'center' || a === 'right' ? a : null))
      tables.push({
        heading: lastHeading,
        align,
        headers: headerRow,
        rows: bodyRows,
      })
    }
  })

  return tables
}
