import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { L } from '../i18n.ts'
import css from '../studio.module.css'
import './editor.css'
import { createMarkdownExtensions } from './extensions.ts'
import { SelectionQuotePopover } from './SelectionQuotePopover.tsx'

export interface TiptapMarkdownEditorProps {
  readonly filePath: string
  readonly content: string
  /** Incremented only when disk content arrives externally (initial load or SSE external sync). */
  readonly externalRevision: number
  readonly showToolbar: boolean
  readonly canQuote: boolean
  readonly resolveImage?: (source: string) => string | undefined
  readonly onChange: (markdown: string) => void
  readonly onQuoteToChat: (selectedText: string, instruction: string) => boolean
}

interface MathEditState {
  readonly kind: 'inline' | 'block'
  readonly pos: number
  readonly latex: string
}

export function TiptapMarkdownEditor({
  filePath,
  content,
  externalRevision,
  showToolbar,
  canQuote,
  resolveImage,
  onChange,
  onQuoteToChat,
}: TiptapMarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const initialContentRef = useRef(content)
  const lastExternalRevisionRef = useRef(externalRevision)
  const lastSerializedRef = useRef<string>(content)
  const onChangeRef = useRef(onChange)
  const resolveImageRef = useRef(resolveImage)
  onChangeRef.current = onChange
  resolveImageRef.current = resolveImage

  const [mathEdit, setMathEdit] = useState<MathEditState | null>(null)
  const [, setToolbarTick] = useState(0)

  const extensions = useMemo(
    () =>
      createMarkdownExtensions({
        placeholder: L('开始编写 Markdown 文档…', 'Start writing Markdown…'),
        resolveImage: source => resolveImageRef.current?.(source),
        onMathClick: (kind, node, pos) => {
          const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : ''
          setMathEdit({ kind, pos, latex })
        },
      }),
    [],
  )

  const editor = useEditor(
    {
      immediatelyRender: false,
      extensions,
      content: initialContentRef.current,
      contentType: 'markdown',
      editorProps: {
        attributes: {
          'aria-label': L('Markdown 编辑器', 'Markdown Editor'),
        },
      },
      onCreate: ({ editor: instance }) => {
        try {
          lastSerializedRef.current = instance.getMarkdown()
        } catch {
          lastSerializedRef.current = initialContentRef.current
        }
      },
      onUpdate: ({ editor: instance }) => {
        const nextMarkdown = instance.getMarkdown()
        lastSerializedRef.current = nextMarkdown
        onChangeRef.current(nextMarkdown)
      },
      onSelectionUpdate: () => {
        setToolbarTick(n => n + 1)
      },
      onTransaction: () => {
        setToolbarTick(n => n + 1)
      },
    },
    [extensions],
  )

  // Apply external content updates smoothly in-place without unmounting or flickering.
  useEffect(() => {
    if (editor === null) return
    if (lastExternalRevisionRef.current === externalRevision) return
    lastExternalRevisionRef.current = externalRevision
    if (content === lastSerializedRef.current) return
    setMathEdit(null)
    editor.commands.setContent(content, { contentType: 'markdown', emitUpdate: false })
    try {
      lastSerializedRef.current = editor.getMarkdown()
    } catch {
      lastSerializedRef.current = content
    }
  }, [editor, content, externalRevision])

  const applyMathEdit = useCallback(() => {
    if (editor === null || mathEdit === null) return
    const nextLatex = mathEdit.latex.trim()
    if (nextLatex === '') {
      setMathEdit(null)
      return
    }
    if (mathEdit.kind === 'inline') {
      editor.chain().setNodeSelection(mathEdit.pos).updateInlineMath({ latex: nextLatex }).focus().run()
    } else {
      editor.chain().setNodeSelection(mathEdit.pos).updateBlockMath({ latex: nextLatex }).focus().run()
    }
    setMathEdit(null)
  }, [editor, mathEdit])

  const insertInlineMath = useCallback(() => {
    if (editor === null) return
    editor.chain().focus().insertInlineMath({ latex: 'E = mc^2' }).run()
  }, [editor])

  const insertBlockMath = useCallback(() => {
    if (editor === null) return
    editor.chain().focus().insertBlockMath({ latex: '\\sum_{i=1}^{n} x_i' }).run()
  }, [editor])

  return (
    <div ref={containerRef} className={css.editorColumn}>
      {showToolbar && editor !== null && (
        <div className={css.toolbar} role="toolbar" aria-label={L('格式工具栏', 'Formatting toolbar')}>
          <button
            type="button"
            className={css.tbBtn}
            disabled={!editor.can().undo()}
            onClick={() => { editor.chain().focus().undo().run() }}
            title={L('撤销', 'Undo')}
          >
            ↶
          </button>
          <button
            type="button"
            className={css.tbBtn}
            disabled={!editor.can().redo()}
            onClick={() => { editor.chain().focus().redo().run() }}
            title={L('重做', 'Redo')}
          >
            ↷
          </button>

          <span className={css.tbDivider} />

          {([1, 2, 3] as const).map((level) => (
            <button
              key={level}
              type="button"
              className={`${css.tbBtn} ${editor.isActive('heading', { level }) ? css.tbBtnActive : ''}`}
              onClick={() => { editor.chain().focus().toggleHeading({ level }).run() }}
              title={`H${level}`}
            >
              H{level}
            </button>
          ))}

          <span className={css.tbDivider} />

          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('bold') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleBold().run() }}
            title={L('加粗', 'Bold')}
          >
            <strong>B</strong>
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('italic') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleItalic().run() }}
            title={L('斜体', 'Italic')}
          >
            <em>I</em>
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('strike') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleStrike().run() }}
            title={L('删除线', 'Strikethrough')}
          >
            <s>S</s>
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('code') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleCode().run() }}
            title={L('行内代码', 'Inline Code')}
          >
            {'</>'}
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('highlight') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleHighlight().run() }}
            title={L('高亮', 'Highlight')}
          >
            H
          </button>

          <span className={css.tbDivider} />

          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('bulletList') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleBulletList().run() }}
            title={L('无序列表', 'Bullet List')}
          >
            • {L('列表', 'List')}
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('orderedList') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleOrderedList().run() }}
            title={L('有序列表', 'Ordered List')}
          >
            1.
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('taskList') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleTaskList().run() }}
            title={L('任务列表', 'Task List')}
          >
            ☑
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('blockquote') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleBlockquote().run() }}
            title={L('引用', 'Blockquote')}
          >
            “
          </button>
          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('codeBlock') ? css.tbBtnActive : ''}`}
            onClick={() => { editor.chain().focus().toggleCodeBlock().run() }}
            title={L('代码块', 'Code Block')}
          >
            {'{ }'}
          </button>

          <span className={css.tbDivider} />

          <button
            type="button"
            className={`${css.tbBtn} ${editor.isActive('table') ? css.tbBtnActive : ''}`}
            onClick={() => {
              editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }}
            title={L('插入表格', 'Insert Table')}
          >
            {L('表格', 'Table')}
          </button>
          <button
            type="button"
            className={css.tbBtn}
            onClick={insertInlineMath}
            title={L('插入行内公式', 'Insert Inline Math')}
          >
            $x$
          </button>
          <button
            type="button"
            className={css.tbBtn}
            onClick={insertBlockMath}
            title={L('插入块级公式', 'Insert Block Math')}
          >
            $$
          </button>
          <button
            type="button"
            className={css.tbBtn}
            onClick={() => { editor.chain().focus().setHorizontalRule().run() }}
            title={L('分割线', 'Horizontal Rule')}
          >
            ―
          </button>
        </div>
      )}

      {mathEdit !== null && (
        <div className={css.mathBar}>
          <span className={css.mathLabel}>
            {mathEdit.kind === 'inline' ? 'LaTeX ($…$)' : 'LaTeX ($$…$$)'}
          </span>
          <input
            type="text"
            className={css.mathInput}
            value={mathEdit.latex}
            autoFocus
            onChange={e => { setMathEdit({ ...mathEdit, latex: e.target.value }) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                applyMathEdit()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setMathEdit(null)
              }
            }}
          />
          <button type="button" className={css.primaryBtn} onClick={applyMathEdit}>
            {L('应用', 'Apply')}
          </button>
          <button type="button" className={css.iconBtn} onClick={() => { setMathEdit(null) }}>
            {L('取消', 'Cancel')}
          </button>
        </div>
      )}

      <div className="tme-prose-wrapper">
        <EditorContent editor={editor} />
      </div>

      <SelectionQuotePopover
        editor={editor}
        containerRef={containerRef}
        filePath={filePath}
        markdownSource={content}
        canQuote={canQuote}
        onQuoteToChat={onQuoteToChat}
      />
    </div>
  )
}
