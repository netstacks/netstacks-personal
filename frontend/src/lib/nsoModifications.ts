/**
 * NSO's `get-modifications` / dry-run output in the C-style CLI (`cli-c`),
 * made readable per device: the device commands as you would paste them, or
 * flat `set` / `delete` commands.
 *
 * Nothing here knows a vendor: the structure comes from cli-c's indentation,
 * and the device path is cleaned by the same rule the Set view of a device's
 * configuration uses (`normalizeSetPath`).
 */
import { normalizeSetPath } from './nsoSetStyle'

/** `closer` marks a `!` / `exit` line, kept so the device text pastes as NSO printed it. */
interface Node { text: string; children: Node[]; closer?: boolean }

export interface CliCDevice {
  name: string
  /** The device's own config lines (what sits under `config`). */
  nodes: Node[]
}

export interface CliCModifications {
  devices: CliCDevice[]
  /** Blocks that are not device config, e.g. stacked services' own data. */
  other: { title: string; text: string }[]
}

const indentOf = (line: string) => line.length - line.trimStart().length

/** Build a tree from indentation. A closer (`!`, `exit`) sits beside the block it ends. */
function parseTree(lines: string[]): Node[] {
  const root: Node = { text: '', children: [] }
  const stack: { indent: number; node: Node }[] = [{ indent: -1, node: root }]
  for (const raw of lines) {
    const text = raw.trim()
    if (text === '') continue
    const indent = indentOf(raw)
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop()
    const closer = text === '!' || text === 'exit'
    const node: Node = closer ? { text, children: [], closer } : { text, children: [] }
    stack[stack.length - 1].node.children.push(node)
    if (!closer) stack.push({ indent, node })
  }
  return root.children
}

/** Words of a CLI line; a quoted value stays one word, quotes included. */
export function cliWords(line: string): string[] {
  const out: string[] = []
  const re = /"(?:[^"\\]|\\.)*"|\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) out.push(m[0])
  return out
}

const unquote = (w: string) => (w.length > 1 && w.startsWith('"') && w.endsWith('"') ? w.slice(1, -1) : w)

export function parseCliCModifications(text: string): CliCModifications {
  const devices = new Map<string, CliCDevice>()
  const other: CliCModifications['other'] = []
  const lines = text.split(/\r?\n/)
  // Top-level blocks: a line at column 0 that is not a closer starts one.
  let start = -1
  const blocks: string[][] = []
  lines.forEach((l, i) => {
    if (l.trim() !== '' && indentOf(l) === 0 && l.trim() !== '!') {
      if (start >= 0) blocks.push(lines.slice(start, i))
      start = i
    }
  })
  if (start >= 0) blocks.push(lines.slice(start))

  for (const block of blocks) {
    while (block.length && block[block.length - 1].trim() === '') block.pop()
    const words = cliWords(block[0])
    if (words[0] === 'devices' && words[1] === 'device' && words.length === 3) {
      const name = unquote(words[2])
      const tree = parseTree(block.slice(1))
      const config = tree.filter(n => n.text === 'config').flatMap(n => n.children)
      if (!config.some(n => !n.closer)) continue
      const dev = devices.get(name) ?? { name, nodes: [] }
      dev.nodes.push(...config)
      devices.set(name, dev)
    } else {
      other.push({ title: block[0].trim(), text: block.join('\n') })
    }
  }
  return { devices: [...devices.values()], other }
}

/** The device path without NSO's wrapper and the NED's hidden root/keywords. */
function devicePath(device: string, words: string[]): string[] | null {
  return normalizeSetPath(['devices', 'device', device, 'config', ...words])
}

/** Device commands, indented as the device CLI shows them. */
export function cliCDeviceText(device: CliCDevice): string {
  const out: string[] = []
  const render = (node: Node, depth: number) => {
    out.push(`${' '.repeat(depth)}${node.text}`)
    node.children.forEach(c => render(c, depth + 1))
  }
  for (const node of device.nodes) {
    if (node.closer) { out.push(node.text); continue }
    const words = cliWords(node.text)
    const negate = words[0] === 'no'
    const path = devicePath(device.name, negate ? words.slice(1) : words)
    if (!path) {
      // The line is only the NED's root container: show what it holds.
      node.children.forEach(c => render(c, 0))
      continue
    }
    render({ ...node, text: `${negate ? 'no ' : ''}${path.join(' ')}` }, 0)
  }
  return out.join('\n')
}

/** Flat `set` / `delete` commands, one per leaf, with the full path. */
export function cliCDeviceToSet(device: CliCDevice): string[] {
  const out: string[] = []
  const emit = (verb: 'set' | 'delete', words: string[]) => {
    const open = words.indexOf('[')
    const values = open >= 0 ? words.slice(open + 1, words.lastIndexOf(']')) : null
    const base = open >= 0 ? words.slice(0, open) : words
    for (const w of values && values.length > 0 ? values.map(v => [...base, v]) : [base]) {
      const p = devicePath(device.name, w)
      if (p) out.push(`${verb} ${p.join(' ')}`)
    }
  }
  const walk = (node: Node, parent: string[]) => {
    if (node.closer) return
    const words = cliWords(node.text)
    if (words[0] === 'no') { emit('delete', [...parent, ...words.slice(1)]); return }
    if (!node.children.some(c => !c.closer)) { emit('set', [...parent, ...words]); return }
    node.children.forEach(c => walk(c, [...parent, ...words]))
  }
  device.nodes.forEach(n => walk(n, []))
  return out
}

interface SchemaLike { kind?: string; name?: string; is_action_input?: boolean; is_action_output?: boolean; children?: SchemaLike[]; cases?: SchemaLike[] }

/**
 * What a `get-modifications` action offers, read from its model: the output
 * formats (the output choice's cases, `case-<format>`) and whether it takes
 * `reverse`.
 */
export function modificationsOptions(action: SchemaLike): { formats: string[]; reverse: boolean } {
  const formats: string[] = []
  let reverse = false
  const walk = (n: SchemaLike) => {
    if (n.kind === 'choice' && n.is_action_output) {
      for (const c of n.cases ?? []) if (c.name?.startsWith('case-')) formats.push(c.name.slice('case-'.length))
    }
    if (n.kind === 'leaf' && n.name === 'reverse' && n.is_action_input) reverse = true
    for (const c of [...(n.children ?? []), ...(n.cases ?? [])]) walk(c)
  }
  walk(action)
  return { formats, reverse }
}

/** The output text: the local node's `data` and each LSA service's, in order. */
export function modificationsText(output: unknown): string {
  const parts: string[] = []
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return }
    if (!v || typeof v !== 'object') return
    for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
      if (k === 'data' && typeof child === 'string') { if (child.trim()) parts.push(child.replace(/\s+$/, '')) } else walk(child)
    }
  }
  walk(output)
  return parts.join('\n')
}
