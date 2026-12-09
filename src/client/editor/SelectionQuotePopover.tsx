import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Editor } from '@tiptap/react'
import { L } from '../i18n.ts'
import { findLineRangeInMarkdown, formatLineRange } from '../quote.ts'
import css from '../studio.module.css'

export interface SelectionQuotePopoverProps {
  readonly editor: Editor | null
  readonly containerRef: RefObject<HTMLDivElement | null>
  readonly filePath: string
  readonly markdownSource: string
  readonly canQuote: boolean
  readonly onQuoteToChat: (selectedText: string, instruction: string) => boolean
}

interface CapturedSelection {
  readonly text: string
  readonly top: number
  readonly left: number
  readonly lineLabel: string | undefined
}

const POPOVER_WIDTH = 340
const POPOVER_ESTIMATED_HEIGHT = 178
const MARGIN = 12

const PRESETS = [
  { zh: '润色表达', en: 'Polish wording', promptZh: '请润色选中内容，使其更准确流畅。', promptEn: 'Polish the selected passage for clarity and flow.' },
  { zh: '精简压缩', en: 'Make concise', promptZh: '请精简选中内容，保留核心要点。', promptEn: 'Condense the selected passage while keeping key points.' },
  { zh: '补充细节', en: 'Expand detail', promptZh: '请补充完善选中部分的细节与说明。', promptEn: 'Expand the selected section with clearer detail.' },
  { zh: '转为表格', en: 'To table', promptZh: '请将选中内容整理为清晰的 Markdown 表格。', promptEn: 'Convert the selected content into a clean Markdown table.' },
  { zh: '翻译', en: 'Translate', promptZh: '请将选中内容翻译为流畅的英文（如为英文则译为中文）。', promptEn: 'Translate the selected content cleanly.' },
] as const

export function SelectionQuotePopover({
  editor,
  containerRef,
  filePath,
  markdownSource,
  canQuote,
  onQuoteToChat,
}: SelectionQuotePopoverProps) {
  const [captured, setCaptured] = useState<CapturedSelection | null>(null)
  const [instruction, setInstruction] = useState('')
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const isInteractingRef = useRef(false)
  const pointerDownRef = useRef(false)
  const rafIdRef = useRef<number | null>(null)
  const dismissedRangeRef = useRef<string | null>(null)
  const sourceRef = useRef(markdownSource)
  sourceRef.current = markdownSource

  const computeAndCapture = useCallback(() => {
    if (editor === null || containerRef.current === null) return
    const { from, to, empty } = editor.state.selection
    if (empty || from === to) {
      dismissedRangeRef.current = null
      if (!isInteractingRef.current) {
        setCaptured(null)
      }
      return
    }
    const rangeKey = `${from}:${to}`
    if (dismissedRangeRef.current === rangeKey) {
      return
    }
    const text = editor.state.doc.textBetween(from, to, '\n', ' ').trim()
    if (text === '') {
      if (!isInteractingRef.current) {
        setCaptured(null)
      }
      return
    }
    try {
      const container = containerRef.current
      const rect = container.getBoundingClientRect()
      const startCoords = editor.view.coordsAtPos(from)
      const endCoords = editor.view.coordsAtPos(to)
      const midX = (startCoords.left + endCoords.right) / 2 - rect.left
      const width = Math.min(POPOVER_WIDTH, Math.max(240, rect.width - MARGIN * 2))
      const left = Math.max(MARGIN, Math.min(rect.width - width - MARGIN, midX - width / 2))

      const selectionTop = Math.min(startCoords.top, endCoords.top) - rect.top
      const selectionBottom = Math.max(startCoords.bottom, endCoords.bottom) - rect.top
      const preferAbove = selectionTop > POPOVER_ESTIMATED_HEIGHT + MARGIN
      const top = preferAbove
        ? Math.max(MARGIN, selectionTop - POPOVER_ESTIMATED_HEIGHT - 8)
        : Math.min(Math.max(MARGIN, rect.height - POPOVER_ESTIMATED_HEIGHT - MARGIN), selectionBottom + 10)

      const lineRange = findLineRangeInMarkdown(sourceRef.current, text)
      setCaptured({
        text,
        top,
        left,
        lineLabel: formatLineRange(lineRange),
      })
    } catch {
      /* coordsAtPos can fail transiently during unmount */
    }
  }, [editor, containerRef])

  const dismiss = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
    if (editor !== null) {
      const { from, to, empty } = editor.state.selection
      dismissedRangeRef.current = !empty && from !== to ? `${from}:${to}` : null
    }
    isInteractingRef.current = false
    setCaptured(null)
    setInstruction('')
  }, [editor])

  useEffect(() => {
    if (editor === null) return

    const onSelectionUpdate = () => {
      if (pointerDownRef.current || isInteractingRef.current) return
      const { from, to, empty } = editor.state.selection
      if (!empty && from !== to && dismissedRangeRef.current !== null && dismissedRangeRef.current !== `${from}:${to}`) {
        dismissedRangeRef.current = null
      }
      computeAndCapture()
    }

    const dom = editor.view.dom
    const onPointerDown = () => {
      pointerDownRef.current = true
      dismissedRangeRef.current = null
    }
    const onPointerUp = () => {
      if (!pointerDownRef.current) return
      pointerDownRef.current = false
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null
        if (!isInteractingRef.current) computeAndCapture()
      })
    }

    editor.on('selectionUpdate', onSelectionUpdate)
    dom.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
      editor.off('selectionUpdate', onSelectionUpdate)
      dom.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [editor, computeAndCapture])

  useEffect(() => {
    if (captured === null) return
    const onDocPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target !== null && popoverRef.current?.contains(target)) {
        isInteractingRef.current = true
        return
      }
      isInteractingRef.current = false
      if (target !== null && editor?.view.dom.contains(target)) {
        return
      }
      dismiss()
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        dismiss()
      }
    }
    document.addEventListener('pointerdown', onDocPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [captured, editor, dismiss])

  const submitQuote = useCallback(() => {
    if (captured === null) return
    const ok = onQuoteToChat(captured.text, instruction)
    if (ok) {
      dismiss()
    }
  }, [captured, instruction, onQuoteToChat, dismiss])

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submitQuote()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      dismiss()
    }
  }

  if (captured === null) return null

  const fileName = filePath.split('/').at(-1) ?? filePath
  const badgeText = captured.lineLabel === undefined ? fileName : `${fileName} ${captured.lineLabel}`

  return (
    <div
      ref={popoverRef}
      className={css.quotePopover}
      style={{ top: `${captured.top}px`, left: `${captured.left}px` }}
      role="dialog"
      aria-label={L('引用选中内容到主会话', 'Quote selection to main chat')}
      onMouseDown={(event) => {
        isInteractingRef.current = true
        const tag = (event.target as HTMLElement | null)?.tagName
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          event.preventDefault()
        }
      }}
    >
      <div className={css.quoteHeader}>
        <div className={css.quoteMeta}>
          <span className={css.quoteBadge} title={filePath}>
            {badgeText}
          </span>
          <span>{L(`${captured.text.length} 字`, `${captured.text.length} chars`)}</span>
        </div>
        <button
          type="button"
          className={css.quoteCloseBtn}
          onClick={dismiss}
          aria-label={L('关闭', 'Close')}
          title={L('关闭 (Esc)', 'Close (Esc)')}
        >
          ×
        </button>
      </div>

      <div className={css.quotePreviewText} title={captured.text}>
        {captured.text}
      </div>

      <div className={css.presetRow}>
        {PRESETS.map((preset) => (
          <button
            key={preset.en}
            type="button"
            className={css.presetChip}
            onClick={() => {
              setInstruction(L(preset.promptZh, preset.promptEn))
              inputRef.current?.focus()
            }}
          >
            {L(preset.zh, preset.en)}
          </button>
        ))}
      </div>

      <div className={css.quoteInputRow}>
        <input
          ref={inputRef}
          type="text"
          className={css.quoteInput}
          value={instruction}
          onChange={e => { setInstruction(e.target.value) }}
          onKeyDown={handleInputKeyDown}
          placeholder={L('输入修改意见（可选）…', 'Describe how to adjust this (optional)…')}
        />
        <button
          type="button"
          className={css.primaryBtn}
          disabled={!canQuote}
          onClick={submitQuote}
          title={L('以原生引用插入左侧主会话输入框', 'Insert as native quote into main chat composer')}
        >
          {L('引用到对话', 'Quote to Chat')}
        </button>
      </div>

      <div className={css.quoteHint}>
        {canQuote
          ? L('将代入左侧主会话输入框，确认后再点击发送', 'Inserts into the main chat composer for you to review and send')
          : L('当前会话输入框暂不可用', 'Main chat composer is currently unavailable')}
      </div>
    </div>
  )
}
