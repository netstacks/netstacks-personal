/**
 * NSO's `show_config` CLI output (the curly-brace "J-style" CLI, the same for
 * every NED) as flat `set` commands — one line per leaf with its full path,
 * like Junos `show configuration | display set`.
 *
 * The NSO wrapper (`devices device <name> config`) is removed, and so is the
 * Junos NED's `configuration` root and the list keywords Junos does not show,
 * so Junos devices read as native `display set` output. Leaf-lists
 * (`[ a b ]`) become one line per value; quoted values are kept as written.
 */

type Token = { kind: 'word'; text: string } | { kind: 'punct'; text: '{' | '}' | ';' | '[' | ']' }

function tokenize(input: string): Token[] {
  const out: Token[] = []
  let i = 0
  while (i < input.length) {
    const c = input[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue }
    if (c === '/' && input[i + 1] === '*') {
      const end = input.indexOf('*/', i + 2)
      i = end < 0 ? input.length : end + 2
      continue
    }
    if (c === '{' || c === '}' || c === ';' || c === '[' || c === ']') { out.push({ kind: 'punct', text: c }); i++; continue }
    if (c === '"') {
      let j = i + 1
      while (j < input.length && input[j] !== '"') j += input[j] === '\\' ? 2 : 1
      out.push({ kind: 'word', text: input.slice(i, j + 1) })
      i = j + 1
      continue
    }
    let j = i
    while (j < input.length && !' \t\n\r{};[]"'.includes(input[j])) j++
    out.push({ kind: 'word', text: input.slice(i, j) })
    i = j
  }
  return out
}

/** Path without NSO's wrapper; null when nothing of the device's own config is left. */
export function normalizeSetPath(path: string[]): string[] | null { return strip(path) }

function strip(path: string[]): string[] | null {
  let p = path
  if (p[0] === 'devices' && p[1] === 'device') {
    if (p.length <= 4 || p[3] !== 'config') return null
    p = p.slice(4)
  }
  if (p[0] === 'configuration') {
    if (p.length === 1) return null
    p = junosNative(p.slice(1))
  }
  return p.length > 0 ? p : null
}

/**
 * The Junos NED models some lists with an element keyword Junos itself never
 * shows (`interfaces interface ae1` is `interfaces ae1` on the box).
 */
const JUNOS_HIDDEN: Record<string, string> = {
  interfaces: 'interface',
  'routing-instances': 'instance',
  vlans: 'vlan',
  'bridge-domains': 'domain',
}
function junosNative(path: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < path.length; i++) {
    const prev = path[i - 1]
    if (prev !== undefined && JUNOS_HIDDEN[prev] === path[i]) continue
    if (path[i] === 'prefix-list-item' && path[i - 2] === 'prefix-list') continue
    out.push(path[i])
  }
  return out
}

export function nsoConfigToSet(cli: string): string {
  return nsoConfigToSetPaths(cli).map(p => `set ${p.join(' ')}`).join('\n')
}

/** The Set view as path arrays, one per line (tokens as written, quotes kept). */
export function nsoConfigToSetPaths(cli: string): string[][] {
  const tokens = tokenize(cli)
  const lines: string[][] = []
  const stack: { path: string[]; children: number }[] = []
  let words: string[] = []
  let listValues: string[] | null = null

  const parentPath = () => (stack.length ? stack[stack.length - 1].path : [])
  const emit = (path: string[]) => {
    const p = strip(path)
    if (p) lines.push(p)
    if (stack.length) stack[stack.length - 1].children++
  }

  for (const t of tokens) {
    if (t.kind === 'word') {
      if (listValues) listValues.push(t.text)
      else words.push(t.text)
      continue
    }
    switch (t.text) {
      case '[': listValues = []; break
      case ']': break
      case ';': {
        const base = [...parentPath(), ...words]
        if (listValues && listValues.length > 0) for (const v of listValues) emit([...base, v])
        else if (words.length > 0) emit(base)
        words = []
        listValues = null
        break
      }
      case '{':
        if (stack.length) stack[stack.length - 1].children++
        stack.push({ path: [...parentPath(), ...words], children: 0 })
        words = []
        break
      case '}': {
        const block = stack.pop()
        // An empty container is still configuration (presence, e.g. `ssh { }`).
        if (block && block.children === 0) {
          const p = strip(block.path)
          if (p) lines.push(p)
        }
        words = []
        break
      }
    }
  }
  return lines
}
