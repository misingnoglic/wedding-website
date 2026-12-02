'use client'

import { zipSync } from 'fflate'

export interface ZipItem {
  filename: string
  url: string
}

// Builds a store-only (level 0) .zip from signed R2 URLs directly in the browser.
// Callers cap each batch at <= 50 photos so iPhone Safari stays well under its RAM budget
// and downloads incur zero Vercel egress.
export async function downloadR2BatchAsZip(
  items: ZipItem[],
  zipFilename: string,
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const entries: Record<string, [Uint8Array, { level: 0 }]> = {}
  const usedNames = new Set<string>()
  let done = 0

  for (const item of items) {
    try {
      const res = await fetch(item.url)
      if (!res.ok) continue
      const bytes = new Uint8Array(await res.arrayBuffer())
      let name = item.filename || `photo-${done + 1}.jpg`
      if (usedNames.has(name)) {
        const dot = name.lastIndexOf('.')
        const base = dot > 0 ? name.slice(0, dot) : name
        const ext = dot > 0 ? name.slice(dot) : '.jpg'
        name = `${base}-${done + 1}${ext}`
      }
      usedNames.add(name)
      entries[name] = [bytes, { level: 0 }]
    } catch {
      // Skip individual failed fetches instead of aborting the whole zip
    }
    done++
    onProgress?.(done, items.length)
  }

  const zipped = zipSync(entries)
  const blob = new Blob([zipped.buffer as ArrayBuffer], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = zipFilename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
}
