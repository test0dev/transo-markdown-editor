import type { ReactNode } from "react"
import { L } from "../../../../i18n.ts"
import {
  Toolbar,
  ToolbarGroup,
  ToolbarSeparator,
} from "../../tiptap-ui-primitive/toolbar"
import { BlockquoteButton } from "../../tiptap-ui/blockquote-button"
import { CodeBlockButton } from "../../tiptap-ui/code-block-button"
import { ColorHighlightPopover } from "../../tiptap-ui/color-highlight-popover"
import { HeadingDropdownMenu } from "../../tiptap-ui/heading-dropdown-menu"
import { ImageUploadButton, type ImageUploadHandler } from "../../tiptap-ui/image-upload-button"
import { LinkPopover } from "../../tiptap-ui/link-popover"
import { ListDropdownMenu } from "../../tiptap-ui/list-dropdown-menu"
import { MarkButton } from "../../tiptap-ui/mark-button"
import { TableDropdownMenu } from "../../tiptap-ui/table-dropdown-menu/table-dropdown-menu.tsx"
import { TextAlignButton } from "../../tiptap-ui/text-align-button"
import { UndoRedoButton } from "../../tiptap-ui/undo-redo-button"

export interface SimpleToolbarProps {
  readonly onUploadImage?: ImageUploadHandler | undefined
  readonly toolbarSlot?: ReactNode
  readonly compact?: boolean | undefined
}

/**
 * Official Tiptap Simple Editor toolbar (without search, theme toggle, or formula insert).
 * @see https://tiptap.dev/docs/ui-components/templates/simple-editor
 */
export function SimpleToolbar({ onUploadImage, toolbarSlot, compact = false }: SimpleToolbarProps) {
  const hasToolbarSlot = toolbarSlot !== undefined && toolbarSlot !== null && toolbarSlot !== false

  if (compact) {
    return (
      <Toolbar
        className="simple-editor-toolbar simple-editor-toolbar--compact"
        data-compact="true"
        aria-label={L("Markdown 格式工具栏", "Markdown formatting toolbar")}
      >
        <ToolbarGroup>
          <UndoRedoButton action="undo" />
          <UndoRedoButton action="redo" />
        </ToolbarGroup>

        <ToolbarSeparator />

        <ToolbarGroup>
          <HeadingDropdownMenu levels={[1, 2, 3, 4]} />
          <ListDropdownMenu types={["bulletList", "orderedList", "taskList"]} />
        </ToolbarGroup>

        <ToolbarSeparator />

        <ToolbarGroup>
          <MarkButton type="bold" />
          <MarkButton type="italic" />
          <MarkButton type="code" />
          <LinkPopover />
        </ToolbarGroup>

        <ToolbarSeparator />

        <ToolbarGroup>
          <TableDropdownMenu />
          <ImageUploadButton onUploadImage={onUploadImage} />
        </ToolbarGroup>

        {hasToolbarSlot && (
          <>
            <ToolbarSeparator />
            <ToolbarGroup>{toolbarSlot}</ToolbarGroup>
          </>
        )}
      </Toolbar>
    )
  }

  return (
    <Toolbar
      className="simple-editor-toolbar"
      aria-label={L("Markdown 格式工具栏", "Markdown formatting toolbar")}
    >
      <ToolbarGroup>
        <UndoRedoButton action="undo" />
        <UndoRedoButton action="redo" />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <HeadingDropdownMenu levels={[1, 2, 3, 4]} />
        <ListDropdownMenu types={["bulletList", "orderedList", "taskList"]} />
        <BlockquoteButton />
        <CodeBlockButton />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <MarkButton type="bold" />
        <MarkButton type="italic" />
        <MarkButton type="strike" />
        <MarkButton type="code" />
        <MarkButton type="underline" />
        <ColorHighlightPopover />
        <LinkPopover />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <TextAlignButton align="left" />
        <TextAlignButton align="center" />
        <TextAlignButton align="right" />
        <TextAlignButton align="justify" />
      </ToolbarGroup>

      <ToolbarSeparator />

      <ToolbarGroup>
        <TableDropdownMenu />
        <ImageUploadButton onUploadImage={onUploadImage} />
      </ToolbarGroup>

      {hasToolbarSlot && (
        <>
          <ToolbarSeparator />
          <ToolbarGroup>{toolbarSlot}</ToolbarGroup>
        </>
      )}
    </Toolbar>
  )
}
