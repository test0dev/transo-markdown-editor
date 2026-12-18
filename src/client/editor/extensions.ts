import type { Extensions } from '@tiptap/react'
import { mergeAttributes } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Highlight } from '@tiptap/extension-highlight'
import { HorizontalRule as TiptapHorizontalRule } from '@tiptap/extension-horizontal-rule'
import { Image } from '@tiptap/extension-image'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { BlockMath, InlineMath } from '@tiptap/extension-mathematics'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Subscript } from '@tiptap/extension-subscript'
import { Superscript } from '@tiptap/extension-superscript'
import { TableKit } from '@tiptap/extension-table'
import { TextAlign } from '@tiptap/extension-text-align'
import { Typography } from '@tiptap/extension-typography'
import { Selection } from '@tiptap/extensions'
import { Markdown } from '@tiptap/markdown'
import { StarterKit } from '@tiptap/starter-kit'
import { ImageUploadNode } from '../simple/components/tiptap-node/image-upload-node/image-upload-node-extension.ts'
import { MAX_FILE_SIZE, MAX_IMAGE_UPLOAD_FILES } from '../simple/lib/tiptap-utils.ts'
import { EnhancedCodeBlock } from './code-block-node.tsx'
import { ResolvedImage } from './image-source.tsx'

const WHITESPACE = /\s/u
const ASCII_DIGIT = /[0-9]/u

function isEscaped(source: string, index: number): boolean {
  let backslashes = 0
  for (let pos = index - 1; pos >= 0 && source[pos] === '\\'; pos--) backslashes++
  return backslashes % 2 === 1
}

function consumeBlockLineEnd(source: string, index: number): number | undefined {
  let end = index
  while (end < source.length && (source[end] === ' ' || source[end] === '\t')) end++
  if (end === source.length) return end
  if (source[end] === '\n') return end + 1
  if (source[end] === '\r' && source[end + 1] === '\n') return end + 2
  return undefined
}

function tokenizeBlockMath(source: string) {
  let openLength = 0
  let closeToken = ''
  if (source.startsWith('$$') && !source.startsWith('$$$')) {
    openLength = 2
    closeToken = '$$'
  } else if (source.startsWith('\\[')) {
    openLength = 2
    closeToken = '\\]'
  } else {
    return undefined
  }
  let searchFrom = openLength
  while (searchFrom < source.length) {
    const closeIndex = source.indexOf(closeToken, searchFrom)
    if (closeIndex === -1) return undefined
    if (isEscaped(source, closeIndex)) {
      searchFrom = closeIndex + 1
      continue
    }
    if (closeToken === '$$' && source[closeIndex + 2] === '$') {
      searchFrom = closeIndex + 1
      continue
    }
    const rawEnd = consumeBlockLineEnd(source, closeIndex + closeToken.length)
    if (rawEnd === undefined) {
      // A closing bracket followed by prose ends the candidate, not a search for a later citation.
      if (closeToken === '\\]') return undefined
      searchFrom = closeIndex + closeToken.length
      continue
    }
    const latex = source.slice(openLength, closeIndex).trim()
    if (latex.length === 0) return undefined
    return {
      type: 'blockMath',
      raw: source.slice(0, rawEnd),
      latex,
    }
  }
  return undefined
}

function tokenizeInlineMath(source: string) {
  if (source.startsWith('\\(')) {
    for (let i = 2; i < source.length - 1; i++) {
      const ch = source[i]
      if (ch === '\n' || ch === '\r') return undefined
      if (ch === '\\' && source[i + 1] === ')' && !isEscaped(source, i)) {
        const latex = source.slice(2, i).trim()
        if (latex.length === 0) return undefined
        return {
          type: 'inlineMath',
          raw: source.slice(0, i + 2),
          latex,
        }
      }
    }
    return undefined
  }
  if (!source.startsWith('$') || source.startsWith('$$')) return undefined
  const first = source[1]
  if (first === undefined || first === '\n' || first === '\r' || WHITESPACE.test(first)) return undefined
  for (let i = 1; i < source.length; i++) {
    const ch = source[i]
    if (ch === '\n' || ch === '\r') return undefined
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '$') {
      if (source[i + 1] === '$') return undefined
      const previous = source[i - 1]
      const next = source[i + 1]
      if (previous === undefined || WHITESPACE.test(previous)) return undefined
      if (next !== undefined && ASCII_DIGIT.test(next)) return undefined
      const latex = source.slice(1, i).trim()
      if (latex.length === 0) return undefined
      return {
        type: 'inlineMath',
        raw: source.slice(0, i + 1),
        latex,
      }
    }
  }
  return undefined
}

/** Block LaTeX math (`$$...$$` and `\[...\]`) rendered with KaTeX in display mode. */
export const MarkdownBlockMath = BlockMath.extend({
  markdownTokenizer: {
    name: 'blockMath',
    level: 'block',
    start(source: string) {
      const dollar = source.indexOf('$$')
      // Marked already tries the current block. Only interrupt prose at a new line.
      const bracketLine = source.indexOf('\n\\[')
      const bracket = bracketLine === -1 ? -1 : bracketLine + 1
      if (dollar === -1) return bracket
      if (bracket === -1) return dollar
      return Math.min(dollar, bracket)
    },
    tokenize: tokenizeBlockMath,
  },
})

/** Inline LaTeX math (`$...$` and `\(...\)`) without false-positive currency matching. */
export const MarkdownInlineMath = InlineMath.extend({
  markdownTokenizer: {
    name: 'inlineMath',
    level: 'inline',
    start(source: string) {
      const dollar = source.indexOf('$')
      const paren = source.indexOf('\\(')
      if (dollar === -1) return paren
      if (paren === -1) return dollar
      return Math.min(dollar, paren)
    },
    tokenize: tokenizeInlineMath,
  },
})

/** Subscript mark with lossless HTML-tag Markdown serialization (`<sub>...</sub>`). */
export const MarkdownSubscript = Subscript.extend({
  renderMarkdown(node, helpers) {
    return `<sub>${helpers.renderChildren(node)}</sub>`
  },
})

/** Superscript mark with lossless HTML-tag Markdown serialization (`<sup>...</sup>`). */
export const MarkdownSuperscript = Superscript.extend({
  renderMarkdown(node, helpers) {
    return `<sup>${helpers.renderChildren(node)}</sup>`
  },
})

/** Named-import HorizontalRule extension (avoids CJS default-interop issues). */
export const MarkdownHorizontalRule = TiptapHorizontalRule.extend({
  renderHTML() {
    return ['div', mergeAttributes(this.options.HTMLAttributes, { 'data-type': this.name }), ['hr']]
  },
})

export interface MarkdownExtensionOptions {
  readonly placeholder?: string
  readonly resolveImage?: (source: string) => string | undefined
  readonly uploadImage?: (file: File) => Promise<string>
  readonly onMathClick?: (kind: 'inline' | 'block', node: ProseMirrorNode, pos: number) => void
  readonly extraExtensions?: Extensions
}

export function createMarkdownExtensions({
  placeholder = '',
  resolveImage,
  uploadImage,
  onMathClick,
  extraExtensions,
}: MarkdownExtensionOptions = {}): Extensions {
  const baseExtensions: Extensions = [
    StarterKit.configure({
      codeBlock: false,
      horizontalRule: false,
      link: {
        openOnClick: false,
        enableClickSelection: true,
      },
    }),
    EnhancedCodeBlock,
    Markdown.configure({
      markedOptions: {
        gfm: true,
        breaks: false,
      },
    }),
    TableKit.configure({
      table: {
        resizable: false,
        renderWrapper: true,
      },
    }),
    MarkdownBlockMath.configure({
      katexOptions: {
        displayMode: true,
        throwOnError: false,
        strict: 'ignore',
      },
      onClick: onMathClick === undefined ? undefined : (node, pos) => { onMathClick('block', node, pos) },
    }),
    MarkdownInlineMath.configure({
      katexOptions: {
        displayMode: false,
        throwOnError: false,
        strict: 'ignore',
      },
      onClick: onMathClick === undefined ? undefined : (node, pos) => { onMathClick('inline', node, pos) },
    }),
    MarkdownHorizontalRule,
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: true }),
    resolveImage === undefined
      ? Image.configure({ allowBase64: true })
      : ResolvedImage.configure({
          allowBase64: true,
          resolveImage,
        }),
    ImageUploadNode.configure({
      accept: 'image/*',
      maxSize: MAX_FILE_SIZE,
      limit: MAX_IMAGE_UPLOAD_FILES,
      upload: uploadImage,
    }),
    Typography,
    MarkdownSuperscript,
    MarkdownSubscript,
    Selection,
    Placeholder.configure({
      placeholder,
    }),
  ]
  if (extraExtensions !== undefined && extraExtensions.length > 0) {
    return [...baseExtensions, ...extraExtensions]
  }
  return baseExtensions
}
