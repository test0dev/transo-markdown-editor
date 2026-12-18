import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Node } from '@tiptap/core'
import { MarkdownManager } from '@tiptap/markdown'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

/** Sample inline citation node exercising extraExtensions + Markdown round-trip. */
const TestCitationNode = Node.create({
  name: 'testCitation',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      ids: { default: '' },
    }
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', { ...HTMLAttributes, 'data-citation-ids': HTMLAttributes.ids }]
  },
  markdownTokenizer: {
    name: 'testCitation',
    level: 'inline',
    start(source: string) {
      return source.indexOf('[@')
    },
    tokenize(source: string) {
      const match = /^\[(@[^\]]+)\]/u.exec(source)
      if (match === null) return undefined
      return {
        type: 'testCitation',
        raw: match[0],
        ids: match[1]!,
      }
    },
  },
  parseMarkdown(token) {
    return {
      type: 'testCitation',
      attrs: { ids: typeof token.ids === 'string' ? token.ids : '' },
    }
  },
  renderMarkdown(node) {
    const ids = typeof node.attrs?.ids === 'string' ? node.attrs.ids : ''
    return `[${ids}]`
  },
})

describe('reusable library exports (./editor and ./docx-export)', () => {
  it('merges extraExtensions in createMarkdownExtensions and preserves Markdown + math round-trip', async () => {
    const editorBundleUrl = pathToFileURL(resolve(repoRoot, 'lib/editor.js')).href
    const editorMod = await import(editorBundleUrl) as typeof import('../src/client/editor/index.ts')

    assert.equal(typeof editorMod.TiptapMarkdownEditor, 'function')
    assert.equal(typeof editorMod.createMarkdownExtensions, 'function')
    assert.equal(typeof editorMod.SelectionQuotePopover, 'function')
    assert.equal(typeof editorMod.buildSelectionQuoteDraft, 'function')
    assert.equal(typeof editorMod.insertSelectionQuoteIntoChat, 'function')

    const baseExtensions = editorMod.createMarkdownExtensions()
    const extendedExtensions = editorMod.createMarkdownExtensions({
      extraExtensions: [TestCitationNode],
    })
    assert.equal(extendedExtensions.length, baseExtensions.length + 1)

    const manager = new MarkdownManager({ extensions: extendedExtensions })
    const source = 'Results agree with prior work [@smith2024; @doe2025] and $E = mc^2$.'
    const parsed = manager.parse(source)
    const paragraph = parsed.content?.[0]
    assert.equal(paragraph?.type, 'paragraph')
    const citation = paragraph?.content?.find(node => node.type === 'testCitation')
    assert.deepEqual(citation?.attrs, { ids: '@smith2024; @doe2025' })
    const math = paragraph?.content?.find(node => node.type === 'inlineMath')
    assert.deepEqual(math?.attrs, { latex: 'E = mc^2' })

    const serialized = manager.serialize(parsed)
    assert.ok(serialized.includes('[@smith2024; @doe2025]'))
    assert.ok(serialized.includes('$E = mc^2$'))
  })

  it('auto-injects editor and node CSS in lib/editor.js and emits lib/editor.d.ts', async () => {
    const editorJsPath = resolve(repoRoot, 'lib/editor.js')
    const editorDtsPath = resolve(repoRoot, 'lib/editor.d.ts')
    assert.ok(existsSync(editorJsPath), 'lib/editor.js should exist')
    assert.ok(existsSync(editorDtsPath), 'lib/editor.d.ts should exist')

    const [editorJs, editorDts] = await Promise.all([
      readFile(editorJsPath, 'utf8'),
      readFile(editorDtsPath, 'utf8'),
    ])

    for (const cssFile of ['tokens.css', 'math-node.css', 'table-node.css', 'simple-editor.css', 'toolbar.css', 'studio.module.css']) {
      assert.ok(
        editorJs.includes(`@transo/transo-markdown-editor/${cssFile}`),
        `lib/editor.js should inject ${cssFile}`,
      )
    }

    assert.match(editorDts, /extraExtensions\?:/)
    assert.match(editorDts, /onEditorReady\?:/)
    assert.match(editorDts, /toolbarSlot\?:/)
    assert.match(editorDts, /compactToolbar\?:/)
    assert.match(editorDts, /TiptapMarkdownEditorProps/)
    assert.match(editorDts, /createMarkdownExtensions/)
    assert.match(editorDts, /SelectionQuotePopover/)
    assert.match(editorJs, /simple-editor-toolbar--compact/)
  })

  it('exports working markdownToDocxBuffer, parseMarkdown, and exportMarkdown from lib/docx-export.js', async () => {
    const docxJsPath = resolve(repoRoot, 'lib/docx-export.js')
    const docxDtsPath = resolve(repoRoot, 'lib/docx-export.d.ts')
    assert.ok(existsSync(docxJsPath), 'lib/docx-export.js should exist')
    assert.ok(existsSync(docxDtsPath), 'lib/docx-export.d.ts should exist')

    const docxMod = await import(pathToFileURL(docxJsPath).href) as typeof import('../src/host/export/index.ts')
    assert.equal(typeof docxMod.markdownToDocxBuffer, 'function')
    assert.equal(typeof docxMod.parseMarkdown, 'function')
    assert.equal(typeof docxMod.exportMarkdown, 'function')

    const sample = '# Paper Draft\n\nInline math $x^2 + y^2 = z^2$.\n'
    const parsed = docxMod.parseMarkdown(sample)
    assert.equal(parsed.ast.type, 'root')

    const buffer = await docxMod.markdownToDocxBuffer(sample, { title: 'Paper Draft' })
    assert.equal(buffer[0], 0x50)
    assert.equal(buffer[1], 0x4b)

    const result = await docxMod.exportMarkdown('docx', sample, { title: 'Paper Draft' })
    assert.equal(result.format, 'docx')
    assert.equal(result.extension, '.docx')
    assert.equal(result.buffer[0], 0x50)
    assert.equal(result.buffer[1], 0x4b)

    const docxDts = await readFile(docxDtsPath, 'utf8')
    assert.match(docxDts, /markdownToDocxBuffer/)
    assert.match(docxDts, /parseMarkdown/)
    assert.match(docxDts, /exportMarkdown/)
  })

  it('preserves existing DSH plugin bundles lib/index.js and lib/client.js', async () => {
    const indexPath = resolve(repoRoot, 'lib/index.js')
    const clientPath = resolve(repoRoot, 'lib/client.js')
    assert.ok(existsSync(indexPath), 'lib/index.js should exist')
    assert.ok(existsSync(clientPath), 'lib/client.js should exist')

    const clientHead = (await readFile(clientPath, 'utf8')).slice(0, 200)
    assert.match(clientHead, /window\.__ModuleLoader__\.load/)
  })
})
