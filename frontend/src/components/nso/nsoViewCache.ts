/**
 * What the NSO views last read from each server, so a remounted view (tab
 * moved, app layout change) shows it at once instead of starting empty.
 * The workspace's Refresh clears a server's entries; the views refetch.
 */
const cache = new Map<string, unknown>()
const key = (sourceId: string, what: string) => `${sourceId}\n${what}`

export function readNsoView<T>(sourceId: string, what: string): T | undefined {
  return cache.get(key(sourceId, what)) as T | undefined
}

export function writeNsoView<T>(sourceId: string, what: string, value: T): void {
  cache.set(key(sourceId, what), value)
}

/** Forget one server's views, or all of them. */
export function clearNsoViewCache(sourceId?: string): void {
  if (sourceId === undefined) { cache.clear(); return }
  for (const k of [...cache.keys()]) if (k.startsWith(`${sourceId}\n`)) cache.delete(k)
}
