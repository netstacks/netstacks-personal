/**
 * A pasted JSON or XML payload turned into one RESTCONF edit, the way NSO's
 * `load merge` / `load replace` would apply it: Merge is PATCH, Replace is
 * PUT and Create is POST, all run as dry-run first by the caller.
 */
import type { NsoRestconfRequest } from '../api/nso'

export type NsoPayloadFormat = 'json' | 'xml'
export type NsoTransactionOperation = 'merge' | 'replace' | 'create'

export const TRANSACTION_METHOD: Record<NsoTransactionOperation, 'PATCH' | 'PUT' | 'POST'> = {
  merge: 'PATCH',
  replace: 'PUT',
  create: 'POST',
}

const RESTCONF_DATA_NS = 'urn:ietf:params:xml:ns:yang:ietf-restconf'
/** The root NSO's `show running-config | display xml` and `load` files use. */
const NSO_CONFIG_NS = 'http://tail-f.com/ns/config/1.0'

export function detectPayloadFormat(text: string): NsoPayloadFormat | null {
  const c = text.trimStart()[0]
  return c === '{' ? 'json' : c === '<' ? 'xml' : null
}

export type PreparedTransaction =
  | { ok: true; request: NsoRestconfRequest }
  | { ok: false; error: string }

export function prepareTransaction(input: { text: string; operation: NsoTransactionOperation; path: string; format?: NsoPayloadFormat }): PreparedTransaction {
  const text = input.text.trim()
  if (!text) return { ok: false, error: 'Paste a JSON or XML payload.' }
  const path = input.path.trim() || '/data'
  if (path !== '/data' && !path.startsWith('/data/')) return { ok: false, error: 'The target path must be /data or a path under it.' }
  if (input.operation === 'replace' && /^\/data\/?$/.test(path)) {
    return { ok: false, error: 'Replace at /data would swap the whole NSO configuration for this payload. Set the target path to the node you are replacing, or use Merge.' }
  }
  const method = TRANSACTION_METHOD[input.operation]
  const format = input.format ?? detectPayloadFormat(text)
  if (format === 'json') {
    let body: unknown
    try {
      body = JSON.parse(text)
    } catch (e) {
      return { ok: false, error: `The payload is not valid JSON: ${(e as Error).message}` }
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'The JSON payload must be an object.' }
    return { ok: true, request: { method, path, body } }
  }
  if (format === 'xml') {
    const xml = restconfXml(text)
    return 'error' in xml ? { ok: false, error: xml.error } : { ok: true, request: { method, path, body_xml: xml.body } }
  }
  return { ok: false, error: 'The payload must be JSON (starting with {) or XML (starting with <).' }
}

/** One-root XML as RESTCONF takes it; NSO's `<config>` root and several roots become `<data>`. */
function restconfXml(text: string): { body: string } | { error: string } {
  const body = text.replace(/^<\?xml[^>]*\?>\s*/, '')
  const doc = new DOMParser().parseFromString(`<wrap>${body}</wrap>`, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return { error: 'The payload is not valid XML. Check that every element is closed.' }
  }
  const roots = Array.from(doc.documentElement.children)
  if (roots.length === 0) return { error: 'The XML payload has no elements.' }
  if (roots.length === 1) {
    const root = roots[0]
    if (root.localName === 'config' && root.namespaceURI === NSO_CONFIG_NS) {
      const inner = body.replace(/^<config\b[^>]*>/, '').replace(/<\/config>\s*$/, '')
      return { body: `<data xmlns="${RESTCONF_DATA_NS}">${inner}</data>` }
    }
    return { body }
  }
  return { body: `<data xmlns="${RESTCONF_DATA_NS}">${body}</data>` }
}
