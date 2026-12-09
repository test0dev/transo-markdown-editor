import { z } from 'zod'
import { PLUGIN_ID } from '../shared/constants.ts'

export const name = PLUGIN_ID

const configSchema = z.object({
  enabled: z.boolean().default(true),
})

export type Config = z.input<typeof configSchema>

export interface HostContextLike {
  effect(fn: () => (() => unknown) | void, label?: string): unknown
  logger(scope: string): {
    info(message: string, ...args: unknown[]): void
    warn(message: string, ...args: unknown[]): void
  }
}

/**
 * Host Cordis entry point compiled to `lib/index.js`.
 * Register backend services, routes, skills, or subscriptions here.
 */
export function apply(ctx: HostContextLike, rawConfig: Config = {}): void {
  const config = configSchema.parse(rawConfig ?? {})
  const logger = ctx.logger(PLUGIN_ID)

  if (!config.enabled) {
    logger.info('%s is disabled by config', PLUGIN_ID)
    return
  }

  const controller = new AbortController()
  ctx.effect(() => () => {
    controller.abort()
  }, `${PLUGIN_ID}: dispose`)

  logger.info('%s host entry mounted', PLUGIN_ID)
}
