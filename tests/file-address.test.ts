import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { fileAddressBasename, isMarkdownFilePath, parseSessionFileAddress } from '../src/client/file-address.ts'

describe('DSH session file address parsing', () => {
  it('parses relative and absolute session file addresses with CJK/spaces', () => {
    const rel = parseSessionFileAddress(
      'dsh-resource://file/session/session-bc9794a7-1bb9-43a4-99bb-23f29d1fa1de/docs/1CRN_%E7%BB%93%E6%9E%84%E6%80%BB%E7%BB%93%E6%8A%A5%E5%91%8A.md',
    )
    assert.deepEqual(rel, {
      sessionId: 'session-bc9794a7-1bb9-43a4-99bb-23f29d1fa1de',
      path: 'docs/1CRN_结构总结报告.md',
    })
    assert.equal(isMarkdownFilePath(rel.path), true)
    assert.equal(
      fileAddressBasename(
        'dsh-resource://file/session/session-bc9794a7-1bb9-43a4-99bb-23f29d1fa1de/docs/1CRN_%E7%BB%93%E6%9E%84%E6%80%BB%E7%BB%93%E6%8A%A5%E5%91%8A.md',
      ),
      '1CRN_结构总结报告.md',
    )

    const abs = parseSessionFileAddress(
      'dsh-resource://file/session/s1//Users/huliang/Desktop/markdown-test/notes.markdown?line=10',
    )
    assert.deepEqual(abs, {
      sessionId: 's1',
      path: '/Users/huliang/Desktop/markdown-test/notes.markdown',
    })
    assert.equal(isMarkdownFilePath(abs.path), true)
  })

  it('ignores non-session addresses, guide page addresses, and non-markdown paths', () => {
    assert.equal(parseSessionFileAddress('sidebar://page/transo-markdown-editor'), undefined)
    assert.equal(parseSessionFileAddress('dsh-resource://file/absolute/Users/me/notes.md'), undefined)
    assert.equal(isMarkdownFilePath('notes.txt'), false)
    assert.equal(isMarkdownFilePath('README.MD'), true)
  })
})
