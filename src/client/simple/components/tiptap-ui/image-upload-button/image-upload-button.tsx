import { forwardRef } from "react"
import type { MouseEvent } from "react"
import { L } from "../../../../i18n.ts"
import { parseShortcutKeys } from "../../../lib/tiptap-utils"
import type { UseImageUploadConfig } from "./"
import { IMAGE_UPLOAD_SHORTCUT_KEY, useImageUpload } from "./"
import type { ButtonProps } from "../../tiptap-ui-primitive/button"
import { Button } from "../../tiptap-ui-primitive/button"
import { Badge } from "../../tiptap-ui-primitive/badge"

export interface ImageUploadButtonProps
  extends Omit<ButtonProps, "type">,
    UseImageUploadConfig {
  text?: string
  showShortcut?: boolean
}

export function ImageShortcutBadge({
  shortcutKeys = IMAGE_UPLOAD_SHORTCUT_KEY,
}: {
  shortcutKeys?: string
}) {
  return <Badge>{parseShortcutKeys({ shortcutKeys })}</Badge>
}

export const ImageUploadButton = forwardRef<
  HTMLButtonElement,
  ImageUploadButtonProps
>(
  (
    {
      editor: providedEditor,
      text,
      hideWhenUnavailable = false,
      onUploadImage,
      onInserted,
      showShortcut = false,
      onClick,
      children,
      ...buttonProps
    },
    ref,
  ) => {
    const {
      isVisible,
      disabled,
      isUploading,
      inputRef,
      openFilePicker,
      insertFiles,
      error,
      shortcutKeys,
      Icon,
    } = useImageUpload({
      editor: providedEditor,
      hideWhenUnavailable,
      onUploadImage,
      onInserted,
    })

    function handleClick(event: MouseEvent<HTMLButtonElement>) {
      onClick?.(event)
      if (!event.defaultPrevented) openFilePicker()
    }

    if (!isVisible) {
      return null
    }

    const label = isUploading ? L("上传中…", "Uploading…") : L("插入图片", "Add image")

    return (
      <>
        <Button
          type="button"
          data-style="ghost"
          tabIndex={-1}
          aria-label={label}
          tooltip={label}
          onMouseDown={event => event.preventDefault()}
          onClick={handleClick}
          {...buttonProps}
          disabled={disabled || buttonProps.disabled}
          ref={ref}
        >
          {children ?? (
            <>
              <Icon className="tiptap-button-icon" />
              {text && <span className="tiptap-button-text">{isUploading ? L("上传中…", "Uploading…") : text}</span>}
              {showShortcut && <ImageShortcutBadge shortcutKeys={shortcutKeys} />}
            </>
          )}
        </Button>
        <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={insertFiles} />
        {error && (
          <span role="alert" className="simple-editor-upload-error">
            {error}
          </span>
        )}
      </>
    )
  },
)

ImageUploadButton.displayName = "ImageUploadButton"
