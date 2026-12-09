import type { ReactNode } from 'react'

export interface PanelProps {
  readonly sessionId?: string
}

export function Panel({ sessionId }: PanelProps): ReactNode {
  return (
    <div style={{ padding: 16, fontSize: 13, lineHeight: 1.5 }}>
      <div style={{ fontWeight: 600, marginBottom: 8 }}>Transo Plugin Template</div>
      <div style={{ opacity: 0.75 }}>
        Replace this panel with your plugin UI.{sessionId ? ` Session: ${sessionId}` : ''}
      </div>
    </div>
  )
}
