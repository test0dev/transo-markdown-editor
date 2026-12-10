"use client"

import { useRef, useState } from "react"
import type { ChangeEvent } from "react"
import { useHotkeys } from "react-hotkeys-hook"
import type { Editor } from "@tiptap/react"
import { L } from "../../../../i18n.ts"
import { useTiptapEditor } from "../../../hooks/use-tiptap-editor"
import { useIsMobile } from "../../../hooks/use-mobile"
import {
  handleImageUpload,
  isExtensionAvailable,
  MAX_FILE_SIZE,
  MAX_IMAGE_UPLOAD_FILES,
} from "../../../lib/tiptap-utils"
import { ImagePlusIcon } from "../../tiptap-icons/image-plus-icon"

export const IMAGE_UPLOAD_SHORTCUT_KEY = "mod+shift+i"

export type ImageUploadHandler = (file: File) => Promise<string>

export interface UseImageUploadConfig {
  editor?: Editor | null | undefined
  hideWhenUnavailable?: boolean
  onUploadImage?: ImageUploadHandler | undefined
  onInserted?: (() => void) | undefined
}

export function useImageUpload({
  editor: providedEditor,
  hideWhenUnavailable = false,
  onUploadImage,
  onInserted,
}: UseImageUploadConfig = {}) {
  const { editor } = useTiptapEditor(providedEditor)
  const isMobile = useIsMobile()
  const inputRef = useRef<HTMLInputElement>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [error, setError] = useState<string>()
  const hasImage = editor?.isEditable === true && isExtensionAvailable(editor, "image")
  const canInsert = hasImage && editor.can().setImage({ src: "" })
  const isVisible = hasImage && (!hideWhenUnavailable || canInsert)

  function openFilePicker() {
    if (!canInsert || isUploading) return
    setError(undefined)
    inputRef.current?.click()
  }

  async function insertFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const files = Array.from(input.files ?? [])
    input.value = ""
    if (!editor || !canInsert || isUploading || files.length === 0) return
    if (files.length > MAX_IMAGE_UPLOAD_FILES) {
      setError(L(`一次最多插入 ${MAX_IMAGE_UPLOAD_FILES} 张图片`, `At most ${MAX_IMAGE_UPLOAD_FILES} images at once`))
      return
    }
    if (files.some(file => !file.type.startsWith("image/"))) {
      setError(L("仅支持图片文件", "Only image files are supported"))
      return
    }
    if (files.some(file => file.size > MAX_FILE_SIZE)) {
      setError(L(`单张图片不能超过 ${MAX_FILE_SIZE / (1024 * 1024)} MB`, `Image must be under ${MAX_FILE_SIZE / (1024 * 1024)} MB`))
      return
    }

    const upload = onUploadImage ?? handleImageUpload
    setIsUploading(true)
    setError(undefined)
    try {
      const images = await Promise.all(
        files.map(async (file) => {
          const src = await upload(file)
          const alt = file.name
            .replace(/\.[^/.]+$/u, "")
            .replace(/[\\[\]]/gu, "\\$&")
            .replace(/[\r\n]/gu, " ")
          return { type: "image", attrs: { src, alt } }
        }),
      )

      if (editor.isDestroyed || !editor.isEditable) return
      if (!editor.chain().focus().insertContent(images).run()) {
        setError(L("图片插入失败", "Failed to insert image"))
        return
      }
      onInserted?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : L("图片上传失败", "Image upload failed"))
    } finally {
      setIsUploading(false)
    }
  }

  useHotkeys(
    IMAGE_UPLOAD_SHORTCUT_KEY,
    (event) => {
      event.preventDefault()
      openFilePicker()
    },
    {
      enabled: isVisible && canInsert && !isUploading,
      enableOnContentEditable: !isMobile,
      enableOnFormTags: true,
    },
  )

  return {
    isVisible,
    disabled: !canInsert || isUploading,
    isUploading,
    inputRef,
    openFilePicker,
    insertFiles,
    error,
    shortcutKeys: IMAGE_UPLOAD_SHORTCUT_KEY,
    Icon: ImagePlusIcon,
  }
}
