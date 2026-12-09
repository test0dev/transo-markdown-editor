import type { ComponentType } from 'react'
import { PACKAGE_ID, PLUGIN_ID } from '../shared/constants.ts'
import { Panel } from './Panel.tsx'

interface ClientSidebarTabsLike {
  register(def: {
    readonly id: string
    readonly kind: string
    readonly priority?: 'extension' | 'builtin' | 'fallback'
    readonly title: () => string
    readonly keepMounted?: boolean
  }): () => void
}

interface ClientSlotsLike {
  inject(slotName: string, factory: () => () => void): () => void
  register(
    options: {
      readonly name: string
      readonly key?: string
      readonly inject?: (sessionId: string) => Record<string, unknown>
    },
    component: ComponentType<any>,
  ): () => void
}

export interface ClientContextLike {
  readonly slots: ClientSlotsLike
  readonly sidebarRightTabs: ClientSidebarTabsLike
  effect(fn: () => void | (() => void), label?: string): () => void
}

export const name = `${PLUGIN_ID}-client`
export const inject = ['slots', 'sidebarRightTabs']

/**
 * Browser Cordis entry point compiled to `lib/client.js`.
 */
export function apply(ctx: ClientContextLike): void {
  ctx.effect(
    () => ctx.sidebarRightTabs.register({
      id: PACKAGE_ID,
      kind: PLUGIN_ID,
      priority: 'extension',
      title: () => 'Template',
      keepMounted: true,
    }),
    `${PLUGIN_ID}: sidebar tab`,
  )

  ctx.effect(
    () => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
      {
        name: 'sidebar.right.pane.tab',
        key: PACKAGE_ID,
        inject: (sessionId: string) => ({ sessionId }),
      },
      Panel,
    )),
    `${PLUGIN_ID}: sidebar panel`,
  )
}
