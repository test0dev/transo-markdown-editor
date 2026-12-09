import { PLUGIN_ID } from '../shared/protocol.ts'
import { registerRoutes, type HostConnectionLike } from './routes.ts'
import { MarkdownWorkspaceManager } from './workspace.ts'

export const name = PLUGIN_ID

interface SessionsLike {
  get?(sessionId: string): { header?: { cwd?: string } } | undefined
}

interface SessionPersistenceLike {
  stat?(sessionId: string): Promise<{ header?: { cwd?: string } } | undefined>
}

interface SandboxPolicyLike {
  readonly workspaceRoot?: string
}

interface HostContextLike {
  get(service: string): unknown
  inject(deps: string[], cb: (ctx: HostContextLike) => void): void
  effect(fn: () => (() => unknown) | void, label?: string): unknown
  logger(scope: string): { info(msg: string, ...args: unknown[]): void; warn(msg: string, ...args: unknown[]): void }
}

async function resolveSessionWorkspaceRoot(ctx: HostContextLike, sessionId: string): Promise<string | undefined> {
  const sessions = ctx.get('sessions') as SessionsLike | undefined
  const liveCwd = sessions?.get?.(sessionId)?.header?.cwd
  if (typeof liveCwd === 'string' && liveCwd.trim() !== '') {
    return liveCwd
  }

  const persistence = ctx.get('sessionPersistence') as SessionPersistenceLike | undefined
  if (typeof persistence?.stat === 'function') {
    const stored = await persistence.stat(sessionId).catch(() => undefined)
    const storedCwd = stored?.header?.cwd
    if (typeof storedCwd === 'string' && storedCwd.trim() !== '') {
      return storedCwd
    }
  }

  const sandboxPolicy = ctx.get('sandboxPolicy') as SandboxPolicyLike | undefined
  if (typeof sandboxPolicy?.workspaceRoot === 'string' && sandboxPolicy.workspaceRoot.trim() !== '') {
    return sandboxPolicy.workspaceRoot
  }

  return undefined
}

export function apply(ctx: HostContextLike): void {
  const logger = ctx.logger(PLUGIN_ID)
  const lifetime = new AbortController()
  const manager = new MarkdownWorkspaceManager()

  ctx.inject(['connection'], (connCtx) => {
    const connection = connCtx.get('connection') as HostConnectionLike | undefined
    if (connection === undefined || typeof connection.fetch?.register !== 'function') return
    connCtx.effect(
      () =>
        registerRoutes(connection, {
          manager,
          resolveWorkspaceRoot: sessionId => resolveSessionWorkspaceRoot(ctx, sessionId),
          signal: lifetime.signal,
        }),
      `${PLUGIN_ID}: routes`,
    )
  })

  ctx.effect(() => () => {
    lifetime.abort()
    manager.dispose()
  }, `${PLUGIN_ID}: dispose`)

  logger.info('%s host mounted', PLUGIN_ID)
}
