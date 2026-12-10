import { useCallback, useEffect, useState } from "react"
import { type Editor } from "@tiptap/react"
import { L } from "../../../../i18n.ts"
import { useTiptapEditor } from "../../../hooks/use-tiptap-editor"
import { ChevronDownIcon } from "../../tiptap-icons/chevron-down-icon"
import { Button, ButtonGroup, type ButtonProps } from "../../tiptap-ui-primitive/button"
import { Card, CardBody } from "../../tiptap-ui-primitive/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../tiptap-ui-primitive/dropdown-menu"
import { Separator } from "../../tiptap-ui-primitive/separator"

function TableIcon({ className }: { readonly className?: string }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18" />
      <path d="M3 15h18" />
      <path d="M9 3v18" />
      <path d="M15 3v18" />
    </svg>
  )
}

export interface TableDropdownMenuProps extends Omit<ButtonProps, "type"> {
  readonly editor?: Editor
  readonly portal?: boolean
}

export function TableDropdownMenu({
  editor: providedEditor,
  portal = false,
  ...props
}: TableDropdownMenuProps) {
  const { editor } = useTiptapEditor(providedEditor)
  const [isOpen, setIsOpen] = useState(false)
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!editor) return
    const bump = () => { setTick(t => t + 1) }
    editor.on("selectionUpdate", bump)
    editor.on("transaction", bump)
    return () => {
      editor.off("selectionUpdate", bump)
      editor.off("transaction", bump)
    }
  }, [editor])

  const run = useCallback(
    (action: (ed: Editor) => boolean) => {
      if (!editor) return
      action(editor)
      setIsOpen(false)
    },
    [editor],
  )

  if (!editor || !editor.isEditable) {
    return null
  }

  const inTable = editor.isActive("table")
  const canInsert = editor.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true })

  return (
    <DropdownMenu open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          data-style="ghost"
          data-active-state={inTable ? "on" : "off"}
          role="button"
          tabIndex={-1}
          aria-label={L("表格", "Table")}
          tooltip={L("表格", "Table")}
          {...props}
        >
          <TableIcon className="tiptap-button-icon" />
          <ChevronDownIcon className="tiptap-button-dropdown-small" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" portal={portal}>
        <Card>
          <CardBody>
            <ButtonGroup>
              <DropdownMenuItem asChild>
                <Button
                  type="button"
                  data-style="ghost"
                  showTooltip={false}
                  disabled={!canInsert}
                  onClick={() => {
                    run(ed => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())
                  }}
                >
                  <span className="tiptap-button-text">{L("插入表格 (3×3)", "Insert Table (3×3)")}</span>
                </Button>
              </DropdownMenuItem>

              {inTable && (
                <>
                  <Separator orientation="horizontal" />
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().addRowBefore()}
                      onClick={() => { run(ed => ed.chain().focus().addRowBefore().run()) }}
                    >
                      <span className="tiptap-button-text">{L("上方插入行", "Add Row Above")}</span>
                    </Button>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().addRowAfter()}
                      onClick={() => { run(ed => ed.chain().focus().addRowAfter().run()) }}
                    >
                      <span className="tiptap-button-text">{L("下方插入行", "Add Row Below")}</span>
                    </Button>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().deleteRow()}
                      onClick={() => { run(ed => ed.chain().focus().deleteRow().run()) }}
                    >
                      <span className="tiptap-button-text">{L("删除当前行", "Delete Row")}</span>
                    </Button>
                  </DropdownMenuItem>

                  <Separator orientation="horizontal" />
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().addColumnBefore()}
                      onClick={() => { run(ed => ed.chain().focus().addColumnBefore().run()) }}
                    >
                      <span className="tiptap-button-text">{L("左侧插入列", "Add Column Left")}</span>
                    </Button>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().addColumnAfter()}
                      onClick={() => { run(ed => ed.chain().focus().addColumnAfter().run()) }}
                    >
                      <span className="tiptap-button-text">{L("右侧插入列", "Add Column Right")}</span>
                    </Button>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().deleteColumn()}
                      onClick={() => { run(ed => ed.chain().focus().deleteColumn().run()) }}
                    >
                      <span className="tiptap-button-text">{L("删除当前列", "Delete Column")}</span>
                    </Button>
                  </DropdownMenuItem>

                  <Separator orientation="horizontal" />
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().toggleHeaderRow()}
                      onClick={() => { run(ed => ed.chain().focus().toggleHeaderRow().run()) }}
                    >
                      <span className="tiptap-button-text">{L("切换表头行", "Toggle Header Row")}</span>
                    </Button>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Button
                      type="button"
                      data-style="ghost"
                      showTooltip={false}
                      disabled={!editor.can().deleteTable()}
                      onClick={() => { run(ed => ed.chain().focus().deleteTable().run()) }}
                    >
                      <span className="tiptap-button-text" style={{ color: "var(--dsw-alias-state-error-primary, #ef4444)" }}>
                        {L("删除表格", "Delete Table")}
                      </span>
                    </Button>
                  </DropdownMenuItem>
                </>
              )}
            </ButtonGroup>
          </CardBody>
        </Card>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function TableContextBar({ editor }: { readonly editor: Editor | null }) {
  const [, setTick] = useState(0)

  useEffect(() => {
    if (!editor) return
    const bump = () => { setTick(t => t + 1) }
    editor.on("selectionUpdate", bump)
    editor.on("transaction", bump)
    return () => {
      editor.off("selectionUpdate", bump)
      editor.off("transaction", bump)
    }
  }, [editor])

  if (!editor || !editor.isEditable || !editor.isActive("table")) {
    return null
  }

  return (
    <div className="tme-table-bar" role="toolbar" aria-label={L("表格操作栏", "Table actions")}>
      <span className="tme-table-bar-label">{L("表格", "Table")}</span>
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().addRowBefore()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().addRowBefore().run() }}
      >
        {L("+ 上方行", "+ Row Above")}
      </button>
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().addRowAfter()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().addRowAfter().run() }}
      >
        {L("+ 下方行", "+ Row Below")}
      </button>
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().deleteRow()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().deleteRow().run() }}
      >
        {L("- 删行", "- Row")}
      </button>
      <span className="tme-table-bar-sep" aria-hidden="true" />
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().addColumnBefore()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().addColumnBefore().run() }}
      >
        {L("+ 左列", "+ Col Left")}
      </button>
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().addColumnAfter()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().addColumnAfter().run() }}
      >
        {L("+ 右列", "+ Col Right")}
      </button>
      <button
        type="button"
        className="tme-table-bar-btn"
        disabled={!editor.can().deleteColumn()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().deleteColumn().run() }}
      >
        {L("- 删列", "- Col")}
      </button>
      <span className="tme-table-bar-sep" aria-hidden="true" />
      <button
        type="button"
        className="tme-table-bar-btn tme-table-bar-danger"
        disabled={!editor.can().deleteTable()}
        onMouseDown={e => { e.preventDefault() }}
        onClick={() => { editor.chain().focus().deleteTable().run() }}
      >
        {L("删除表格", "Delete Table")}
      </button>
    </div>
  )
}
