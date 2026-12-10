import { createContext, useContext } from 'react'
import { Image, type ImageOptions } from '@tiptap/extension-image'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'

/** A display-only resolver; the editor retains authored image destinations in its document. */
export const ImageSourceContext = createContext<((source: string) => string | undefined) | undefined>(undefined)

function ImageNode({ node, selected, HTMLAttributes }: NodeViewProps) {
  const resolve = useContext(ImageSourceContext)
  const source = typeof node.attrs.src === 'string' ? node.attrs.src : undefined
  return <NodeViewWrapper className="markdown-image">
    <img {...HTMLAttributes} src={source === undefined ? undefined : resolve === undefined ? source : resolve(source)}
      className={selected ? 'ProseMirror-selectednode' : undefined} data-drag-handle />
  </NodeViewWrapper>
}

/** Change only the displayed image URL, leaving Markdown serialization unchanged. */
export const ResolvedImage = Image.extend<ImageOptions & {
  resolveImage?: ((source: string) => string | undefined) | undefined
}>({
  // EditorContent temporarily removes node views when detaching; keep that schema DOM resolved too.
  renderHTML({ HTMLAttributes }) {
    const source = typeof HTMLAttributes.src === 'string' ? HTMLAttributes.src : undefined
    const resolved = source === undefined ? null : this.options.resolveImage === undefined ? source : this.options.resolveImage(source) ?? null
    return ['img', { ...this.options.HTMLAttributes, ...HTMLAttributes, src: resolved }]
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageNode)
  },
})
