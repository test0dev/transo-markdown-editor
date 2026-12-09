import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildSelectionQuoteDraft,
  findLineRangeInMarkdown,
  insertSelectionQuoteIntoChat,
  type QuoteSummary,
  type SessionInputActionsLike,
} from '../src/client/quote.ts'

describe('selection quote builder and composer insertion', () => {
  const sampleMarkdown = [
    '# PDB 1CRN 结构总结',
    '',
    '## 实验方法',
    '使用 **X 射线衍射** 解析得到 1.50 Å 分辨率结构。',
    '',
    '## 结论',
    '分子量为 4.74 kDa，包含 46 个氨基酸残基。',
  ].join('\n')

  it('finds exact and markdown-stripped line ranges', () => {
    assert.deepEqual(
      findLineRangeInMarkdown(sampleMarkdown, '分子量为 4.74 kDa，包含 46 个氨基酸残基。'),
      { start: 7, end: 7 },
    )
    // Tiptap plain text selection strips **bold** markers
    assert.deepEqual(
      findLineRangeInMarkdown(sampleMarkdown, '使用 X 射线衍射 解析得到 1.50 Å 分辨率结构。'),
      { start: 4, end: 4 },
    )
  })

  it('builds a DSH QuoteSummary and inserts quote + optional instruction without auto-submitting', () => {
    const draft = buildSelectionQuoteDraft({
      filePath: 'reports/1CRN_结构总结报告.md',
      markdownSource: sampleMarkdown,
      selectedText: '分子量为 4.74 kDa，包含 46 个氨基酸残基。',
      instruction: '请补充二硫键数量的说明',
    })

    assert.equal(draft.summary.label, '1CRN_结构总结报告.md L7')
    assert.equal(draft.summary.title, 'reports/1CRN_结构总结报告.md')
    assert.equal(draft.summary.detail, 'L7')
    assert.match(draft.quoteText, /^File: reports\/1CRN_结构总结报告\.md \(L7\)\n分子量为 4\.74 kDa/)

    const calls: Array<{ kind: string; args: unknown[] }> = []
    const fakeInputActions: SessionInputActionsLike = {
      insertQuote(text: string, summary?: QuoteSummary) {
        calls.push({ kind: 'insertQuote', args: [text, summary] })
        return true
      },
      captureInsertion() {
        calls.push({ kind: 'captureInsertion', args: [] })
        return { start: 10, end: 10, draftRev: 2 }
      },
      insertText(text: string, span) {
        calls.push({ kind: 'insertText', args: [text, span] })
        return true
      },
    }

    const ok = insertSelectionQuoteIntoChat(fakeInputActions, draft)
    assert.equal(ok, true)
    assert.deepEqual(
      calls.map(c => c.kind),
      ['insertQuote', 'captureInsertion', 'insertText'],
    )
    assert.equal(calls[2]?.args[0], '请补充二硫键数量的说明')
  })

  it('omits insertText when user leaves adjustment instruction empty', () => {
    const draft = buildSelectionQuoteDraft({
      filePath: 'README.md',
      markdownSource: '# Title\nHello world',
      selectedText: 'Hello world',
      instruction: '   ',
    })

    const calls: string[] = []
    const fakeInputActions: SessionInputActionsLike = {
      insertQuote() {
        calls.push('insertQuote')
        return true
      },
      captureInsertion() {
        calls.push('captureInsertion')
        return { start: 0, end: 0, draftRev: 1 }
      },
      insertText() {
        calls.push('insertText')
        return true
      },
    }

    assert.equal(insertSelectionQuoteIntoChat(fakeInputActions, draft), true)
    assert.deepEqual(calls, ['insertQuote'])
  })
})
