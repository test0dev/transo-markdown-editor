import type { ResolvedExportImage } from '../types.ts'

// 1x1 transparent PNG fallback required by OOXML when embedding SVG images.
export const SVG_FALLBACK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

export function readImageDimensions(bytes: Uint8Array, mimeType: string): { width: number; height: number } {
  const fallback = { width: 480, height: 300 }
  try {
    if (mimeType === 'image/png' && bytes.length >= 24) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = view.getUint32(16, false)
      const h = view.getUint32(20, false)
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if (mimeType === 'image/gif' && bytes.length >= 10) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = view.getUint16(6, true)
      const h = view.getUint16(8, true)
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if (mimeType === 'image/bmp' && bytes.length >= 26) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      const w = Math.abs(view.getInt32(18, true))
      const h = Math.abs(view.getInt32(22, true))
      if (w > 0 && h > 0) return { width: w, height: h }
    }
    if ((mimeType === 'image/jpeg' || mimeType === 'image/jpg') && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) break
        const marker = bytes[offset + 1]!
        const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!
        if (marker >= 0xc0 && marker <= 0xc3) {
          const h = (bytes[offset + 5]! << 8) | bytes[offset + 6]!
          const w = (bytes[offset + 7]! << 8) | bytes[offset + 8]!
          if (w > 0 && h > 0) return { width: w, height: h }
          break
        }
        if (length < 2) break
        offset += 2 + length
      }
    }
    if (mimeType === 'image/svg+xml') {
      const header = new TextDecoder('utf-8').decode(bytes.slice(0, 2048))
      const vb = /viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/iu.exec(header)
      if (vb !== null) {
        const w = Number(vb[1])
        const h = Number(vb[2])
        if (w > 0 && h > 0) return { width: w, height: h }
      }
      const wm = /\bwidth=["']([\d.]+)/iu.exec(header)
      const hm = /\bheight=["']([\d.]+)/iu.exec(header)
      if (wm !== null && hm !== null) {
        const w = Number(wm[1])
        const h = Number(hm[1])
        if (w > 0 && h > 0) return { width: w, height: h }
      }
    }
  } catch {
    /* use fallback */
  }
  return fallback
}

export function fitWithinBounds(
  width: number,
  height: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  let w = Math.max(16, width)
  let h = Math.max(16, height)
  if (w > maxW) {
    h = (h * maxW) / w
    w = maxW
  }
  if (h > maxH) {
    w = (w * maxH) / h
    h = maxH
  }
  return { width: Math.max(16, Math.round(w)), height: Math.max(16, Math.round(h)) }
}

export async function resolveImageData(
  src: string,
  resolveImage?: (src: string) => Promise<ResolvedExportImage | undefined>,
): Promise<ResolvedExportImage | undefined> {
  const trimmed = src.trim()
  if (trimmed === '') return undefined
  const dataUriMatch = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/iu.exec(trimmed)
  if (dataUriMatch !== null) {
    return {
      mimeType: dataUriMatch[1]!.toLowerCase(),
      bytes: Buffer.from(dataUriMatch[2]!, 'base64'),
    }
  }
  if (/^https?:\/\//iu.test(trimmed)) {
    return undefined
  }
  if (resolveImage !== undefined) {
    try {
      return await resolveImage(trimmed)
    } catch {
      return undefined
    }
  }
  return undefined
}

export function toImageDataUri(image: ResolvedExportImage): string {
  const base64 = Buffer.from(image.bytes).toString('base64')
  return `data:${image.mimeType};base64,${base64}`
}
