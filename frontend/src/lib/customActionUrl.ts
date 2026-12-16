// "Open URL" custom actions: a URL template filled from the detected value and,
// optionally, from what the hover enrichment found for it.
//
//   {value}              the detected text (URL-encoded)
//   {<source>.<path>}    a field of that enrichment source's result for the
//                        value, e.g. {netbox_ip.display_url} or {netbox_ip.id}
//
// A placeholder that is the whole template is inserted as-is (a link the
// lookup returned); anywhere else it is URL-encoded.

import { getErrorMessage } from '../api/errors'

export interface UrlLookupRef { source: string; path: string }

/** Looks a value up in one enrichment source; null when it found nothing. */
export type EnrichLookup = (source: string, token: string) => Promise<unknown>

const PLACEHOLDER = /\{([A-Za-z0-9_-]+)\.([A-Za-z0-9_.-]+)\}/g

export function urlTemplateLookups(template: string): UrlLookupRef[] {
  const seen = new Set<string>()
  const out: UrlLookupRef[] = []
  for (const m of template.matchAll(PLACEHOLDER)) {
    const key = `${m[1]}.${m[2]}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ source: m[1], path: m[2] })
  }
  return out
}

function walk(obj: unknown, path: string): unknown {
  let cur = obj
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

/** The field from a source result: the full object the source fetched
 *  (`_raw`) first, then the fields it picked. */
function fieldOf(result: unknown, path: string): unknown {
  const raw = result && typeof result === 'object' ? (result as Record<string, unknown>)._raw : undefined
  const fromRaw = raw !== undefined ? walk(raw, path) : undefined
  if (fromRaw !== undefined && fromRaw !== null) return fromRaw
  const picked = result && typeof result === 'object' ? (result as Record<string, unknown>)[path] : undefined
  return picked !== undefined && picked !== null ? picked : walk(result, path)
}

const isHttp = (url: string) => /^https?:\/\//i.test(url.trim())

export async function resolveActionUrl(
  template: string,
  value: string,
  lookup: EnrichLookup,
): Promise<{ url: string } | { error: string }> {
  const values = new Map<string, string>()
  const results = new Map<string, unknown>()
  for (const { source, path } of urlTemplateLookups(template)) {
    if (!results.has(source)) {
      try {
        results.set(source, await lookup(source, value))
      } catch (e) {
        return { error: `${source} lookup failed: ${getErrorMessage(e, 'unknown error')}` }
      }
    }
    const result = results.get(source)
    if (result === null || result === undefined) return { error: `${source} found nothing for ${value}` }
    const v = fieldOf(result, path)
    if (v === undefined || v === null || typeof v === 'object') return { error: `${source} has no "${path}" for ${value}` }
    values.set(`${source}.${path}`, String(v))
  }

  const whole = template.trim().match(/^\{([A-Za-z0-9_-]+\.[A-Za-z0-9_.-]+)\}$/)
  const url = whole
    ? values.get(whole[1])!
    : template
      .replace(PLACEHOLDER, (_m, s: string, p: string) => encodeURIComponent(values.get(`${s}.${p}`)!))
      .replace(/\{value\}/g, encodeURIComponent(value))
  if (!isHttp(url)) return { error: 'Only http(s) links can be opened' }
  return { url: url.trim() }
}
