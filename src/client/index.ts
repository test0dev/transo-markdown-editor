import { createElement, type ComponentType, type ReactNode } from 'react'
import { PACKAGE_ID, PLUGIN_ID, TAB_KIND } from '../shared/protocol.ts'
import { fileAddressBasename, isMarkdownFilePath, parseSessionFileAddress } from './file-address.ts'
import { L } from './i18n.ts'
import { MarkdownStudio } from './MarkdownStudio.tsx'

interface ClientSidebarTabsLike {
  register(def: {
    readonly id: string
    readonly kind: string
    readonly patterns?: readonly string[]
    readonly priority?: 'extension' | 'builtin' | 'fallback'
    readonly canOpen?: (address: string) => boolean
    readonly title: (address: string) => string
    readonly keepMounted?: boolean
    readonly guide?: ReadonlyArray<{
      readonly id: string
      readonly order?: number
      readonly title: () => string
      readonly description?: () => string
      readonly icon?: ComponentType
    }>
  }): () => void
}

interface ClientSlotsLike {
  inject(slotName: string, factory: () => () => void): () => void
  register(
    options: {
      readonly name: string
      readonly key?: string
      readonly id?: string
      readonly order?: number
      readonly label?: () => string
      readonly inject?: (sessionId: string) => Record<string, unknown>
    },
    component: ComponentType<any>,
  ): () => void
}

interface ClientContextLike {
  readonly slots: ClientSlotsLike
  readonly sidebarRightTabs: ClientSidebarTabsLike
  effect(fn: () => void | (() => void), label?: string): () => void
}

export const name = `${PLUGIN_ID}-client`
export const inject = ['slots', 'sidebarRightTabs']

function MarkdownIcon({ size = 18 }: { readonly size?: number }): ReactNode {
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
    },
    createElement('rect', { x: 2.5, y: 4.5, width: 19, height: 15, rx: 2.5 }),
    createElement('path', { d: 'M6.5 15V9l3 3.5L12.5 9v6' }),
    createElement('path', { d: 'M17 9v6m0 0-2-2m2 2 2-2' }),
  )
}

function GuideIcon(): ReactNode {
  return createElement(MarkdownIcon, { size: 18 })
}

export function apply(ctx: ClientContextLike): void {
  // 1. Register dedicated right-sidebar tab type claiming `.md` / `.markdown` session files
  // at `extension` priority so opening any Markdown file from a session opens our dedicated panel by default.
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: PACKAGE_ID,
        kind: TAB_KIND,
        priority: 'extension',
        patterns: ['*.md', '*.markdown'],
        canOpen: (address: string) => {
          const parsed = parseSessionFileAddress(address)
          return parsed !== undefined && isMarkdownFilePath(parsed.path)
        },
        title: (address: string) => fileAddressBasename(address) ?? L('Markdown 编辑器', 'Markdown Editor'),
        keepMounted: true,
        guide: [
          {
            id: 'open',
            order: 40,
            title: () => L('Markdown 编辑器', 'Markdown Editor'),
            description: () =>
              L(
                '编辑和预览 Markdown 文档，支持表格、公式、Mermaid 图表、选中引用到对话与多格式导出',
                'Edit and preview Markdown with tables, math, Mermaid diagrams, quote-to-chat, and multi-format export',
              ),
            icon: GuideIcon,
          },
        ],
      }),
    `${PLUGIN_ID}: sidebar tab`,
  )

  // 2. Register right-sidebar tab body (receives sessionId, useTabInfo, and DSH auto-injected inputActions)
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.right.pane.tab', () =>
        ctx.slots.register(
          {
            name: 'sidebar.right.pane.tab',
            key: PACKAGE_ID,
            inject: (sessionId: string) => ({ sessionId }),
          },
          MarkdownStudio,
        ),
      ),
    `${PLUGIN_ID}: sidebar body`,
  )
}
