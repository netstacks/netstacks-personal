/**
 * Model-driven help for fields that point at other NSO data. Nothing here
 * knows about particular paths: a leafref names an entry, and a list with one
 * key and one value leaf is a name/value list that can be filled from the
 * `$VARIABLES` the referenced entry's configuration uses (how NSO device,
 * compliance and service templates take parameters).
 */
import { keypathWithKeys, type NsoField } from './nsoSchema'

/** For a list of exactly one key leaf and one other leaf: their names. */
export function pairListOf(field: NsoField): { key: string; value: string } | null {
  if (field.kind !== 'list' || field.keys?.length !== 1) return null
  const kids = field.children ?? []
  if (kids.length !== 2 || kids.some(c => c.kind !== 'leaf')) return null
  const key = kids.find(c => c.name === field.keys![0])
  const value = kids.find(c => c !== key)
  return key && value ? { key: key.name, value: value.name } : null
}

/** The list entry a leafref value names: target `/a/list/key` + `v` → `/a/list{v}`. */
export function referencedEntry(target: string, value: string): string {
  const list = target.replace(/\/[^/]+$/, '')
  return keypathWithKeys(list, [value])
}

/** Variables NSO's template engine binds by itself, so nobody needs to supply them. */
const BOUND_BY_NSO = new Set(['DEVICE', 'TEMPLATE_NAME'])

/** The `$NAME` variables used in a configuration, once each, in order of first use. */
export function configVariables(config: string): string[] {
  const out: string[] = []
  for (const m of config.matchAll(/\$([A-Za-z_][A-Za-z0-9_.-]*)/g)) {
    const name = m[1].replace(/[.-]+$/, '')
    if (!BOUND_BY_NSO.has(name) && !out.includes(name)) out.push(name)
  }
  return out
}
