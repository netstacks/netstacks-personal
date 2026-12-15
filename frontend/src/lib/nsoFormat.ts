import xmlFormatter from 'xml-formatter'

export type NsoTextLanguage = 'json' | 'xml' | 'plaintext'

/**
 * Pretty-print NSO output when it is JSON or XML; anything else (CLI text)
 * comes back unchanged. Apply it to string fields too: NSO often embeds XML
 * or JSON inside a JSON string (NETCONF dry-run "native", live-status output).
 */
export function formatNsoText(text: string): { text: string; language: NsoTextLanguage } {
  const t = text.trim()
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(t)
      if (parsed !== null && typeof parsed === 'object') return { text: JSON.stringify(parsed, null, 2), language: 'json' }
    } catch {
      // not JSON
    }
  }
  if (t.startsWith('<')) {
    try {
      // Unlike formatXml (which swallows errors), a throw means "not XML" here.
      return { text: xmlFormatter(t, { indentation: '  ', collapseContent: true, lineSeparator: '\n' }), language: 'xml' }
    } catch {
      // not XML
    }
  }
  return { text, language: 'plaintext' }
}

export interface NsoDryRunDevice { name: string; data: string }

/**
 * The per-device results of a dry-run: `{ 'dry-run-result': { native: { device: [{ name, data }] } } }`,
 * or the cli/xml variants (`{ cli: { 'local-node': { data } } }`). Null when the shape is not one of those.
 */
export function nsoDryRunDevices(data: unknown): NsoDryRunDevice[] | null {
  if (!data || typeof data !== 'object') return null
  const root = Object.entries(data as Record<string, unknown>).find(([k]) => /(^|:)dry-run-result$/.test(k))?.[1]
  if (!root || typeof root !== 'object') return null
  const out: NsoDryRunDevice[] = []
  const walk = (v: unknown, fallback: string) => {
    if (Array.isArray(v)) { v.forEach(i => walk(i, fallback)); return }
    if (!v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    if (typeof o.data === 'string') {
      if (o.data.trim() !== '') out.push({ name: typeof o.name === 'string' ? o.name : fallback, data: o.data })
      return
    }
    for (const [k, child] of Object.entries(o)) walk(child, k === 'local-node' ? 'NSO' : k === 'device' ? fallback : k)
  }
  walk(root, 'NSO')
  return out.length > 0 ? out : null
}
