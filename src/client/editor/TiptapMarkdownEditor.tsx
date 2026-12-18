import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EditorContent, EditorContext, useEditor, type Editor, type Extensions } from '@tiptap/react'
import { L } from '../i18n.ts'
import '../simple/components/tiptap-node/blockquote-node/blockquote-node.css'
import '../simple/components/tiptap-node/code-block-node/code-block-node.css'
import '../simple/components/tiptap-node/horizontal-rule-node/horizontal-rule-node.css'
import '../simple/components/tiptap-node/list-node/list-node.css'
import '../simple/components/tiptap-node/image-node/image-node.css'
import '../simple/components/tiptap-node/heading-node/heading-node.css'
import '../simple/components/tiptap-node/paragraph-node/paragraph-node.css'
import '../simple/components/tiptap-node/table-node/table-node.css'
import '../simple/components/tiptap-node/math-node/math-node.css'
import '../simple/components/tiptap-templates/simple/simple-editor.css'
import '../simple/tokens.css'
import { SimpleToolbar } from '../simple/components/tiptap-templates/simple/simple-toolbar.tsx'
import { TableContextBar } from '../simple/components/tiptap-ui/table-dropdown-menu/table-dropdown-menu.tsx'
import { createMarkdownExtensions } from './extensions.ts'
import { ImageSourceContext } from './image-source.tsx'
import { SelectionQuotePopover } from './SelectionQuotePopover.tsx'

export interface TiptapMarkdownEditorProps {
  readonly filePath: string
  readonly content: string
  /** Incremented only when disk content arrives externally (initial load or SSE external sync). */
  readonly externalRevision: number
  readonly showToolbar: boolean
  readonly canQuote: boolean
  readonly resolveImage?: (source: string) => string | undefined
  readonly onUploadImage?: (file: File) => Promise<string>
  readonly onChange: (markdown: string) => void
  readonly onQuoteToChat: (selectedText: string, instruction: string) => boolean
  /** Additional Tiptap extensions merged into `createMarkdownExtensions`. */
  readonly extraExtensions?: Extensions
  /** Invoked when the underlying Tiptap Editor instance becomes ready or is destroyed (`null`). */
  readonly onEditorReady?: (editor: Editor | null) => void
  /** Optional extra controls rendered at the end of the editor toolbar. */
  readonly toolbarSlot?: ReactNode
  /** When true, renders a strict single-row compact formatting toolbar without wrapping. */
  readonly compactToolbar?: boolean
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
  onUploadImage,
  onChange,
  onQuoteToChat,
  extraExtensions,
  onEditorReady,
  toolbarSlot,
  compactToolbar = false,
}: TiptapMarkdownEditorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const lastExternalRevisionRef = useRef(externalRevision)
  const lastSerializedRef = useRef<string>(content)
  const onChangeRef = useRef(onChange)
  const resolveImageRef = useRef(resolveImage)
  const onUploadImageRef = useRef(onUploadImage)
  const onEditorReadyRef = useRef(onEditorReady)
  onChangeRef.current = onChange
  resolveImageRef.current = resolveImage
  onUploadImageRef.current = onUploadImage
  onEditorReadyRef.current = onEditorReady

  // Stabilize inline extraExtensions arrays when extension instances are unchanged.
  const stableExtraExtensionsRef = useRef<Extensions | undefined>(extraExtensions)
  const prevExtra = stableExtraExtensionsRef.current
  const extraExtensionsChanged =
    prevExtra !== extraExtensions &&
    !(
      prevExtra !== undefined &&
      extraExtensions !== undefined &&
      prevExtra.length === extraExtensions.length &&
      prevExtra.every((ext, idx) => ext === extraExtensions[idx])
    )
  if (extraExtensionsChanged) {
    stableExtraExtensionsRef.current = extraExtensions
  }
  const stableExtraExtensions = stableExtraExtensionsRef.current

  const [mathEdit, setMathEdit] = useState<MathEditState | null>(null)

  const uploadImage = useCallback(async (file: File): Promise<string> => {
    const handler = onUploadImageRef.current
    if (handler !== undefined) {
      return await handler(file)
    }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.addEventListener('error', () => { reject(reader.error ?? new Error('Unable to read image')) })
      reader.addEventListener('load', () => { resolve(String(reader.result ?? '')) })
      reader.readAsDataURL(file)
    })
  }, [])

  const extensions = useMemo(
    () =>
      createMarkdownExtensions({
        placeholder: L('开始编写 Markdown 文档…', 'Start writing Markdown…'),
        resolveImage: source => resolveImageRef.current?.(source),
        uploadImage,
        onMathClick: (kind, node, pos) => {
          const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : ''
          setMathEdit({ kind, pos, latex })
        },
        extraExtensions: stableExtraExtensions,
      }),
    [uploadImage, stableExtraExtensions],
  )

  const editor = useEditor(
    {
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      extensions,
      content: lastSerializedRef.current,
      contentType: 'markdown',
      editorProps: {
        attributes: {
          autocomplete: 'off',
          autocorrect: 'off',
          autocapitalize: 'off',
          'aria-label': L('Markdown 编辑器', 'Markdown Editor'),
          class: 'simple-editor',
        },
        handlePaste: (view, event) => {
          const items = Array.from(event.clipboardData?.items ?? [])
          const imageFiles = items
            .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
            .map(item => item.getAsFile())
            .filter((file): file is File => file !== null)
          if (imageFiles.length === 0) return false
          event.preventDefault()
          void (async () => {
            for (const file of imageFiles) {
              try {
                const src = await uploadImage(file)
                const alt = file.name.replace(/\.[^/.]+$/u, '') || 'image'
                const imageNode = view.state.schema.nodes.image?.create({ src, alt })
                if (imageNode !== undefined) {
                  view.dispatch(view.state.tr.replaceSelectionWith(imageNode).scrollIntoView())
                }
              } catch {
                /* upload errors are surfaced via Studio toast */
              }
            }
          })()
          return true
        },
        handleDrop: (view, event, _slice, moved) => {
          if (moved) return false
          const files = Array.from(event.dataTransfer?.files ?? []).filter(file => file.type.startsWith('image/'))
          if (files.length === 0) return false
          event.preventDefault()
          const dropCoords = view.posAtCoords({ left: event.clientX, top: event.clientY })
          void (async () => {
            for (const file of files) {
              try {
                const src = await uploadImage(file)
                const alt = file.name.replace(/\.[^/.]+$/u, '') || 'image'
                const imageNode = view.state.schema.nodes.image?.create({ src, alt })
                if (imageNode !== undefined) {
                  const pos = dropCoords?.pos ?? view.state.selection.to
                  view.dispatch(view.state.tr.insert(pos, imageNode).scrollIntoView())
                }
              } catch {
                /* upload errors are surfaced via Studio toast */
              }
            }
          })()
          return true
        },
      },
      onCreate: ({ editor: instance }) => {
        try {
          lastSerializedRef.current = instance.getMarkdown()
        } catch {
          /* keep lastSerializedRef.current */
        }
      },
      onUpdate: ({ editor: instance, transaction }) => {
        if (!transaction.docChanged) return
        const nextMarkdown = instance.getMarkdown()
        if (nextMarkdown === lastSerializedRef.current) return
        lastSerializedRef.current = nextMarkdown
        onChangeRef.current(nextMarkdown)
      },
    },
    [extensions],
  )

  useEffect(() => {
    if (editor === null || editor.isDestroyed) {
      onEditorReadyRef.current?.(null)
      return
    }
    onEditorReadyRef.current?.(editor)
    return () => {
      onEditorReadyRef.current?.(null)
    }
  }, [editor])

  // Apply external content updates smoothly in-place without unmounting or flickering.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) return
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
      editor.chain().focus().updateInlineMath({ pos: mathEdit.pos, latex: nextLatex }).run()
    } else {
      editor.chain().focus().updateBlockMath({ pos: mathEdit.pos, latex: nextLatex }).run()
    }
    setMathEdit(null)
  }, [editor, mathEdit])

  return (
    <div ref={containerRef} className="simple-editor-wrapper">
      <EditorContext.Provider value={{ editor }}>
        {showToolbar && (
          <SimpleToolbar
            onUploadImage={uploadImage}
            toolbarSlot={toolbarSlot}
            compact={compactToolbar}
          />
        )}

        <TableContextBar editor={editor} />

        {mathEdit !== null && (
          <form
            className="simple-editor-math-bar"
            aria-label="LaTeX"
            onSubmit={(e) => {
              e.preventDefault()
              applyMathEdit()
            }}
          >
            {mathEdit.kind === 'block' ? (
              <textarea
                className="simple-editor-math-input"
                aria-label="LaTeX"
                rows={3}
                value={mathEdit.latex}
                autoFocus
                onChange={e => { setMathEdit({ ...mathEdit, latex: e.target.value }) }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setMathEdit(null)
                  } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault()
                    applyMathEdit()
                  }
                }}
              />
            ) : (
              <input
                type="text"
                className="simple-editor-math-input"
                aria-label="LaTeX"
                value={mathEdit.latex}
                autoFocus
                onChange={e => { setMathEdit({ ...mathEdit, latex: e.target.value }) }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setMathEdit(null)
                  }
                }}
              />
            )}
            <div className="simple-editor-math-actions">
              <button type="submit" className="simple-editor-math-button">
                {L('应用', 'Apply')}
              </button>
              <button
                type="button"
                className="simple-editor-math-button"
                onClick={() => { setMathEdit(null) }}
              >
                {L('取消', 'Cancel')}
              </button>
            </div>
          </form>
        )}

        <div className="simple-editor-scroll">
          <ImageSourceContext.Provider value={resolveImage}>
            <EditorContent editor={editor} role="presentation" className="simple-editor-content" />
          </ImageSourceContext.Provider>
        </div>

        <SelectionQuotePopover
          editor={editor}
          containerRef={containerRef}
          filePath={filePath}
          markdownSource={content}
          canQuote={canQuote}
          onQuoteToChat={onQuoteToChat}
        />
      </EditorContext.Provider>
    </div>
  )
}
