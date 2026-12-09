export function isZh(): boolean {
  if (typeof document !== 'undefined') {
    const lang = document.documentElement.lang?.toLowerCase() ?? ''
    if (lang.startsWith('zh')) return true
    if (lang.startsWith('en')) return false
  }
  if (typeof navigator !== 'undefined') {
    return (navigator.language ?? '').toLowerCase().startsWith('zh')
  }
  return true
}

export function L(zh: string, en: string): string {
  return isZh() ? zh : en
}
