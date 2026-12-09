import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { registerRoutes, type FetchRegistration } from '../src/host/routes.ts'
import { MarkdownWorkspaceManager } from '../src/host/workspace.ts'

const examplesDir = fileURLToPath(new URL('./', import.meta.url))
const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const workspaceDir = resolve(examplesDir, 'workspace')

function readIncomingBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolveBody, rejectBody) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => { chunks.push(chunk) })
    req.on('end', () => { resolveBody(Buffer.concat(chunks)) })
    req.on('error', rejectBody)
  })
}

function markdownEditorBackendPlugin(): Plugin {
  return {
    name: 'transo-markdown-editor-dev-backend',
    configureServer(server) {
      const lifetime = new AbortController()
      const manager = new MarkdownWorkspaceManager()
      const routes = new Map<string, FetchRegistration>()

      const disposeRoutes = registerRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => { routes.delete(route.path) }
            },
          },
        },
        {
          manager,
          resolveWorkspaceRoot: async () => workspaceDir,
          signal: lifetime.signal,
        },
      )

      server.httpServer?.once('close', () => {
        lifetime.abort()
        disposeRoutes()
        manager.dispose()
      })

      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const rawUrl = req.url ?? '/'
        const parsed = new URL(rawUrl, 'http://127.0.0.1')

        // Extra playground helper: simulate an external AI agent modifying a Markdown file on disk
        if (parsed.pathname === '/api/example/simulate-agent-edit' && req.method === 'POST') {
          try {
            const raw = (await readIncomingBody(req)).toString('utf8')
            const body = JSON.parse(raw) as { filePath?: string; note?: string }
            const targetPath = (body.filePath ?? 'welcome.md').replace(/^\/+/u, '')
            const full = resolve(workspaceDir, targetPath)
            if (!full.startsWith(workspaceDir)) {
              res.statusCode = 403
              res.end(JSON.stringify({ ok: false, error: 'outside workspace' }))
              return
            }
            const current = await readFile(full, 'utf8')
            const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false })
            const note = (body.note ?? '已按指令补充说明').trim()
            const addition = `\n\n> **[AI 助手同步更新 · ${stamp}]** ${note}\n`
            await writeFile(full, current.trimEnd() + addition, 'utf8')
            res.statusCode = 200
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: true, path: targetPath }))
          } catch (error) {
            res.statusCode = 500
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
          }
          return
        }

        const route = routes.get(parsed.pathname)
        if (route === undefined) {
          next()
          return
        }

        const method = (req.method ?? 'GET').toUpperCase()
        if (!route.methods.includes(method as 'GET' | 'POST')) {
          res.statusCode = 405
          res.end('Method Not Allowed')
          return
        }

        const requestAbort = new AbortController()
        req.on('close', () => { requestAbort.abort() })

        try {
          const bodyBytes = method === 'POST' ? await readIncomingBody(req) : undefined
          const headers = new Headers()
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === 'string') headers.set(key, value)
            else if (Array.isArray(value)) headers.set(key, value.join(', '))
          }
          const webRequest = new Request(`http://127.0.0.1${rawUrl}`, {
            method,
            headers,
            ...(bodyBytes === undefined ? {} : { body: new Uint8Array(bodyBytes) }),
            signal: requestAbort.signal,
          })

          const webResponse = await route.fetch(webRequest)
          res.statusCode = webResponse.status
          webResponse.headers.forEach((value, key) => {
            res.setHeader(key, value)
          })

          if (webResponse.body === null) {
            res.end()
            return
          }

          const contentType = webResponse.headers.get('content-type') ?? ''
          if (contentType.includes('text/event-stream')) {
            res.flushHeaders?.()
            const reader = webResponse.body.getReader()
            try {
              for (;;) {
                const { value, done } = await reader.read()
                if (done) break
                if (value !== undefined) res.write(Buffer.from(value))
              }
            } catch {
              /* client disconnected */
            } finally {
              res.end()
            }
            return
          }

          const payload = Buffer.from(await webResponse.arrayBuffer())
          res.end(payload)
        } catch (error) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: { code: 'internal', message: error instanceof Error ? error.message : String(error) } }))
        }
      })
    },
  }
}

export default defineConfig({
  root: examplesDir,
  server: {
    port: 5195,
    strictPort: false,
    fs: {
      allow: [packageRoot],
    },
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  plugins: [markdownEditorBackendPlugin()],
})
