import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { common, createLowlight } from 'lowlight'
import { ROUTES } from '../../shared/protocol.ts'
import { L } from '../i18n.ts'

const lowlight = createLowlight(common)

const LANGUAGE_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['', 'Plain Text'],
  ['mermaid', 'Mermaid'],
  ['typescript', 'TypeScript'],
  ['javascript', 'JavaScript'],
  ['python', 'Python'],
  ['bash', 'Bash / Shell'],
  ['json', 'JSON'],
  ['sql', 'SQL'],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['yaml', 'YAML'],
  ['markdown', 'Markdown'],
  ['rust', 'Rust'],
  ['go', 'Go'],
  ['java', 'Java'],
  ['cpp', 'C++'],
  ['c', 'C'],
  ['xml', 'XML'],
  ['diff', 'Diff'],
]

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined') return false
  const root = document.documentElement
  const body = document.body
  return (
    root.classList.contains('dark')
    || root.hasAttribute('data-ds-dark-theme')
    || root.getAttribute('data-theme') === 'dark'
    || body.classList.contains('dark')
    || body.hasAttribute('data-ds-dark-theme')
    || body.getAttribute('data-theme') === 'dark'
    || document.querySelector('[data-theme="dark"], [data-ds-dark-theme]') !== null
  )
}

interface MermaidApi {
  initialize(config: Record<string, unknown>): void
  render(id: string, text: string): Promise<{ svg: string }>
}

let mermaidModulePromise: Promise<MermaidApi> | null = null
let mermaidRenderQueue: Promise<void> = Promise.resolve()
let lastMermaidTheme: 'dark' | 'default' | null = null

async function loadMermaid(): Promise<MermaidApi> {
  const existing = (globalThis as unknown as { mermaid?: MermaidApi }).mermaid
  if (existing !== undefined) return existing
  if (mermaidModulePromise === null) {
    mermaidModulePromise = new Promise<MermaidApi>((resolvePromise, rejectPromise) => {
      if (typeof document === 'undefined') {
        rejectPromise(new Error('Mermaid requires a browser environment'))
        return
      }
      const script = document.createElement('script')
      script.src = ROUTES.mermaidVendor
      script.async = true
      script.addEventListener('load', () => {
        const loaded = (globalThis as unknown as { mermaid?: MermaidApi }).mermaid
        if (loaded === undefined) {
          mermaidModulePromise = null
          rejectPromise(new Error('Mermaid failed to initialize'))
          return
        }
        resolvePromise(loaded)
      })
      script.addEventListener('error', () => {
        mermaidModulePromise = null
        rejectPromise(new Error('Failed to load Mermaid renderer'))
      })
      document.head.appendChild(script)
    })
  }
  return await mermaidModulePromise
}

async function renderMermaidSvg(id: string, source: string, isDark: boolean): Promise<string> {
  const theme: 'dark' | 'default' = isDark ? 'dark' : 'default'
  let resultSvg = ''
  let renderError: unknown = null

  const job = mermaidRenderQueue.then(async () => {
    try {
      const mermaid = await loadMermaid()
      if (lastMermaidTheme !== theme) {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme,
          fontFamily: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", sans-serif',
        })
        lastMermaidTheme = theme
      }
      const rendered = await mermaid.render(id, source)
      resultSvg = rendered.svg
    } catch (err) {
      renderError = err
    }
  })

  mermaidRenderQueue = job.catch(() => undefined)
  await job
  if (renderError !== null) throw renderError
  return resultSvg
}

function CopyIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function CodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const rawLang = typeof node.attrs.language === 'string' ? node.attrs.language.trim() : ''
  const normalizedLang = rawLang.toLowerCase()
  const isMermaid = normalizedLang === 'mermaid'
  const codeText = node.textContent

  const reactId = useId().replace(/[^a-zA-Z0-9]/gu, '')
  const renderCounterRef = useRef(0)

  const [copied, setCopied] = useState(false)
  const [mermaidMode, setMermaidMode] = useState<'preview' | 'source'>(() =>
    codeText.trim() === '' ? 'source' : 'preview',
  )
  const [mermaidSvg, setMermaidSvg] = useState<string>('')
  const [mermaidError, setMermaidError] = useState<string | null>(null)
  const [isDark, setIsDark] = useState<boolean>(() => detectDarkTheme())

  // Track theme switches (DSH [data-ds-dark-theme] or Playground .dark / [data-theme])
  useEffect(() => {
    if (!isMermaid || typeof MutationObserver === 'undefined') return
    const sync = () => { setIsDark(detectDarkTheme()) }
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-ds-dark-theme', 'data-theme'],
    })
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'data-ds-dark-theme', 'data-theme'],
      subtree: false,
    })
    const shell = document.querySelector('[data-theme]')
    if (shell !== null && shell !== document.documentElement && shell !== document.body) {
      observer.observe(shell, { attributes: true, attributeFilter: ['data-theme'] })
    }
    return () => { observer.disconnect() }
  }, [isMermaid])

  // Render Mermaid diagram whenever source or theme changes in preview mode
  useEffect(() => {
    if (!isMermaid || mermaidMode !== 'preview') return
    const trimmed = codeText.trim()
    if (trimmed === '') {
      setMermaidSvg('')
      setMermaidError(null)
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      renderCounterRef.current += 1
      const diagramId = `tme-mmd-${reactId}-${renderCounterRef.current}`
      void renderMermaidSvg(diagramId, trimmed, isDark)
        .then((svg) => {
          if (cancelled) return
          setMermaidSvg(svg)
          setMermaidError(null)
        })
        .catch((err: unknown) => {
          if (cancelled) return
          setMermaidError(err instanceof Error ? err.message : String(err))
        })
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [isMermaid, mermaidMode, codeText, isDark, reactId])

  const handleCopy = useCallback(async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(codeText)
      } else {
        const ta = document.createElement('textarea')
        ta.value = codeText
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      setCopied(true)
      setTimeout(() => { setCopied(false) }, 1600)
    } catch {
      /* ignore clipboard error */
    }
  }, [codeText])

  const languageOptions = useMemo(() => {
    if (rawLang === '' || LANGUAGE_OPTIONS.some(([val]) => val === normalizedLang)) {
      return LANGUAGE_OPTIONS
    }
    return [...LANGUAGE_OPTIONS, [rawLang, rawLang] as const]
  }, [rawLang, normalizedLang])

  const showMermaidPreview = isMermaid && mermaidMode === 'preview'

  return (
    <NodeViewWrapper className={`tme-code-block ${isMermaid ? 'tme-code-block-mermaid' : ''}`} data-language={normalizedLang || 'plaintext'}>
      <div className="tme-code-header" contentEditable={false}>
        <div className="tme-code-header-left">
          {editor.isEditable ? (
            <select
              className="tme-code-lang-select"
              aria-label={L('代码语言', 'Code language')}
              value={LANGUAGE_OPTIONS.some(([val]) => val === normalizedLang) ? normalizedLang : rawLang}
              onChange={(e) => {
                const nextLang = e.target.value
                updateAttributes({ language: nextLang || null })
                if (nextLang === 'mermaid') {
                  setMermaidMode(codeText.trim() === '' ? 'source' : 'preview')
                }
              }}
            >
              {languageOptions.map(([value, label]) => (
                <option key={value || 'plain'} value={value}>
                  {label}
                </option>
              ))}
            </select>
          ) : (
            <span className="tme-code-lang-label">{rawLang || 'Plain Text'}</span>
          )}
        </div>

        <div className="tme-code-header-right">
          {isMermaid && (
            <div className="tme-mermaid-toggle" role="group" aria-label={L('Mermaid 视图切换', 'Mermaid view mode')}>
              <button
                type="button"
                className={`tme-code-action-btn ${mermaidMode === 'preview' ? 'tme-code-action-active' : ''}`}
                onClick={() => { setMermaidMode('preview') }}
              >
                {L('图表', 'Diagram')}
              </button>
              <button
                type="button"
                className={`tme-code-action-btn ${mermaidMode === 'source' ? 'tme-code-action-active' : ''}`}
                onClick={() => { setMermaidMode('source') }}
              >
                {L('源码', 'Source')}
              </button>
            </div>
          )}

          <button
            type="button"
            className={`tme-code-action-btn ${copied ? 'tme-code-action-copied' : ''}`}
            onClick={() => { void handleCopy() }}
            title={L('复制代码', 'Copy code')}
            aria-label={L('复制代码', 'Copy code')}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
            <span>{copied ? L('已复制', 'Copied') : L('复制', 'Copy')}</span>
          </button>
        </div>
      </div>

      {showMermaidPreview && (
        <div
          className="tme-mermaid-preview"
          contentEditable={false}
          onDoubleClick={() => { setMermaidMode('source') }}
          title={L('双击编辑 Mermaid 源码', 'Double-click to edit Mermaid source')}
        >
          {mermaidError !== null ? (
            <div className="tme-mermaid-error">
              <div className="tme-mermaid-error-title">{L('Mermaid 语法解析失败', 'Mermaid syntax error')}</div>
              <pre className="tme-mermaid-error-detail">{mermaidError}</pre>
            </div>
          ) : mermaidSvg !== '' ? (
            <div className="tme-mermaid-svg" dangerouslySetInnerHTML={{ __html: mermaidSvg }} />
          ) : (
            <div className="tme-mermaid-empty">{L('正在渲染 Mermaid 图表…', 'Rendering Mermaid diagram…')}</div>
          )}
        </div>
      )}

      <pre className={showMermaidPreview ? 'tme-code-pre tme-code-pre-hidden' : 'tme-code-pre'}>
        <code className={normalizedLang ? `language-${normalizedLang}` : undefined}>
          <NodeViewContent />
        </code>
      </pre>
    </NodeViewWrapper>
  )
}

export const EnhancedCodeBlock = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView)
  },
}).configure({
  lowlight,
  defaultLanguage: null,
})
