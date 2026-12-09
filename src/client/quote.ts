/** Native DSH composer QuoteSummary shape (matches @deepseek-ai/dsh-client-ui-primitives). */
export interface QuoteSummary {
  readonly label: string
  readonly title: string
  readonly detail?: string
  readonly body: string
}

/** Standard session-scoped composer action face provided by DSH ui-conversation. */
export interface SessionInputActionsLike {
  insertQuote(text: string, summary?: QuoteSummary): boolean
  captureInsertion(): { start: number; end: number; draftRev: number }
  insertText(text: string, span: { start: number; end: number; draftRev: number }): boolean
}

export interface LineRange {
  readonly start: number
  readonly end: number
}

export interface SelectionQuoteDraft {
  readonly quoteText: string
  readonly summary: QuoteSummary
  readonly instruction: string
  readonly lineRange: LineRange | undefined
}

function normalizeForMatch(value: string): string {
  return value
    .replace(/[*_`~#>[\]()|]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase()
}

/**
 * Locate the 1-based line range of `selectedText` inside the raw Markdown `source`.
 * Tries exact substring search first, then falls back to markdown-stripped line matching.
 */
export function findLineRangeInMarkdown(source: string, selectedText: string): LineRange | undefined {
  const needle = selectedText.trim()
  if (needle === '' || source === '') return undefined

  const normalizedSource = source.replace(/\r\n?/gu, '\n')
  const normalizedNeedle = needle.replace(/\r\n?/gu, '\n')

  const exactIndex = normalizedSource.indexOf(normalizedNeedle)
  if (exactIndex !== -1) {
    const start = normalizedSource.slice(0, exactIndex).split('\n').length
    const spanLines = normalizedNeedle.split('\n').length
    return { start, end: start + spanLines - 1 }
  }

  const lines = normalizedSource.split('\n')
  const selectedLines = normalizedNeedle
    .split('\n')
    .map(line => normalizeForMatch(line))
    .filter(line => line !== '')
  if (selectedLines.length === 0) return undefined

  const firstProbe = selectedLines[0]!
  const lastProbe = selectedLines[selectedLines.length - 1]!

  let startLine: number | undefined
  for (let i = 0; i < lines.length; i += 1) {
    const normLine = normalizeForMatch(lines[i]!)
    if (normLine !== '' && (normLine.includes(firstProbe) || firstProbe.includes(normLine))) {
      startLine = i + 1
      break
    }
  }
  if (startLine === undefined) return undefined

  if (selectedLines.length === 1) {
    return { start: startLine, end: startLine }
  }

  for (let j = startLine - 1; j < lines.length; j += 1) {
    const normLine = normalizeForMatch(lines[j]!)
    if (normLine !== '' && (normLine.includes(lastProbe) || lastProbe.includes(normLine))) {
      return { start: startLine, end: j + 1 }
    }
  }

  return { start: startLine, end: Math.min(lines.length, startLine + selectedLines.length - 1) }
}

export function formatLineRange(range: LineRange | undefined): string | undefined {
  if (range === undefined) return undefined
  return range.start === range.end ? `L${range.start}` : `L${range.start}-L${range.end}`
}

function excerptPreview(text: string, maxChars = 90): string {
  const compact = text.replace(/\s+/gu, ' ').trim()
  if (compact.length <= maxChars) return compact
  return `${compact.slice(0, maxChars - 1)}…`
}

/**
 * Build a native DSH Quote payload + optional composer instruction text
 * from a Markdown editor selection.
 */
export function buildSelectionQuoteDraft(params: {
  readonly filePath: string
  readonly markdownSource: string
  readonly selectedText: string
  readonly instruction?: string
}): SelectionQuoteDraft {
  const cleanSelection = params.selectedText.replace(/\r\n?/gu, '\n').trim()
  const fileName = params.filePath.split('/').at(-1) ?? params.filePath
  const lineRange = findLineRangeInMarkdown(params.markdownSource, cleanSelection)
  const lineLabel = formatLineRange(lineRange)

  const locationHeader = lineLabel === undefined
    ? `File: ${params.filePath}`
    : `File: ${params.filePath} (${lineLabel})`

  const quoteText = `${locationHeader}\n${cleanSelection}`
  const summary: QuoteSummary = {
    label: lineLabel === undefined ? fileName : `${fileName} ${lineLabel}`,
    title: params.filePath,
    ...(lineLabel === undefined ? {} : { detail: lineLabel }),
    body: excerptPreview(cleanSelection),
  }

  return {
    quoteText,
    summary,
    instruction: (params.instruction ?? '').trim(),
    lineRange,
  }
}

/**
 * Insert the selection as a native DSH quote chip into the main session composer
 * without auto-submitting, so the user can review/edit and send manually.
 */
export function insertSelectionQuoteIntoChat(
  inputActions: SessionInputActionsLike | undefined,
  draft: SelectionQuoteDraft,
): boolean {
  if (inputActions === undefined || typeof inputActions.insertQuote !== 'function') {
    return false
  }
  const inserted = inputActions.insertQuote(draft.quoteText, draft.summary)
  if (!inserted) return false
  if (draft.instruction !== '' && typeof inputActions.captureInsertion === 'function' && typeof inputActions.insertText === 'function') {
    const span = inputActions.captureInsertion()
    inputActions.insertText(draft.instruction, span)
  }
  return true
}
