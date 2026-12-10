import type { Root } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { ParsedMarkdown } from './types.ts'

/** Pre-extract block math (`$$...$$` and `\[...\]`) outside fenced code blocks into unique placeholder tokens. */
export function extractBlockMath(markdown: string): { text: string; blocks: Map<string, string> } {
  const blocks = new Map<string, string>()
  const normalized = markdown.replace(/\r\n?/gu, '\n')
  let idx = 0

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

const markdownParser = unified().use(remarkParse).use(remarkGfm)

/** Parse Markdown into a unified GFM MDAST along with extracted display-math blocks. */
export function parseMarkdown(markdown: string): ParsedMarkdown {
  const { text, blocks } = extractBlockMath(markdown)
  const ast = markdownParser.parse(text) as Root
  return {
    ast,
    mathBlocks: blocks,
    preprocessedMarkdown: text,
  }
}
