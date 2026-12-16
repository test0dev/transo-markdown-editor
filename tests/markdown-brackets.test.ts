import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { describe, it } from 'node:test'
import { MarkdownManager } from '@tiptap/markdown'

// Use the editor's real extensions without loading browser-only styles in Node.
const hooks = registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true }
    return nextLoad(url, context)
  },
})
const { createMarkdownExtensions } = await import('../src/client/editor/extensions.ts')
hooks.deregister()
const markdown = new MarkdownManager({ extensions: createMarkdownExtensions() })

describe('display math and escaped Markdown brackets', () => {
  it('reopens saved text with bracketed names, tables and citations intact', () => {
    const original = markdown.parse('样品 benzo[d]imidazole\n\n## Results\n\n| id |\n|---|\n| [M+H] |\n\nReference [1]')
    const saved = markdown.serialize(original)
    assert.ok(saved.includes('benzo\\[d\\]imidazole'))
    const reopened = markdown.parse(saved)
    assert.deepEqual(reopened, original)
  })

  it('does not pair a closed bracket in prose with a later citation', () => {
    const doc = markdown.parse('\\[1\\] First item\n\n## Section\n\nLast item \\[2\\]')
    assert.deepEqual(doc.content?.map(node => node.type), ['paragraph', 'heading', 'paragraph'])
  })

  it('keeps real bracket and dollar math blocks after prose', () => {
    const doc = markdown.parse('Text\n\\[x+1\\]\n\n\\[\ny=2\n\\]\n\n$$z=3$$')
    assert.deepEqual(doc.content?.filter(node => node.type === 'blockMath').map(node => node.attrs?.latex), [
      'x+1', 'y=2', 'z=3',
    ])
  })
})
