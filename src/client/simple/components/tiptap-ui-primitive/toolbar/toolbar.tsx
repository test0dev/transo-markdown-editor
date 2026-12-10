import { forwardRef } from "react"
import type { HTMLAttributes, KeyboardEvent } from "react"
import { Separator } from "../separator"
import "./toolbar.css"
import { cn } from "../../../lib/tiptap-utils"

type BaseProps = HTMLAttributes<HTMLDivElement>

interface ToolbarProps extends BaseProps {
  variant?: "floating" | "fixed"
}

function navigateToolbar(event: KeyboardEvent<HTMLDivElement>) {
  const { currentTarget, target, key } = event
  if (event.defaultPrevented || !(target instanceof HTMLButtonElement) || !currentTarget.contains(target)) return
  if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return

  const buttons = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"))
  const current = buttons.indexOf(target)
  if (current === -1) return

  const next = key === "Home" ? 0
    : key === "End" ? buttons.length - 1
    : (current + (key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length
  event.preventDefault()
  buttons[next]?.focus()
}

export const Toolbar = forwardRef<HTMLDivElement, ToolbarProps>(
  ({ children, className, onKeyDown, variant = "fixed", ...props }, ref) => {
    return (
      <div
        ref={ref}
        role="toolbar"
        onKeyDown={event => {
          onKeyDown?.(event)
          navigateToolbar(event)
        }}
        aria-label="toolbar"
        data-variant={variant}
        className={cn("tiptap-toolbar", className)}
        {...props}
      >
        {children}
      </div>
    )
  }
)
Toolbar.displayName = "Toolbar"

export const ToolbarGroup = forwardRef<HTMLDivElement, BaseProps>(
  ({ children, className, ...props }, ref) => (
    <div
      ref={ref}
      role="group"
      className={cn("tiptap-toolbar-group", className)}
      {...props}
    >
      {children}
    </div>
  )
)
ToolbarGroup.displayName = "ToolbarGroup"

export const ToolbarSeparator = forwardRef<HTMLDivElement, BaseProps>(
  ({ ...props }, ref) => (
    <Separator ref={ref} orientation="vertical" decorative {...props} />
  )
)
ToolbarSeparator.displayName = "ToolbarSeparator"
