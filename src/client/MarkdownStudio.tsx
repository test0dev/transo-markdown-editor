import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ExportFormat, MarkdownFileEntry } from '../shared/protocol.ts'
import {
  buildAssetImageUrl,
  deleteWorkspaceMarkdownFile,
  exportMarkdownDownload,
  exportMarkdownToWorkspace,
  listWorkspaceMarkdownFiles,
  readWorkspaceMarkdownFile,
  renameWorkspaceMarkdownFile,
  resolveWorkspaceAssetPath,
  uploadWorkspaceImage,
  writeWorkspaceMarkdownFile,
} from './api.ts'
import { TiptapMarkdownEditor } from './editor/TiptapMarkdownEditor.tsx'
import { parseSessionFileAddress } from './file-address.ts'
import { L } from './i18n.ts'
import {
  buildSelectionQuoteDraft,
  insertSelectionQuoteIntoChat,
  type SessionInputActionsLike,
} from './quote.ts'
import { desktopUpdates, watchWorkspace } from './workspace-watch.ts'
import { readUpdateDraft, storeUpdateDraft } from './update-draft.ts'
import css from './studio.module.css'

export interface SidebarTabInfoLike {
  readonly tab: {
    readonly visible?: boolean
    readonly contentId?: string
    readonly navigation?: { readonly address?: string }
  }
}

export interface MarkdownStudioProps {
  readonly sessionId: string
  /** Provided automatically by DSH uiSession for every session-scoped slot. */
  readonly inputActions?: SessionInputActionsLike
  /** Provided automatically by DSH sidebar.right.pane.tab slot. */
  readonly useTabInfo?: () => SidebarTabInfoLike
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'synced' | 'error'
type ViewMode = 'rich' | 'raw'
type ExportDeliveryMode = 'download' | 'save'

interface ExportMenuOption {
  readonly format: ExportFormat
  readonly badge: string
  readonly badgeClass: string
  readonly labelZh: string
  readonly labelEn: string
  readonly ext: string
  readonly descZh: string
  readonly descEn: string
}

const EXPORT_OPTIONS: readonly ExportMenuOption[] = [
  {
    format: 'md',
    badge: 'MD',
    badgeClass: 'badgeMd',
    labelZh: 'Markdown',
    labelEn: 'Markdown',
    ext: '.md',
    descZh: '原始文档',
    descEn: 'Raw Markdown source',
  },
  {
    format: 'docx',
    badge: 'DOC',
    badgeClass: 'badgeDocx',
    labelZh: 'Microsoft Word',
    labelEn: 'Microsoft Word',
    ext: '.docx',
    descZh: '富文本文档',
    descEn: 'Rich Word document',
  },
  {
    format: 'xlsx',
    badge: 'XLS',
    badgeClass: 'badgeXlsx',
    labelZh: 'Microsoft Excel',
    labelEn: 'Microsoft Excel',
    ext: '.xlsx',
    descZh: '表格、结构化数据',
    descEn: 'Tables & structured workbook',
  },
  {
    format: 'pptx',
    badge: 'PPT',
    badgeClass: 'badgePptx',
    labelZh: 'Microsoft PowerPoint',
    labelEn: 'Microsoft PowerPoint',
    ext: '.pptx',
    descZh: '演示文稿',
    descEn: 'Slide presentation',
  },
  {
    format: 'pdf',
    badge: 'PDF',
    badgeClass: 'badgePdf',
    labelZh: 'PDF',
    labelEn: 'PDF',
    ext: '.pdf',
    descZh: '阅读、打印、归档',
    descEn: 'Reading, print & archive',
  },
  {
    format: 'html',
    badge: 'HTML',
    badgeClass: 'badgeHtml',
    labelZh: 'HTML',
    labelEn: 'HTML',
    ext: '.html',
    descZh: '网页、富文本',
    descEn: 'Standalone web page',
  },
]

const AUTO_SAVE_DELAY_MS = 500

function RichViewIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h5" />
    </svg>
  )
}

function RawViewIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  )
}

function ExportIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  )
}

function RenameIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function MarkdownStudio({ sessionId, inputActions, useTabInfo }: MarkdownStudioProps) {
  const tabInfo = useTabInfo?.()
  const visible = tabInfo?.tab.visible ?? true
  const tabAddress = tabInfo?.tab.navigation?.address ?? tabInfo?.tab.contentId
  const addressedFile = useMemo(() => parseSessionFileAddress(tabAddress), [tabAddress])
  const effectiveSessionId = addressedFile?.sessionId ?? sessionId
  const addressedPath = addressedFile?.path ?? null

  const [files, setFiles] = useState<readonly MarkdownFileEntry[]>([])
  const [filesLoading, setFilesLoading] = useState(true)
  const [filesError, setFilesError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(() => addressedPath === null)
  const [viewMode, setViewMode] = useState<ViewMode>('rich')

  const [creatingFile, setCreatingFile] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const [renamingPath, setRenamingPath] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [deletingPath, setDeletingPath] = useState<string | null>(null)
  const [fileActionBusy, setFileActionBusy] = useState(false)

  const [activePath, setActivePath] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [externalRevision, setExternalRevision] = useState(0)
  const [assetRevisions, setAssetRevisions] = useState<Readonly<Record<string, string>>>({})
  const [assetEpoch, setAssetEpoch] = useState(0)
  const [diskVersion, setDiskVersion] = useState<string | undefined>(undefined)
  const [fileLoading, setFileLoading] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [externalConflict, setExternalConflict] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const [exportDelivery, setExportDelivery] = useState<ExportDeliveryMode>('download')
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null)

  const activePathRef = useRef<string | null>(null)
  const contentRef = useRef('')
  const diskVersionRef = useRef<string | undefined>(undefined)
  const dirtyRef = useRef(false)
  const checkpointRef = useRef(false)
  const readId = useRef(0)
  const openingFile = useRef(false)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savingRef = useRef(false)
  const pendingFlushRef = useRef(false)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rawGutterRef = useRef<HTMLDivElement | null>(null)
  const exportMenuRef = useRef<HTMLDivElement | null>(null)

  activePathRef.current = activePath
  contentRef.current = content
  diskVersionRef.current = diskVersion

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null
      setToast(null)
    }, 2600)
  }, [])

  useEffect(() => () => {
    if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current)
  }, [])

  const checkpoint = useCallback(() => {
    const path = activePathRef.current
    const version = diskVersionRef.current
    if (path === null || version === undefined || !dirtyRef.current) return
    checkpointRef.current = true
    if (!storeUpdateDraft(effectiveSessionId, path, { version, content: contentRef.current })) {
      showToast(L('无法暂存草稿，请在重启前确认已保存。', 'Cannot keep a draft. Check that the file is saved before restarting.'))
    }
  }, [effectiveSessionId, showToast])

  const saveNow = useCallback(
    async (options: { force?: boolean } = {}): Promise<boolean> => {
      const targetPath = activePathRef.current
      if (targetPath === null) return true
      if (saveTimerRef.current !== null) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      if (!dirtyRef.current && options.force !== true) return true
      if (savingRef.current) {
        pendingFlushRef.current = true
        return false
      }

      const snapshotContent = contentRef.current
      const expectedVersion = options.force === true ? undefined : diskVersionRef.current
      savingRef.current = true
      setSaveState('saving')
      setErrorMessage(null)

      const res = await writeWorkspaceMarkdownFile(effectiveSessionId, targetPath, snapshotContent, {
        expectedVersion,
      })

      savingRef.current = false
      if (activePathRef.current !== targetPath) {
        return res.ok
      }

      if (res.ok) {
        diskVersionRef.current = res.data.version
        setDiskVersion(res.data.version)
        setExternalConflict(false)
        if (contentRef.current === snapshotContent) {
          dirtyRef.current = false
          if (checkpointRef.current) {
            storeUpdateDraft(effectiveSessionId, targetPath, undefined)
            checkpointRef.current = false
          }
          setSaveState('saved')
        } else {
          // User kept typing while save was in flight; schedule one more flush.
          if (checkpointRef.current) checkpoint()
          dirtyRef.current = true
          setSaveState('dirty')
          pendingFlushRef.current = true
        }
      } else if (res.error.code === 'conflict') {
        setExternalConflict(true)
        setSaveState('error')
        setErrorMessage(L('文件已在外部被修改，请选择加载最新或强制覆盖。', 'File changed on disk. Reload or overwrite.'))
      } else if (res.error.code !== 'aborted') {
        setSaveState('error')
        setErrorMessage(res.error.message)
      }

      if (pendingFlushRef.current && dirtyRef.current && activePathRef.current === targetPath) {
        pendingFlushRef.current = false
        void saveNow()
      }
      return res.ok
    },
    [effectiveSessionId, checkpoint],
  )

  const openFile = useCallback(
    async (targetPath: string, options: { signal?: AbortSignal; discardDraft?: boolean } = {}) => {
      const silent = options.signal !== undefined
      if (silent && openingFile.current) return
      if (!silent && dirtyRef.current && !options.discardDraft) {
        if (activePathRef.current === targetPath || !await saveNow() || dirtyRef.current) return
      }
      const beforeRead = contentRef.current
      const id = ++readId.current
      const version = diskVersionRef.current
      if (!silent) {
        openingFile.current = true
        setFileLoading(true)
        setErrorMessage(null)
      }
      const res = await readWorkspaceMarkdownFile(effectiveSessionId, targetPath, options.signal)
      if (options.signal?.aborted || id !== readId.current) return
      if (!silent) {
        openingFile.current = false
        setFileLoading(false)
        if (dirtyRef.current && contentRef.current !== beforeRead) return
      }
      if (!res.ok) {
        if (res.error.code !== 'aborted') setErrorMessage(res.error.message)
        return
      }
      if (silent) {
        // Recheck after the read: typing, a completed save or a tab switch can race it.
        if (activePathRef.current !== targetPath || diskVersionRef.current !== version || res.data.version === version) return
        if (dirtyRef.current || savingRef.current) {
          if (res.data.content !== contentRef.current) setExternalConflict(true)
          return
        }
      }
      const draft = silent ? undefined : readUpdateDraft(effectiveSessionId, res.data.path)
      const restore = draft && !options.discardDraft && draft.content !== res.data.content
      if (draft && !restore) storeUpdateDraft(effectiveSessionId, res.data.path, undefined)
      const nextContent = restore ? draft.content : res.data.content
      const nextVersion = restore ? draft.version : res.data.version
      activePathRef.current = res.data.path
      contentRef.current = nextContent
      diskVersionRef.current = nextVersion
      dirtyRef.current = Boolean(restore)
      checkpointRef.current = Boolean(restore)
      setActivePath(res.data.path)
      setContent(nextContent)
      setDiskVersion(nextVersion)
      setExternalRevision(rev => rev + 1)
      if (!silent) setAssetEpoch(epoch => epoch + 1)
      setExternalConflict(nextVersion !== res.data.version)
      setSaveState(restore ? 'dirty' : silent ? 'synced' : 'saved')
      if (restore) showToast(L('已恢复重启前未保存的草稿。', 'Restored an unsaved draft from before restart.'))
    },
    [effectiveSessionId, saveNow, showToast],
  )

  const refreshFiles = useCallback(
    async (autoSelectFirst = false) => {
      setFilesLoading(true)
      setFilesError(null)
      const res = await listWorkspaceMarkdownFiles(effectiveSessionId)
      setFilesLoading(false)
      if (!res.ok) {
        if (res.error.code !== 'aborted') {
          setFilesError(res.error.message)
        }
        return
      }
      setFiles(res.data.files)
      if (autoSelectFirst && activePathRef.current === null && res.data.files.length > 0) {
        await openFile(res.data.files[0]!.path)
      }
    },
    [effectiveSessionId, openFile],
  )

  // Initial load on session mount / session switch / direct `.md` resource tab open.
  useEffect(() => {
    readId.current++
    openingFile.current = false
    setFileLoading(false)
    checkpointRef.current = false
    activePathRef.current = null
    setActivePath(null)
    setContent('')
    setDiskVersion(undefined)
    setAssetRevisions({})
    setAssetEpoch(epoch => epoch + 1)
    dirtyRef.current = false
    setExternalConflict(false)
    setErrorMessage(null)
    if (addressedPath !== null) {
      void openFile(addressedPath)
      void refreshFiles(false)
    } else {
      void refreshFiles(true)
    }
  }, [effectiveSessionId, addressedPath, openFile, refreshFiles])

  useEffect(() => watchWorkspace(
    effectiveSessionId,
    visible,
    desktopUpdates(),
    installing => {
      if (installing) checkpoint()
      if (dirtyRef.current) void saveNow()
    },
    (event, signal) => {
      if (event.type === 'hello') {
        // A hidden tab can miss file, directory and embedded chart changes.
        const path = activePathRef.current
        if (path !== null) {
          setAssetRevisions({})
          setAssetEpoch(epoch => epoch + 1)
          void openFile(path, { signal })
        }
        void refreshFiles(false)
      } else if (event.type === 'tree-changed') {
        void refreshFiles(false)
      } else if (event.type === 'asset-changed') {
        setAssetRevisions(prev =>
          prev[event.path] === event.version ? prev : { ...prev, [event.path]: event.version },
        )
      } else if (event.type === 'file-changed' && activePathRef.current === event.path
          && diskVersionRef.current !== event.version) {
        void openFile(event.path, { signal })
      }
    },
  ), [effectiveSessionId, visible, openFile, refreshFiles, checkpoint, saveNow])

  // Close export dropdown on outside click or Escape key.
  useEffect(() => {
    if (!exportMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (exportMenuRef.current !== null && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [exportMenuOpen])

  // Keyboard shortcut: Cmd/Ctrl + S flushes save immediately.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        if (activePathRef.current === null) return
        event.preventDefault()
        void saveNow()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [saveNow])

  const handleEditorChange = useCallback(
    (nextMarkdown: string) => {
      contentRef.current = nextMarkdown
      setContent(nextMarkdown)
      dirtyRef.current = true
      if (checkpointRef.current) checkpoint()
      setSaveState('dirty')
      if (saveTimerRef.current !== null) clearTimeout(saveTimerRef.current)
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null
        void saveNow()
      }, AUTO_SAVE_DELAY_MS)
    },
    [saveNow, checkpoint],
  )

  const handleCreateFile = useCallback(async () => {
    const raw = newFileName.trim()
    if (raw === '') return
    const normalized = /\.m(?:d|arkdown)$/iu.test(raw) ? raw : `${raw}.md`
    const title = normalized.split('/').at(-1)?.replace(/\.m(?:d|arkdown)$/iu, '') ?? 'Untitled'
    const res = await writeWorkspaceMarkdownFile(effectiveSessionId, normalized, `# ${title}\n\n`, { create: true })
    if (!res.ok) {
      setErrorMessage(res.error.message)
      return
    }
    setCreatingFile(false)
    setNewFileName('')
    await refreshFiles(false)
    await openFile(res.data.path)
  }, [effectiveSessionId, newFileName, refreshFiles, openFile])

  const startRenameFile = useCallback((file: MarkdownFileEntry) => {
    setDeletingPath(null)
    setRenamingPath(file.path)
    setRenameDraft(file.name)
  }, [])

  const handleRenameSubmit = useCallback(
    async (file: MarkdownFileEntry) => {
      const trimmed = renameDraft.trim()
      if (trimmed === '' || fileActionBusy) return
      const normalized = /\.m(?:d|arkdown)$/iu.test(trimmed) ? trimmed : `${trimmed}.md`
      const toPath = normalized.includes('/')
        ? normalized
        : file.directory !== ''
          ? `${file.directory}/${normalized}`
          : normalized

      if (toPath === file.path) {
        setRenamingPath(null)
        return
      }

      setFileActionBusy(true)
      setErrorMessage(null)
      try {
        if (activePathRef.current === file.path && dirtyRef.current) {
          if (!await saveNow() || dirtyRef.current) return
        }
        const res = await renameWorkspaceMarkdownFile(effectiveSessionId, file.path, toPath)
        if (!res.ok) {
          setErrorMessage(res.error.message)
          showToast(res.error.message)
          return
        }
        setRenamingPath(null)
        setRenameDraft('')
        if (activePathRef.current === file.path) {
          activePathRef.current = res.data.path
          setActivePath(res.data.path)
        }
        await refreshFiles(false)
        showToast(L(`已重命名为 ${res.data.name}`, `Renamed to ${res.data.name}`))
      } finally {
        setFileActionBusy(false)
      }
    },
    [effectiveSessionId, fileActionBusy, refreshFiles, renameDraft, saveNow, showToast],
  )

  const handleDeleteConfirm = useCallback(
    async (file: MarkdownFileEntry) => {
      if (fileActionBusy) return
      setFileActionBusy(true)
      setErrorMessage(null)
      try {
        const res = await deleteWorkspaceMarkdownFile(effectiveSessionId, file.path)
        if (!res.ok) {
          setErrorMessage(res.error.message)
          showToast(res.error.message)
          return
        }
        setDeletingPath(null)
        const wasActive = activePathRef.current === file.path
        const remaining = files.filter(f => f.path !== file.path)
        if (wasActive) {
          if (saveTimerRef.current !== null) {
            clearTimeout(saveTimerRef.current)
            saveTimerRef.current = null
          }
          if (checkpointRef.current) storeUpdateDraft(effectiveSessionId, file.path, undefined)
          checkpointRef.current = false
          dirtyRef.current = false
          activePathRef.current = null
          setActivePath(null)
          setContent('')
          setDiskVersion(undefined)
          setExternalConflict(false)
          if (remaining.length > 0) {
            await openFile(remaining[0]!.path)
          }
        }
        await refreshFiles(false)
        showToast(L(`已删除 ${file.name}`, `Deleted ${file.name}`))
      } finally {
        setFileActionBusy(false)
      }
    },
    [effectiveSessionId, fileActionBusy, files, openFile, refreshFiles, showToast],
  )

  const handleQuoteToChat = useCallback(
    (selectedText: string, instruction: string): boolean => {
      const targetPath = activePathRef.current
      if (targetPath === null) return false
      const draft = buildSelectionQuoteDraft({
        filePath: targetPath,
        markdownSource: contentRef.current,
        selectedText,
        instruction,
      })
      const inserted = insertSelectionQuoteIntoChat(inputActions, draft)
      if (inserted) {
        showToast(L('已引用到左侧对话输入框，确认后即可发送', 'Quoted into the main chat composer'))
      } else {
        showToast(L('无法插入引用，请检查左侧输入框状态', 'Could not insert quote into composer'))
      }
      return inserted
    },
    [inputActions, showToast],
  )

  const resolveImage = useCallback(
    (source: string) => {
      const current = activePathRef.current
      if (current === null) return source
      const assetRelPath = resolveWorkspaceAssetPath(current, source)
      const version = assetRelPath !== undefined
        ? (assetRevisions[assetRelPath] ?? String(assetEpoch))
        : String(assetEpoch)
      return buildAssetImageUrl(effectiveSessionId, current, source, version)
    },
    [effectiveSessionId, activePath, assetRevisions, assetEpoch],
  )

  const handleUploadImage = useCallback(
    async (file: File): Promise<string> => {
      const current = activePathRef.current
      if (current === null) {
        throw new Error(L('请先打开一个 Markdown 文档', 'Open a Markdown file first'))
      }
      const res = await uploadWorkspaceImage(effectiveSessionId, current, file)
      if (!res.ok) {
        showToast(res.error.message)
        throw new Error(res.error.message)
      }
      showToast(L(`图片已保存到 ${res.data.relativeSrc}`, `Image saved to ${res.data.relativeSrc}`))
      return res.data.relativeSrc
    },
    [effectiveSessionId, showToast],
  )

  const handleExport = useCallback(
    async (format: ExportFormat, mode: ExportDeliveryMode) => {
      const current = activePathRef.current
      if (current === null || exportingFormat !== null) return
      setExportMenuOpen(false)
      setExportingFormat(format)
      setErrorMessage(null)
      try {
        if (mode === 'download') {
          const res = await exportMarkdownDownload(effectiveSessionId, current, contentRef.current, format)
          if (!res.ok) {
            setErrorMessage(res.error.message)
            showToast(res.error.message)
            return
          }
          showToast(L(`已导出并下载 ${res.data.fileName}`, `Downloaded ${res.data.fileName}`))
        } else {
          const res = await exportMarkdownToWorkspace(effectiveSessionId, current, contentRef.current, format)
          if (!res.ok) {
            setErrorMessage(res.error.message)
            showToast(res.error.message)
            return
          }
          showToast(L(`已保存到工作区 ${res.data.path}`, `Saved to workspace: ${res.data.path}`))
        }
      } finally {
        setExportingFormat(null)
      }
    },
    [effectiveSessionId, exportingFormat, showToast],
  )

  const rawLineCount = useMemo(() => {
    if (content === '') return 1
    let count = 1
    for (let i = 0; i < content.length; i += 1) {
      if (content.charCodeAt(i) === 10) count += 1
    }
    return count
  }, [content])

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (q === '') return files
    return files.filter(file => file.path.toLowerCase().includes(q) || file.name.toLowerCase().includes(q))
  }, [files, searchQuery])

  const statusLabel = useMemo(() => {
    switch (saveState) {
      case 'saving': return L('保存中…', 'Saving…')
      case 'dirty': return L('待保存', 'Unsaved')
      case 'synced': return L('已同步最新', 'Synced')
      case 'error': return L('保存异常', 'Error')
      default: return L('已保存', 'Saved')
    }
  }, [saveState])

  const dotClass =
    saveState === 'dirty'
      ? css.statusDotDirty
      : saveState === 'saving'
        ? css.statusDotSaving
        : saveState === 'error'
          ? css.statusDotError
          : ''

  return (
    <div className={css.studio}>
      <div className={css.topbar}>
        <div className={css.topbarLeft}>
          <button
            type="button"
            className={`${css.iconBtn} ${drawerOpen ? css.iconBtnActive : ''}`}
            onClick={() => { setDrawerOpen(v => !v) }}
            title={L('切换文档列表', 'Toggle file list')}
          >
            ☰ {L('文档', 'Files')}
          </button>

          {activePath !== null && (
            <button
              type="button"
              className={css.filePathPill}
              onClick={() => { setDrawerOpen(v => !v) }}
              title={activePath}
            >
              <span>{activePath}</span>
            </button>
          )}
        </div>

        <div className={css.topbarRight}>
          {activePath !== null && (
            <span className={css.statusBadge}>
              <span className={`${css.statusDot} ${dotClass}`} />
              {statusLabel}
            </span>
          )}

          {activePath !== null && (
            <button
              type="button"
              className={css.iconBtn}
              disabled={saveState === 'saving'}
              onClick={() => { void saveNow() }}
              title={L('立即保存 (⌘S)', 'Save now (⌘S)')}
            >
              {L('保存', 'Save')}
            </button>
          )}

          {activePath !== null && (
            <div className={css.exportMenuWrap} ref={exportMenuRef}>
              <button
                type="button"
                className={`${css.iconBtn} ${exportMenuOpen ? css.iconBtnActive : ''}`}
                disabled={exportingFormat !== null}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                onClick={() => { setExportMenuOpen(v => !v) }}
                title={L('导出文档 (Markdown / Word / Excel / PPT / PDF / HTML)', 'Export document (MD / DOCX / XLSX / PPTX / PDF / HTML)')}
              >
                <ExportIcon />
                <span>
                  {exportingFormat !== null
                    ? L(`导出 .${exportingFormat}…`, `Exporting .${exportingFormat}…`)
                    : L('导出', 'Export')}
                </span>
              </button>
              {exportMenuOpen && (
                <div className={css.exportMenu} role="menu" aria-label={L('导出选项', 'Export options')}>
                  <div className={css.exportModeSwitch} role="group" aria-label={L('导出方式', 'Export destination')}>
                    <button
                      type="button"
                      className={`${css.exportModeBtn} ${exportDelivery === 'download' ? css.exportModeBtnActive : ''}`}
                      aria-pressed={exportDelivery === 'download'}
                      onClick={() => { setExportDelivery('download') }}
                    >
                      {L('下载到本地', 'Download')}
                    </button>
                    <button
                      type="button"
                      className={`${css.exportModeBtn} ${exportDelivery === 'save' ? css.exportModeBtnActive : ''}`}
                      aria-pressed={exportDelivery === 'save'}
                      onClick={() => { setExportDelivery('save') }}
                    >
                      {L('保存到工作区', 'Save to Workspace')}
                    </button>
                  </div>
                  <div className={css.exportMenuList}>
                    {EXPORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.format}
                        type="button"
                        role="menuitem"
                        data-export-format={opt.format}
                        className={css.exportMenuItem}
                        onClick={() => { void handleExport(opt.format, exportDelivery) }}
                      >
                        <span className={`${css.exportBadge} ${css[opt.badgeClass] ?? ''}`}>{opt.badge}</span>
                        <span className={css.exportItemBody}>
                          <span className={css.exportItemRow}>
                            <span className={css.exportItemTitle}>{L(opt.labelZh, opt.labelEn)}</span>
                            <span className={css.exportItemExt}>{opt.ext}</span>
                          </span>
                          <span className={css.exportItemDesc}>{L(opt.descZh, opt.descEn)}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {activePath !== null && (
            <div className={css.modeTabs} role="tablist" aria-label={L('切换视图', 'Switch view')}>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'rich'}
                className={`${css.modeTab} ${viewMode === 'rich' ? css.modeTabActive : ''}`}
                onClick={() => {
                  if (viewMode !== 'rich') {
                    setExternalRevision(rev => rev + 1)
                    setAssetEpoch(epoch => epoch + 1)
                    setViewMode('rich')
                  }
                }}
                title={L('富文本 Markdown', 'Rich Markdown')}
                aria-label={L('富文本 Markdown', 'Rich Markdown')}
              >
                <RichViewIcon />
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'raw'}
                className={`${css.modeTab} ${viewMode === 'raw' ? css.modeTabActive : ''}`}
                onClick={() => { setViewMode('raw') }}
                title={L('Raw 源码', 'Raw Markdown')}
                aria-label={L('Raw 源码', 'Raw Markdown')}
              >
                <RawViewIcon />
              </button>
            </div>
          )}
        </div>
      </div>

      {externalConflict && activePath !== null && (
        <div className={css.banner}>
          <span>{L('磁盘上的该文档已被外部（如左侧助手）修改。', 'This document was updated externally on disk.')}</span>
          <div className={css.bannerActions}>
            <button
              type="button"
              className={css.primaryBtn}
              onClick={() => { void openFile(activePath, { discardDraft: true }) }}
            >
              {L('加载最新版本', 'Load Latest')}
            </button>
            <button
              type="button"
              className={css.iconBtn}
              onClick={() => { void saveNow({ force: true }) }}
            >
              {L('保留当前并覆盖', 'Overwrite Disk')}
            </button>
          </div>
        </div>
      )}

      {errorMessage !== null && !externalConflict && (
        <div className={`${css.banner} ${css.bannerError}`}>
          <span>{errorMessage}</span>
          <button type="button" className={css.iconBtn} onClick={() => { setErrorMessage(null) }}>
            {L('关闭', 'Dismiss')}
          </button>
        </div>
      )}

      <div className={css.body}>
        {drawerOpen && (
          <aside className={css.drawer} aria-label={L('工作区 Markdown 文档', 'Workspace Markdown files')}>
            <div className={css.drawerHeader}>
              <input
                type="text"
                className={css.searchInput}
                value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value) }}
                placeholder={L('筛选 .md 文件…', 'Filter .md files…')}
              />
              <button
                type="button"
                className={css.iconBtn}
                onClick={() => { setCreatingFile(v => !v) }}
                title={L('新建 Markdown 文件', 'New Markdown file')}
              >
                +
              </button>
              <button
                type="button"
                className={css.iconBtn}
                onClick={() => { void refreshFiles(false) }}
                title={L('刷新列表', 'Refresh list')}
              >
                ↻
              </button>
            </div>

            {creatingFile && (
              <div className={css.newFileForm}>
                <input
                  type="text"
                  className={css.searchInput}
                  value={newFileName}
                  autoFocus
                  placeholder={L('如 notes.md', 'e.g. notes.md')}
                  onChange={e => { setNewFileName(e.target.value) }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void handleCreateFile()
                    } else if (e.key === 'Escape') {
                      setCreatingFile(false)
                    }
                  }}
                />
                <button type="button" className={css.primaryBtn} onClick={() => { void handleCreateFile() }}>
                  {L('创建', 'Add')}
                </button>
              </div>
            )}

            <div className={css.fileList}>
              {filesLoading && files.length === 0 && (
                <div className={css.fileMeta} style={{ padding: '12px 8px' }}>
                  {L('正在扫描工作区文档…', 'Scanning workspace…')}
                </div>
              )}
              {filesError !== null && (
                <div className={css.fileMeta} style={{ padding: '12px 8px', color: '#ef4444' }}>
                  {filesError}
                </div>
              )}
              {!filesLoading && filesError === null && filteredFiles.length === 0 && (
                <div className={css.fileMeta} style={{ padding: '12px 8px' }}>
                  {L('未找到 Markdown 文档', 'No Markdown files found')}
                </div>
              )}
              {filteredFiles.map((file) => {
                const isActive = file.path === activePath
                const isRenaming = renamingPath === file.path
                const isDeleting = deletingPath === file.path

                if (isRenaming) {
                  return (
                    <div key={file.path} className={css.fileEditBox}>
                      <input
                        type="text"
                        className={css.searchInput}
                        aria-label={L('重命名文件', 'Rename file')}
                        value={renameDraft}
                        autoFocus
                        onFocus={e => {
                          const dot = e.currentTarget.value.lastIndexOf('.')
                          e.currentTarget.setSelectionRange(0, dot > 0 ? dot : e.currentTarget.value.length)
                        }}
                        onChange={e => { setRenameDraft(e.target.value) }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleRenameSubmit(file)
                          } else if (e.key === 'Escape') {
                            setRenamingPath(null)
                          }
                        }}
                      />
                      <div className={css.fileEditActions}>
                        <button
                          type="button"
                          className={css.miniBtn}
                          disabled={fileActionBusy}
                          onClick={() => { setRenamingPath(null) }}
                        >
                          {L('取消', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          className={`${css.miniBtn} ${css.miniBtnPrimary}`}
                          disabled={fileActionBusy || renameDraft.trim() === ''}
                          onClick={() => { void handleRenameSubmit(file) }}
                        >
                          {L('确定', 'Save')}
                        </button>
                      </div>
                    </div>
                  )
                }

                if (isDeleting) {
                  return (
                    <div key={file.path} className={css.fileEditBox} role="alertdialog" aria-label={L('确认删除文件', 'Confirm file deletion')}>
                      <div className={css.fileDeletePrompt}>
                        {L(`确认删除「${file.name}」？此操作无法撤销。`, `Delete "${file.name}"? This cannot be undone.`)}
                      </div>
                      <div className={css.fileEditActions}>
                        <button
                          type="button"
                          className={css.miniBtn}
                          disabled={fileActionBusy}
                          onClick={() => { setDeletingPath(null) }}
                        >
                          {L('取消', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          className={`${css.miniBtn} ${css.miniBtnDanger}`}
                          disabled={fileActionBusy}
                          onClick={() => { void handleDeleteConfirm(file) }}
                        >
                          {L('确认删除', 'Delete')}
                        </button>
                      </div>
                    </div>
                  )
                }

                return (
                  <div
                    key={file.path}
                    className={`${css.fileRow} ${isActive ? css.fileRowActive : ''}`}
                  >
                    <button
                      type="button"
                      className={`${css.fileItem} ${isActive ? css.fileItemActive : ''}`}
                      onClick={() => { void openFile(file.path) }}
                      title={file.path}
                    >
                      <span className={css.fileName}>{file.name}</span>
                      <span className={css.fileMeta}>
                        {file.directory !== '' ? `${file.directory} · ` : ''}
                        {formatBytes(file.bytes)}
                      </span>
                    </button>
                    <div className={css.fileRowActions}>
                      <button
                        type="button"
                        className={css.fileActionBtn}
                        onClick={() => { startRenameFile(file) }}
                        title={L('重命名', 'Rename')}
                        aria-label={L(`重命名 ${file.name}`, `Rename ${file.name}`)}
                      >
                        <RenameIcon />
                      </button>
                      <button
                        type="button"
                        className={`${css.fileActionBtn} ${css.fileActionDanger}`}
                        onClick={() => {
                          setRenamingPath(null)
                          setDeletingPath(file.path)
                        }}
                        title={L('删除', 'Delete')}
                        aria-label={L(`删除 ${file.name}`, `Delete ${file.name}`)}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </aside>
        )}

        {activePath === null ? (
          <div className={css.emptyState}>
            <div className={css.emptyTitle}>
              {L('Markdown 专属编辑区', 'Markdown Editor Studio')}
            </div>
            <div className={css.emptyDesc}>
              {L(
                '从左侧列表选择任意 .md 文档开始编辑，或新建一篇文档。选中编辑器中的任意文本即可弹出悬浮框，以原生引用方式代入主会话输入框让助手协同修改。',
                'Pick a Markdown file from the list or create a new one. Select any text to quote it with edit notes into the main conversation composer.',
              )}
            </div>
            <button
              type="button"
              className={css.primaryBtn}
              onClick={() => {
                setDrawerOpen(true)
                setCreatingFile(true)
              }}
            >
              {L('新建 Markdown 文档', 'New Markdown Document')}
            </button>
          </div>
        ) : fileLoading ? (
          <div className={css.emptyState}>
            <div className={css.emptyDesc}>{L('正在加载文档…', 'Loading document…')}</div>
          </div>
        ) : viewMode === 'raw' ? (
          <div className={css.rawColumn}>
            <div ref={rawGutterRef} className={css.rawGutter} aria-hidden="true">
              {Array.from({ length: rawLineCount }, (_, idx) => (
                <div key={idx} className={css.rawLineNumber}>
                  {idx + 1}
                </div>
              ))}
            </div>
            <textarea
              className={css.rawEditor}
              aria-label={L('Raw Markdown 源码编辑', 'Raw Markdown source editor')}
              spellCheck={false}
              wrap="off"
              value={content}
              onScroll={(e) => {
                if (rawGutterRef.current !== null) {
                  rawGutterRef.current.scrollTop = e.currentTarget.scrollTop
                }
              }}
              onChange={(e) => { handleEditorChange(e.target.value) }}
              placeholder={L('在此编写原始 Markdown 源码…', 'Write raw Markdown source…')}
            />
          </div>
        ) : (
          <TiptapMarkdownEditor
            key={`${effectiveSessionId}:${activePath}`}
            filePath={activePath}
            content={content}
            externalRevision={externalRevision}
            showToolbar
            canQuote={inputActions !== undefined}
            resolveImage={resolveImage}
            onUploadImage={handleUploadImage}
            onChange={handleEditorChange}
            onQuoteToChat={handleQuoteToChat}
          />
        )}
      </div>

      {toast !== null && <div className={css.toast} role="status">{toast}</div>}
    </div>
  )
}
