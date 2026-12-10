import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MarkdownStudio } from '../src/client/MarkdownStudio.tsx'
import type { QuoteSummary, SessionInputActionsLike } from '../src/client/quote.ts'

interface DraftQuoteItem {
  readonly id: number
  readonly text: string
  readonly summary?: QuoteSummary
}

interface ChatMessage {
  readonly id: number
  readonly role: 'user' | 'assistant'
  readonly quotes: readonly DraftQuoteItem[]
  readonly text: string
  readonly targetFile?: string
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    return () => { document.documentElement.classList.remove('dark') }
  }, [theme])
  const [quotes, setQuotes] = useState<DraftQuoteItem[]>([])
  const [draftText, setDraftText] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [simulatingId, setSimulatingId] = useState<number | null>(null)

  const draftRevRef = useRef(0)
  const draftTextRef = useRef('')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const nextIdRef = useRef(1)

  draftTextRef.current = draftText

  // Mirrors DSH's native session-scoped `inputActions` contract
  const inputActions = useMemo<SessionInputActionsLike>(
    () => ({
      insertQuote(text: string, summary?: QuoteSummary) {
        if (text.trim() === '') return false
        const id = nextIdRef.current++
        draftRevRef.current += 1
        setQuotes(prev => [...prev, { id, text, summary }])
        requestAnimationFrame(() => {
          textareaRef.current?.focus()
        })
        return true
      },
      captureInsertion() {
        const len = draftTextRef.current.length
        return { start: len, end: len, draftRev: draftRevRef.current }
      },
      insertText(text: string, span) {
        if (span.draftRev !== draftRevRef.current) return false
        const current = draftTextRef.current
        const sep = current.trim() === '' ? '' : '\n'
        const next = `${current.slice(0, span.start)}${sep}${text}${current.slice(span.end)}`
        draftTextRef.current = next
        draftRevRef.current += 1
        setDraftText(next)
        requestAnimationFrame(() => {
          textareaRef.current?.focus()
        })
        return true
      },
    }),
    [],
  )

  const handleSend = useCallback(() => {
    const trimmed = draftText.trim()
    if (trimmed === '' && quotes.length === 0) return

    const userMsgId = nextIdRef.current++
    const targetFile = quotes[0]?.summary?.title ?? 'welcome.md'
    const sentQuotes = [...quotes]

    const assistantMsgId = nextIdRef.current++
    setMessages(prev => [
      ...prev,
      {
        id: userMsgId,
        role: 'user',
        quotes: sentQuotes,
        text: trimmed,
        targetFile,
      },
      {
        id: assistantMsgId,
        role: 'assistant',
        quotes: [],
        text: `已收到关于「${targetFile}」的修改请求。点击下方按钮模拟 AI 助手直接写入磁盘，观察右侧 Tiptap 通过 SSE 实时同步（无闪动）。`,
        targetFile,
      },
    ])
    setQuotes([])
    setDraftText('')
    draftTextRef.current = ''
    draftRevRef.current += 1
  }, [draftText, quotes])

  const handleSimulateAgentEdit = useCallback(async (msgId: number, targetFile: string, note: string) => {
    setSimulatingId(msgId)
    try {
      await fetch('/api/example/simulate-agent-edit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filePath: targetFile, note }),
      })
    } finally {
      setSimulatingId(null)
    }
  }, [])

  return (
    <div className="playground-shell" data-theme={theme}>
      <header className="playground-header">
        <div className="playground-brand">
          <span>@transo/transo-markdown-editor</span>
          <span className="playground-tag">Local Playground · Left Chat + Right Tiptap Studio</span>
        </div>
        <div className="playground-actions">
          <button
            type="button"
            className="playground-btn"
            onClick={() => { setTheme(t => (t === 'light' ? 'dark' : 'light')) }}
          >
            {theme === 'light' ? '🌙 深色主题' : '☀️ 浅色主题'}
          </button>
        </div>
      </header>

      <div className="playground-split">
        <section className="chat-pane" aria-label="主会话模拟区">
          <div className="chat-pane-header">
            <span>主会话（模拟 DSH 左侧对话框）</span>
            <span className="playground-tag">原生 Quote 接入</span>
          </div>

          <div className="chat-transcript">
            {messages.length === 0 ? (
              <div className="chat-empty">
                在右侧 Markdown 编辑器中<strong>划选任意文本</strong>，<br />
                在弹出的浮窗中输入修改意见并点击「引用到对话」，<br />
                内容将以 DSH 原生引用卡片形式代入下方输入框，确认后点击发送。
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`chat-msg ${msg.role === 'user' ? 'chat-msg-user' : 'chat-msg-assistant'}`}
                >
                  <div className="chat-msg-role">{msg.role === 'user' ? '你' : 'AI 助手（本地模拟）'}</div>
                  {msg.quotes.map((q) => (
                    <blockquote key={q.id} className="chat-msg-quote">
                      {q.text}
                    </blockquote>
                  ))}
                  {msg.text !== '' && <div className="chat-msg-body">{msg.text}</div>}
                  {msg.role === 'assistant' && msg.targetFile !== undefined && (
                    <div>
                      <button
                        type="button"
                        className="playground-btn"
                        disabled={simulatingId === msg.id}
                        onClick={() => {
                          void handleSimulateAgentEdit(
                            msg.id,
                            msg.targetFile!,
                            '已根据你在主会话中的引用修改请求完成修订。',
                          )
                        }}
                      >
                        {simulatingId === msg.id ? '写入中…' : `⚡ 模拟助手修改磁盘文档 (${msg.targetFile})`}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="chat-composer-wrap">
            <div className="chat-composer">
              {quotes.length > 0 && (
                <div className="quote-chips">
                  {quotes.map((q) => (
                    <div key={q.id} className="quote-chip" title={q.text}>
                      <div className="quote-chip-main">
                        <span className="quote-chip-label">{q.summary?.label ?? '引用'}</span>
                        <span className="quote-chip-body">{q.summary?.body ?? q.text}</span>
                      </div>
                      <button
                        type="button"
                        className="quote-chip-remove"
                        aria-label="移除引用"
                        onClick={() => { setQuotes(prev => prev.filter(item => item.id !== q.id)) }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                className="composer-textarea"
                value={draftText}
                onChange={(e) => {
                  draftTextRef.current = e.target.value
                  draftRevRef.current += 1
                  setDraftText(e.target.value)
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder="选中右侧文档内容点击「引用到对话」即可代入这里，确认后点击发送…"
              />

              <div className="composer-footer">
                <span className="composer-hint">⌘/Ctrl + Enter 发送 · 不会自动发送</span>
                <button
                  type="button"
                  className="composer-send"
                  disabled={draftText.trim() === '' && quotes.length === 0}
                  onClick={handleSend}
                >
                  发送
                </button>
              </div>
            </div>
          </div>
        </section>

        <main className="editor-pane" aria-label="右侧 Markdown 专属编辑区">
          <MarkdownStudio sessionId="example-session" inputActions={inputActions} />
        </main>
      </div>
    </div>
  )
}
