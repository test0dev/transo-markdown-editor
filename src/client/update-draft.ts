/** Desktop can restart before a pending write finishes. Only checkpoint edits during installation. */
export interface UpdateDraft {
  readonly content: string
  readonly version: string
}

function key(sessionId: string, path: string): string {
  return 'transo-markdown-editor:update:' + JSON.stringify([sessionId, path])
}

export function readUpdateDraft(sessionId: string, path: string): UpdateDraft | undefined {
  try {
    const raw = localStorage.getItem(key(sessionId, path))
    if (!raw) return
    const draft = JSON.parse(raw)
    if (typeof draft?.content === 'string' && typeof draft.version === 'string') return draft
  } catch {
    // Storage may be unavailable in embedded browsers.
  }
}

export function storeUpdateDraft(sessionId: string, path: string, draft: UpdateDraft | undefined): boolean {
  try {
    if (draft) localStorage.setItem(key(sessionId, path), JSON.stringify(draft))
    else localStorage.removeItem(key(sessionId, path))
    return true
  } catch {
    return false
  }
}
