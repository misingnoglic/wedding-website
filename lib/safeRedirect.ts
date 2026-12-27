const BASE = 'http://internal.invalid'

/**
 * Returns `target` as a path on this site, or `fallback` if it could lead anywhere else.
 * A leading "/" isn't enough: browsers read "//evil.com" and "/\evil.com" as other hosts.
 */
export function safeRedirectPath(target: unknown, fallback: string): string {
  if (typeof target !== 'string' || !target.startsWith('/')) return fallback
  try {
    const url = new URL(target, BASE)
    if (url.origin !== BASE) return fallback
    const path = url.pathname + url.search + url.hash
    // Normalizing can itself produce "//host", e.g. from "/.//host"
    return path.startsWith('//') ? fallback : path
  } catch {
    return fallback
  }
}
