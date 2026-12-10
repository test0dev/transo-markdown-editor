import type { Code, Image, Paragraph, PhrasingContent, Root, Text } from 'mdast'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import { extractBlockMath } from '../parser.ts'
import { DOCUMENT_CSS } from '../templates/document-css.ts'
import { PRINT_CSS } from '../templates/print-css.ts'
import type { ExportOptions, Exporter } from '../types.ts'
import { prettifyLatex, splitInlineMath } from '../utils/ast.ts'
import { EXPORT_FORMAT_SPECS } from '../utils/file.ts'
import { resolveImageData, toImageDataUri } from '../utils/image.ts'
import { renderMermaidBlocksToSvg } from '../utils/mermaid.ts'

function escapeHtml(text: string): string {
  return text
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
}

const sanitizeSchema: Parameters<typeof rehypeSanitize>[0] = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'mark', 'u', 'sub', 'sup', 'figure', 'figcaption'],
  attributes: {
    ...defaultSchema.attributes,
    div: [...(defaultSchema.attributes?.div ?? []), ['className', 'tme-math-block']],
    span: [...(defaultSchema.attributes?.span ?? []), ['className', 'tme-math-inline']],
    img: [...(defaultSchema.attributes?.img ?? []), 'src', 'alt', 'title', 'width', 'height'],
    th: [...(defaultSchema.attributes?.th ?? []), 'align'],
    td: [...(defaultSchema.attributes?.td ?? []), 'align'],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? ['http', 'https']), 'data'],
  },
}

/** Replace inline `==highlight==` and `$...$` math inside MDAST text nodes with safe HTML nodes before HAST conversion. */
function transformInlineSyntax(children: PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = []
  for (const child of children) {
    if (child.type === 'text') {
      const value = child.value
      const highlightPattern = /==([^=\n]+?)==/gu
      let cursor = 0
      const pieces: Array<{ kind: 'text' | 'mark'; text: string }> = []
      let match = highlightPattern.exec(value)
      while (match !== null) {
        if (match.index > cursor) pieces.push({ kind: 'text', text: value.slice(cursor, match.index) })
        pieces.push({ kind: 'mark', text: match[1]! })
        cursor = match.index + match[0].length
        match = highlightPattern.exec(value)
      }
      if (cursor < value.length) pieces.push({ kind: 'text', text: value.slice(cursor) })

      for (const piece of pieces) {
        if (piece.kind === 'mark') {
          out.push({ type: 'html', value: `<mark>${escapeHtml(piece.text)}</mark>` })
          continue
        }
        const segments = splitInlineMath(piece.text)
        for (const seg of segments) {
          if (seg.kind === 'math') {
            out.push({
              type: 'html',
              value: `<span class="tme-math-inline">${escapeHtml(prettifyLatex(seg.value))}</span>`,
            })
          } else if (seg.value !== '') {
            out.push({ type: 'text', value: seg.value } satisfies Text)
          }
        }
      }
      continue
    }

    if ('children' in child && Array.isArray(child.children)) {
      ;(child as { children: PhrasingContent[] }).children = transformInlineSyntax(
        child.children as PhrasingContent[],
      )
    }
    out.push(child)
  }
  return out
}

export async function renderMarkdownToStandaloneHtml(
  markdown: string,
  options: ExportOptions = {},
): Promise<string> {
  const { text: preprocessed, blocks: mathBlocks } = extractBlockMath(markdown)
  const mermaidSvgPlaceholders = new Map<string, string>()

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(() => async (tree: Root) => {
      // 1. Replace block-math placeholder paragraphs with styled math divs
      visit(tree, 'paragraph', (node: Paragraph, index, parent) => {
        if (parent === undefined || index === undefined) return
        if (node.children.length === 1 && node.children[0]!.type === 'text') {
          const token = node.children[0]!.value.trim()
          const latex = mathBlocks.get(token)
          if (latex !== undefined) {
            parent.children[index] = {
              type: 'html',
              value: `<div class="tme-math-block">${escapeHtml(prettifyLatex(latex))}</div>`,
            }
            return
          }
        }
        node.children = transformInlineSyntax(node.children)
      })

      // 2. Transform inline syntax inside headings, table cells, and blockquotes
      visit(tree, (node) => {
        if (node.type === 'heading' || node.type === 'tableCell') {
          node.children = transformInlineSyntax(node.children)
        }
      })

      // 3. Pre-render Mermaid fenced code blocks into offline vector SVGs (injected post-sanitize)
      const mermaidTargets: Array<{ node: Code; index: number; parent: { children: unknown[] } }> = []
      visit(tree, 'code', (node: Code, index, parent) => {
        if (parent === undefined || index === undefined) return
        if ((node.lang ?? '').trim().toLowerCase() === 'mermaid' && node.value.trim() !== '') {
          mermaidTargets.push({ node, index, parent: parent as unknown as { children: unknown[] } })
        }
      })
      if (mermaidTargets.length > 0) {
        const svgs = await renderMermaidBlocksToSvg(mermaidTargets.map(t => t.node.value))
        mermaidTargets.forEach((target, i) => {
          const svg = svgs[i]
          if (svg !== null && svg !== undefined && svg.includes('<svg')) {
            const token = `TMEMERMAIDSVG${i}PLACEHOLDER`
            mermaidSvgPlaceholders.set(token, `<div class="tme-mermaid-diagram">${svg}</div>`)
            target.parent.children[target.index] = {
              type: 'paragraph',
              children: [{ type: 'text', value: token }],
            }
          }
        })
      }

      // 4. Embed local workspace images as data URIs so HTML & PDF work completely offline
      const imageNodes: Image[] = []
      visit(tree, 'image', (img: Image) => {
        imageNodes.push(img)
      })
      await Promise.all(
        imageNodes.map(async (img) => {
          const resolved = await resolveImageData(img.url, options.resolveImage)
          if (resolved !== undefined) {
            img.url = toImageDataUri(resolved)
          }
        }),
      )
    })
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeStringify)

  let rendered = String(await processor.process(preprocessed))
  for (const [token, diagramHtml] of mermaidSvgPlaceholders.entries()) {
    rendered = rendered.replace(`<p>${token}</p>`, diagramHtml).replace(token, diagramHtml)
  }
  const pageTitle = escapeHtml(options.title?.trim() || 'Markdown Export')

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${pageTitle}</title>`,
    `<style>\n${DOCUMENT_CSS}\n${PRINT_CSS}\n</style>`,
    '</head>',
    '<body>',
    `<article class="tme-doc">\n${rendered}\n</article>`,
    '</body>',
    '</html>',
  ].join('\n')
}

export const htmlExporter: Exporter = {
  ...EXPORT_FORMAT_SPECS.html,
  async export(markdown: string, options: ExportOptions = {}): Promise<Buffer> {
    const html = await renderMarkdownToStandaloneHtml(markdown, options)
    return Buffer.from(html, 'utf8')
  },
}
