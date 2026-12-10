import { basename, extname } from 'node:path'
import { ROUTES, type ExportDocxRequest, type FileWriteRequest, type ImageUploadRequest, type MarkdownSseEvent } from '../shared/protocol.ts'
import { markdownToDocxBuffer } from './export-docx.ts'
import { MarkdownWorkspaceManager, WorkspaceError } from './workspace.ts'

export interface FetchRegistration {
  path: string
  methods: readonly ('GET' | 'POST')[]
  requestBody: 'buffered'
  fetch: (request: Request) => Promise<Response>
}

export interface HostConnectionLike {
  fetch: { register(route: FetchRegistration): () => unknown }
}

export interface RouteDeps {
  readonly manager: MarkdownWorkspaceManager
  readonly resolveWorkspaceRoot: (sessionId: string) => Promise<string | undefined>
  readonly signal: AbortSignal
}

const SSE_HEARTBEAT_MS = 15_000
const encoder = new TextEncoder()

function json(payload: unknown, status = 200): Response {
  return Response.json(payload, { status, headers: { 'cache-control': 'no-store' } })
}

function errorResponse(error: unknown): Response {
  if (error instanceof WorkspaceError) {
    return json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.currentVersion === undefined ? {} : { currentVersion: error.currentVersion }),
        },
      },
      error.status,
    )
  }
  return json(
    {
      ok: false,
      error: { code: 'internal', message: error instanceof Error ? error.message : String(error) },
    },
    500,
  )
}

function queryParam(request: Request, name: string): string {
  const url = new URL(request.url, 'http://localhost')
  return url.searchParams.get(name)?.trim() ?? ''
}

function sseResponse(
  requestSignal: AbortSignal,
  pluginSignal: AbortSignal,
  workspaceRoot: string,
  subscribe: (send: (event: MarkdownSseEvent) => void) => () => void,
): Response {
  const combined = AbortSignal.any([requestSignal, pluginSignal])
  let cleanup: (() => void) | undefined
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let heartbeat: NodeJS.Timeout | undefined
      const close = (): void => {
        if (closed) return
        closed = true
        if (heartbeat !== undefined) clearInterval(heartbeat)
        cleanup?.()
        try {
          controller.close()
        } catch {
          /* already closed */
        }
      }
      const send = (event: MarkdownSseEvent): void => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
        } catch {
          close()
        }
      }
      if (combined.aborted) {
        close()
        return
      }
      combined.addEventListener('abort', close, { once: true })
      heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(': ping\n\n'))
        } catch {
          close()
        }
      }, SSE_HEARTBEAT_MS)
      heartbeat.unref()
      send({ type: 'hello', workspaceRoot })
      cleanup = subscribe(send)
    },
    cancel() {
      cleanup?.()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  })
}

export function registerRoutes(connection: HostConnectionLike, deps: RouteDeps): () => void {
  const disposers: (() => unknown)[] = []

  const requireWorkspace = async (sessionId: string): Promise<string> => {
    if (sessionId === '') {
      throw new WorkspaceError('missing-session', 'sessionId is required', 400)
    }
    const root = await deps.resolveWorkspaceRoot(sessionId)
    if (root === undefined || root.trim() === '') {
      throw new WorkspaceError('no-workspace', 'No workspace directory is bound to this session', 404)
    }
    return root
  }

  const mount = (
    path: string,
    methods: readonly ('GET' | 'POST')[],
    handler: (request: Request) => Promise<Response>,
  ): void => {
    disposers.push(
      connection.fetch.register({
        path,
        methods,
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            return await handler(request)
          } catch (error) {
            return errorResponse(error)
          }
        },
      }),
    )
  }

  mount(ROUTES.files, ['GET'], async (request) => {
    const workspaceRoot = await requireWorkspace(queryParam(request, 'sessionId'))
    const data = await deps.manager.listMarkdownFiles(workspaceRoot)
    return json({ ok: true, data })
  })

  mount(ROUTES.read, ['GET'], async (request) => {
    const workspaceRoot = await requireWorkspace(queryParam(request, 'sessionId'))
    const filePath = queryParam(request, 'path')
    const data = await deps.manager.readMarkdownFile(workspaceRoot, filePath)
    return json({ ok: true, data })
  })

  mount(ROUTES.write, ['POST'], async (request) => {
    let body: FileWriteRequest
    try {
      body = (await request.json()) as FileWriteRequest
    } catch {
      throw new WorkspaceError('invalid-json', 'Request body must be valid JSON', 400)
    }
    if (typeof body.sessionId !== 'string' || typeof body.path !== 'string' || typeof body.content !== 'string') {
      throw new WorkspaceError('invalid-body', 'sessionId, path, and content are required strings', 400)
    }
    const workspaceRoot = await requireWorkspace(body.sessionId.trim())
    const data = await deps.manager.writeMarkdownFile(workspaceRoot, body.path, body.content, {
      expectedVersion: typeof body.expectedVersion === 'string' ? body.expectedVersion : undefined,
      create: body.create === true,
    })
    return json({ ok: true, data })
  })

  mount(ROUTES.asset, ['GET'], async (request) => {
    const workspaceRoot = await requireWorkspace(queryParam(request, 'sessionId'))
    const filePath = queryParam(request, 'file')
    const src = queryParam(request, 'src')
    const asset = await deps.manager.readRelativeImage(workspaceRoot, filePath, src)
    return new Response(Buffer.from(asset.bytes), {
      status: 200,
      headers: {
        'content-type': asset.mimeType,
        'cache-control': 'no-cache',
      },
    })
  })

  mount(ROUTES.uploadImage, ['POST'], async (request) => {
    let body: ImageUploadRequest
    try {
      body = (await request.json()) as ImageUploadRequest
    } catch {
      throw new WorkspaceError('invalid-json', 'Request body must be valid JSON', 400)
    }
    if (
      typeof body.sessionId !== 'string'
      || typeof body.filePath !== 'string'
      || typeof body.fileName !== 'string'
      || typeof body.mimeType !== 'string'
      || typeof body.dataBase64 !== 'string'
    ) {
      throw new WorkspaceError('invalid-body', 'sessionId, filePath, fileName, mimeType, and dataBase64 are required', 400)
    }
    const workspaceRoot = await requireWorkspace(body.sessionId.trim())
    const cleanBase64 = body.dataBase64.replace(/^data:[^;]+;base64,/iu, '').trim()
    const bytes = Buffer.from(cleanBase64, 'base64')
    const data = await deps.manager.saveRelativeImage(workspaceRoot, body.filePath, {
      fileName: body.fileName,
      mimeType: body.mimeType,
      bytes,
    })
    return json({ ok: true, data })
  })

  mount(ROUTES.exportDocx, ['POST'], async (request) => {
    let body: ExportDocxRequest
    try {
      body = (await request.json()) as ExportDocxRequest
    } catch {
      throw new WorkspaceError('invalid-json', 'Request body must be valid JSON', 400)
    }
    if (
      typeof body.sessionId !== 'string'
      || typeof body.filePath !== 'string'
      || (body.mode !== 'download' && body.mode !== 'save')
    ) {
      throw new WorkspaceError('invalid-body', 'sessionId, filePath, and mode ("download" | "save") are required', 400)
    }
    const workspaceRoot = await requireWorkspace(body.sessionId.trim())
    const sourceMarkdown = typeof body.content === 'string'
      ? body.content
      : (await deps.manager.readMarkdownFile(workspaceRoot, body.filePath)).content
    const stem = basename(body.filePath, extname(body.filePath)) || 'document'
    const docxBuffer = await markdownToDocxBuffer(sourceMarkdown, {
      title: stem,
      resolveImage: async (src) => {
        try {
          return await deps.manager.readRelativeImage(workspaceRoot, body.filePath, src)
        } catch {
          return undefined
        }
      },
    })

    if (body.mode === 'save') {
      const saved = await deps.manager.saveExportedSibling(workspaceRoot, body.filePath, '.docx', docxBuffer)
      return json({ ok: true, data: saved })
    }

    const utf8Name = `${stem}.docx`
    const asciiFallback = `${stem.replace(/[^\x20-\x7E]/gu, '_').replace(/["\\]/gu, '_') || 'document'}.docx`
    return new Response(new Uint8Array(docxBuffer), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'content-disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(utf8Name)}`,
        'cache-control': 'no-store',
      },
    })
  })

  mount(ROUTES.events, ['GET'], async (request) => {
    const workspaceRoot = await requireWorkspace(queryParam(request, 'sessionId'))
    let subscription: { workspaceRoot: string; unsubscribe: () => void } | undefined
    const listeners = new Set<(event: MarkdownSseEvent) => void>()
    subscription = await deps.manager.subscribe(workspaceRoot, (event) => {
      for (const listener of listeners) listener(event)
    })
    return sseResponse(request.signal, deps.signal, subscription.workspaceRoot, (send) => {
      listeners.add(send)
      return () => {
        listeners.delete(send)
        subscription?.unsubscribe()
      }
    })
  })

  return () => {
    for (const dispose of disposers) {
      void Promise.resolve(dispose()).catch(() => undefined)
    }
  }
}
