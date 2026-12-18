import type { MarkdownSseEvent } from '../shared/protocol.ts'
import { consumeWorkspaceEvents } from './api.ts'

interface UpdateState { readonly phase: string }
interface DesktopUpdates {
  status(): Promise<UpdateState>
  subscribe(listener: (state: UpdateState) => void): () => void
}

export function desktopUpdates(): DesktopUpdates | undefined {
  const desktop = (globalThis as typeof globalThis & {
    dshDesktop?: { protocolVersion: number; updates?: DesktopUpdates }
  }).dshDesktop
  return desktop?.protocolVersion === 1 ? desktop.updates : undefined
}

/** A retained tab keeps its editor, but owns a stream only while visible and outside installation. */
export function watchWorkspace(
  sessionId: string,
  visible: boolean,
  updates: DesktopUpdates | undefined,
  onPause: (installing: boolean) => void,
  onEvent: (event: MarkdownSseEvent, signal: AbortSignal) => void,
): () => void {
  let disposed = false
  let notified = false
  let installing: boolean | undefined
  let stream: AbortController | undefined
  let retry: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    if (retry !== undefined) clearTimeout(retry)
    stream?.abort()
    stream = undefined
  }
  const connect = async () => {
    const controller = new AbortController()
    stream = controller
    try {
      await consumeWorkspaceEvents(sessionId, controller.signal, event => {
        if (!controller.signal.aborted) onEvent(event, controller.signal)
      })
    } catch {
      // A disconnected host is retried while the tab is still watching.
    }
    if (stream === controller) retry = setTimeout(connect, 2500)
  }
  const sync = (next: boolean) => {
    if (disposed || installing === next) return
    installing = next
    if (visible && !installing) {
      void connect()
    } else {
      stop()
      onPause(installing)
    }
  }

  if (!visible) sync(false)
  const unsubscribe = updates?.subscribe(state => {
    notified = true
    sync(state.phase === 'installing')
  })
  if (updates === undefined) sync(false)
  else void updates.status().then(
    state => { if (!notified) sync(state.phase === 'installing') },
    () => { if (!notified) sync(false) },
  )

  return () => {
    disposed = true
    unsubscribe?.()
    stop()
  }
}
