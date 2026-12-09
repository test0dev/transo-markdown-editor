import { createElement, type ComponentType, type ReactNode } from 'react'
import { PACKAGE_ID, PLUGIN_ID, TAB_KIND } from '../shared/protocol.ts'
import { L } from './i18n.ts'
import { MarkdownStudio } from './MarkdownStudio.tsx'
import css from './studio.module.css'

interface ClientSidebarTabsLike {
  register(def: {
    readonly id: string
    readonly kind: string
    readonly priority?: 'extension' | 'builtin' | 'fallback'
    readonly title: () => string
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

interface ClientSidebarRightLike {
  openTab(kind: string, options?: Record<string, unknown>): void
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
  readonly sidebarRight?: ClientSidebarRightLike
  effect(fn: () => void | (() => void), label?: string): () => void
}

export const name = `${PLUGIN_ID}-client`
export const inject = ['slots', 'sidebarRightTabs', 'sidebarRight']

function MarkdownIcon({ size = 16 }: { readonly size?: number }): ReactNode {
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
  // 1. Register dedicated right-sidebar tab type ("Markdown 编辑器")
  ctx.effect(
    () =>
      ctx.sidebarRightTabs.register({
        id: PACKAGE_ID,
        kind: TAB_KIND,
        priority: 'extension',
        title: () => L('Markdown 编辑器', 'Markdown Editor'),
        keepMounted: true,
        guide: [
          {
            id: 'open',
            order: 40,
            title: () => L('Markdown 编辑器', 'Markdown Editor'),
            description: () =>
              L(
                '左侧对话 + 右侧专属 Tiptap 编辑区，选中文本即可引用到主会话协作修改',
                'Dedicated Tiptap Markdown editor beside chat with selection quote-to-chat',
              ),
            icon: GuideIcon,
          },
        ],
      }),
    `${PLUGIN_ID}: sidebar tab`,
  )

  // 2. Register right-sidebar tab body (receives sessionId + DSH auto-injected inputActions)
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

  // 3. Register one-click open button in the conversation session header bar
  ctx.effect(
    () =>
      ctx.slots.inject('conversation.session.header.utilities', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.utilities',
            id: PLUGIN_ID,
            order: 35,
          },
          function OpenMarkdownEditorAction() {
            return createElement(
              'button',
              {
                type: 'button',
                className: css.headerUtilityBtn,
                title: L('在右侧打开 Markdown 专属编辑区', 'Open Markdown Editor in right sidebar'),
                onClick: () => {
                  try {
                    ctx.sidebarRight?.openTab(TAB_KIND)
                  } catch {
                    /* ignore when no active session surface is mounted */
                  }
                },
              },
              createElement(MarkdownIcon, { size: 14 }),
              createElement('span', null, 'Markdown'),
            )
          },
        ),
      ),
    `${PLUGIN_ID}: header utility button`,
  )
}
