import { tableMarkdown, tableText, type Table } from './table'
import { copyMind, mindMarkdown, mindText, newMind, type MindMap } from './mindmap'

// The notebook: a page for each day plus free pages, each written as a list of blocks, like Notion.

export type BlockType =
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'number'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'page'
  | 'table'
  | 'mindmap'

export type Block = {
  id: string
  type: BlockType
  text: string
  checked?: boolean
  /** How far the block is tucked in under the one above, 0 to MAX_INDENT. */
  indent?: number
  /** A toggle shows what is tucked in under it only while open. */
  open?: boolean
  /** A page block links to this page. */
  ref?: string
  /** A to-do that is also a task in the planner. */
  task?: string
  /** A table block's columns and rows. */
  table?: Table
  /** A mind map block's ideas. */
  mind?: MindMap
}

export type Page = {
  blocks: Block[]
  updatedAt: number
  /** Free pages only: their name, emoji and the page they sit inside. */
  title?: string
  icon?: string
  parent?: string
  /** When a free page was made; pages are listed in this order. */
  created?: number
  /** A colour across the top of a free page, from COVERS. */
  cover?: string
  /** Shown under Favourites in the sidebar. */
  fav?: boolean
  /** When the page was put in the trash. */
  trashed?: number
  /** Deleted for good; kept as a marker so other devices delete it too. */
  gone?: boolean
}

/** Every page, keyed by day ("2026-12-05") for day pages and by "p-…" for free pages. */
export type Journal = Record<string, Page>

export const MAX_INDENT = 4

export const BLOCK_TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: 'text', label: 'Text', hint: '' },
  { type: 'h1', label: 'Heading 1', hint: '#' },
  { type: 'h2', label: 'Heading 2', hint: '##' },
  { type: 'h3', label: 'Heading 3', hint: '###' },
  { type: 'bullet', label: 'Bulleted list', hint: '-' },
  { type: 'number', label: 'Numbered list', hint: '1.' },
  { type: 'todo', label: 'To-do', hint: '[]' },
  { type: 'toggle', label: 'Toggle', hint: '>' },
  { type: 'quote', label: 'Quote', hint: '"' },
  { type: 'callout', label: 'Callout', hint: '!' },
  { type: 'code', label: 'Code', hint: '```' },
  { type: 'divider', label: 'Divider', hint: '---' },
  { type: 'table', label: 'Table', hint: '' },
  { type: 'mindmap', label: 'Mind map', hint: '' },
  { type: 'page', label: 'Page', hint: '' },
]

export const newId = () => Math.random().toString(36).slice(2, 10)

export const block = (type: BlockType = 'text', text = '', indent = 0): Block => {
  const b: Block = { id: newId(), type, text }
  if (type === 'todo') b.checked = false
  if (type === 'toggle') b.open = true
  if (type === 'mindmap') b.mind = newMind()
  if (indent) b.indent = indent
  return b
}

export const isDayKey = (key: string) => /^\d{4}-\d{2}-\d{2}$/.test(key)
export const newPageKey = () => `p-${newId()}`
/** Free pages the person made, as opposed to days and saved templates. */
export const isPageKey = (key: string) => key.startsWith('p-')
/** Where the person's own day template is kept. */
export const DAY_TEMPLATE = 't-day'

/** A page with nothing written on it counts as no page. */
export const isEmpty = (blocks: Block[]) => blocks.every((b) => !b.text.trim() && b.type !== 'divider' && b.type !== 'page' && b.type !== 'table' && b.type !== 'mindmap')

/** Typing one of these at the start of a block turns it into that kind of block. */
const SHORTCUTS: [string, BlockType][] = [
  ['### ', 'h3'],
  ['## ', 'h2'],
  ['# ', 'h1'],
  ['- ', 'bullet'],
  ['* ', 'bullet'],
  ['1. ', 'number'],
  ['[] ', 'todo'],
  ['[ ] ', 'todo'],
  ['> ', 'toggle'],
  ['" ', 'quote'],
  ['! ', 'callout'],
  ['```', 'code'],
  ['---', 'divider'],
]

/** If `text` starts with a shortcut, the block type it asks for and the text after it. */
export function readShortcut(text: string): { type: BlockType; text: string } | null {
  for (const [mark, type] of SHORTCUTS) if (text.startsWith(mark)) return { type, text: type === 'divider' ? '' : text.slice(mark.length) }
  return null
}

const indentOf = (b: Block) => b.indent ?? 0

export function setType(blocks: Block[], id: string, type: BlockType): Block[] {
  return blocks.map((b) => {
    if (b.id !== id) return b
    const { checked: _c, open: _o, table: _t, mind: _m, ...rest } = b
    const out: Block = { ...rest, type }
    if (type === 'todo') out.checked = false
    if (type === 'toggle') out.open = true
    if (type === 'divider') out.text = ''
    return out
  })
}

export const setText = (blocks: Block[], id: string, text: string) => blocks.map((b) => (b.id === id ? { ...b, text } : b))

export const toggle = (blocks: Block[], id: string) => blocks.map((b) => (b.id === id ? { ...b, checked: !b.checked } : b))

export const flip = (blocks: Block[], id: string) => blocks.map((b) => (b.id === id ? { ...b, open: !b.open } : b))

/** The block, and every block tucked in under it, as [start, end) indexes. */
export function family(blocks: Block[], id: string): [number, number] {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return [-1, -1]
  let j = i + 1
  while (j < blocks.length && indentOf(blocks[j]) > indentOf(blocks[i])) j++
  return [i, j]
}

/** Tuck a block (and what is under it) in one step, or out with `step` -1. */
export function indent(blocks: Block[], id: string, step: 1 | -1): Block[] {
  const [i, j] = family(blocks, id)
  if (i < 0) return blocks
  const now = indentOf(blocks[i])
  // A block can sit at most one step deeper than the block above it.
  const most = i === 0 ? 0 : Math.min(MAX_INDENT, indentOf(blocks[i - 1]) + 1)
  const next = Math.max(0, Math.min(most, now + step))
  const d = next - now
  if (!d) return blocks
  return blocks.map((b, k) => {
    if (k < i || k >= j) return b
    const v = Math.max(0, Math.min(MAX_INDENT, indentOf(b) + d))
    const { indent: _, ...rest } = b
    return v ? { ...rest, indent: v } : rest
  })
}

/** Blocks shown on the page: what sits inside a closed toggle is hidden. */
export function visible(blocks: Block[]): Block[] {
  const out: Block[] = []
  let hideDeeperThan = Infinity
  for (const b of blocks) {
    const n = indentOf(b)
    if (n > hideDeeperThan) continue
    hideDeeperThan = Infinity
    out.push(b)
    if (b.type === 'toggle' && !b.open) hideDeeperThan = n
  }
  return out
}

/** The number a numbered-list item shows: it counts on from the item above at the same depth. */
export function numberOf(blocks: Block[], id: string): number {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return 1
  const n = indentOf(blocks[i])
  let count = 1
  for (let k = i - 1; k >= 0; k--) {
    const b = blocks[k]
    if (indentOf(b) > n) continue
    if (indentOf(b) < n || b.type !== 'number') break
    count++
  }
  return count
}

/** Move a block and what sits under it so that it lands before the block now at `to` (or at the end). */
export function moveTo(blocks: Block[], id: string, to: number): Block[] {
  const [i, j] = family(blocks, id)
  if (i < 0 || (to >= i && to <= j)) return blocks
  const moved = blocks.slice(i, j)
  const rest = [...blocks.slice(0, i), ...blocks.slice(j)]
  const at = to > i ? to - moved.length : to
  // Keep the moved blocks no deeper than their new neighbour above allows.
  const room = at === 0 ? 0 : indentOf(rest[at - 1]) + 1
  const d = Math.min(0, room - indentOf(moved[0]))
  const fixed = d
    ? moved.map((b) => {
        const v = Math.max(0, indentOf(b) + d)
        const { indent: _, ...r } = b
        return v ? { ...r, indent: v } : r
      })
    : moved
  return [...rest.slice(0, at), ...fixed, ...rest.slice(at)]
}

/** Move a block one step up or down past its neighbour. */
export function nudge(blocks: Block[], id: string, step: 1 | -1): Block[] {
  const [i, j] = family(blocks, id)
  if (i < 0) return blocks
  if (step < 0) {
    if (i === 0) return blocks
    // Jump over the whole neighbour above, with what sits under it.
    let k = i - 1
    while (k > 0 && indentOf(blocks[k]) > indentOf(blocks[i])) k--
    return moveTo(blocks, id, k)
  }
  if (j >= blocks.length) return blocks
  const [, after] = family(blocks, blocks[j].id)
  return moveTo(blocks, id, after)
}

/** A copy of the block and what sits under it, placed right after. */
/** A copy of a block with a new id; a mind map gets new ids for its ideas too. */
export const fresh = (b: Block): Block => ({ ...b, id: newId(), ...(b.mind ? { mind: copyMind(b.mind) } : {}) })

export function duplicate(blocks: Block[], id: string): { blocks: Block[]; focus: string } {
  const [i, j] = family(blocks, id)
  if (i < 0) return { blocks, focus: id }
  const copies = blocks.slice(i, j).map(fresh)
  return { blocks: [...blocks.slice(0, j), ...copies, ...blocks.slice(j)], focus: copies[0].id }
}

/** Take a block out; what sat under it moves up a step. */
export function remove(blocks: Block[], id: string): Block[] {
  const [i, j] = family(blocks, id)
  if (i < 0) return blocks
  const under = blocks.slice(i + 1, j).map((b) => {
    const v = Math.max(0, indentOf(b) - 1)
    const { indent: _, ...r } = b
    return v ? { ...r, indent: v } : r
  })
  return [...blocks.slice(0, i), ...under, ...blocks.slice(j)]
}

const CARRY: BlockType[] = ['bullet', 'number', 'todo']
const ENDS_ON_EMPTY: BlockType[] = ['bullet', 'number', 'todo', 'quote', 'toggle', 'callout']

/**
 * Enter at `at` characters into a block. Lists and checkboxes carry on; an empty list item
 * steps out a level, then turns back into text, the way Notion ends a list.
 * Returns the blocks and the block to focus.
 */
export function split(blocks: Block[], id: string, at: number): { blocks: Block[]; focus: string } {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return { blocks, focus: id }
  const b = blocks[i]
  if (!b.text && ENDS_ON_EMPTY.includes(b.type)) {
    if (indentOf(b) > 0 && b.type !== 'toggle') return { blocks: indent(blocks, id, -1), focus: id }
    return { blocks: setType(blocks, id, 'text'), focus: id }
  }
  // Enter on an open toggle starts the first line inside it.
  const inside = b.type === 'toggle' && b.open
  const carry = CARRY.includes(b.type) ? b.type : 'text'
  const next = block(carry, b.text.slice(at), Math.min(MAX_INDENT, indentOf(b) + (inside ? 1 : 0)))
  const out = [...blocks]
  out.splice(i, 1, { ...b, text: b.text.slice(0, at) }, next)
  return { blocks: out, focus: next.id }
}

/**
 * Backspace at the very start of a block. A styled block becomes plain text first, then a tucked-in
 * block steps out, then plain text joins the block above. Returns where the cursor goes, or null.
 */
export function joinUp(blocks: Block[], id: string): { blocks: Block[]; focus: string; caret: number } | null {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return null
  const b = blocks[i]
  if (b.type !== 'text') return { blocks: setType(blocks, id, 'text'), focus: id, caret: 0 }
  if (indentOf(b) > 0) return { blocks: indent(blocks, id, -1), focus: id, caret: 0 }
  if (i === 0) return null
  // Join the nearest block above that holds text; a divider or page link above is simply removed.
  const prev = blocks[i - 1]
  // A table above is never removed by Backspace; its block menu deletes it.
  if (prev.type === 'table' || prev.type === 'mindmap') return null
  const out = [...blocks]
  if (prev.type === 'divider' || prev.type === 'page') {
    out.splice(i - 1, 1)
    return { blocks: out, focus: id, caret: 0 }
  }
  out.splice(i - 1, 2, { ...prev, text: prev.text + b.text })
  return { blocks: out, focus: prev.id, caret: prev.text.length }
}

/** Keep the newer of two copies of each page. */
export function mergeJournals(a: Journal, b: Journal): Journal {
  const out: Journal = { ...a }
  for (const [day, page] of Object.entries(b)) if (!out[day] || page.updatedAt > out[day].updatedAt) out[day] = page
  return out
}

/** The pages that differ between what was synced and what is here now. */
export const changedDays = (before: Journal, now: Journal) => Object.keys(now).filter((d) => before[d]?.updatedAt !== now[d].updatedAt)

// ---------- free pages ----------

const live = (p: Page | undefined) => !!p && !p.gone && !p.trashed

export const titleOf = (j: Journal, key: string) => {
  if (isDayKey(key)) return longDay(key)
  return j[key]?.title?.trim() || 'Untitled'
}

export const longDay = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** Free pages directly inside `parent` (top level when undefined), oldest first. */
export function childPages(j: Journal, parent?: string): string[] {
  return Object.keys(j)
    .filter((k) => {
      if (!isPageKey(k) || !live(j[k])) return false
      const p = j[k].parent
      // A page whose parent is missing or is a day shows at the top level.
      if (parent === undefined) return !p || isDayKey(p) || !live(j[p])
      return p === parent
    })
    .sort((a, b) => (j[a].created ?? 0) - (j[b].created ?? 0) || a.localeCompare(b))
}

/** The pages from the top down to `key`, for the path shown above a page. */
export function pathTo(j: Journal, key: string): string[] {
  const out: string[] = []
  let k: string | undefined = key
  while (k && j[k] && !out.includes(k) && out.length < 20) {
    out.unshift(k)
    k = j[k].parent
  }
  return out
}

/** A page and every page inside it. */
export function subtree(j: Journal, key: string): string[] {
  const out = [key]
  for (let n = 0; n < out.length; n++)
    for (const [k, p] of Object.entries(j)) if (p.parent === out[n] && !out.includes(k) && !p.gone) out.push(k)
  return out
}

export function newPage(parent?: string, title = ''): { key: string; page: Page } {
  const now = Date.now()
  const page: Page = { blocks: [block()], updatedAt: now, created: now, title }
  if (parent) page.parent = parent
  return { key: newPageKey(), page }
}

/** Put a page, and the pages inside it, in the trash. */
export function trash(j: Journal, key: string, now = Date.now()): Journal {
  const out = { ...j }
  for (const k of subtree(j, key)) if (out[k] && !out[k].trashed) out[k] = { ...out[k], trashed: now, updatedAt: now }
  return out
}

export function restore(j: Journal, key: string, now = Date.now()): Journal {
  const out = { ...j }
  const when = j[key]?.trashed
  for (const k of subtree(j, key)) {
    if (!out[k] || out[k].trashed !== when) continue
    const { trashed: _, ...rest } = out[k]
    out[k] = { ...rest, updatedAt: now }
  }
  // A page whose parent is gone comes back at the top level.
  const p = out[key]?.parent
  if (p && !live(out[p])) {
    const { parent: _, ...rest } = out[key]
    out[key] = rest
  }
  return out
}

/** Delete for good. A small marker stays so that other devices delete it too. */
export function forget(j: Journal, key: string, now = Date.now()): Journal {
  const out = { ...j }
  for (const k of subtree(j, key)) if (out[k]?.trashed) out[k] = { blocks: [], updatedAt: now, gone: true }
  return out
}

/** Trashed pages, newest first; pages trashed along with their parent are listed under it, not here. */
export const trashed = (j: Journal) =>
  Object.keys(j)
    .filter((k) => !j[k].gone && j[k].trashed && !(j[k].parent && j[j[k].parent!]?.trashed === j[k].trashed))
    .sort((a, b) => j[b].trashed! - j[a].trashed!)

// ---------- search ----------

export type Hit = { key: string; title: string; snippet: string; day: boolean }

/** Pages whose title or writing contains every word of `query`, best first. */
export function search(j: Journal, query: string, limit = 30): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const keys = Object.keys(j).filter((k) => live(j[k]) && (isPageKey(k) || (isDayKey(k) && !isEmpty(j[k].blocks))))
  if (!words.length)
    return keys
      .sort((a, b) => j[b].updatedAt - j[a].updatedAt)
      .slice(0, limit)
      .map((key) => ({ key, title: titleOf(j, key), snippet: firstLine(j[key]), day: isDayKey(key) }))
  const hits: (Hit & { score: number })[] = []
  for (const key of keys) {
    const title = titleOf(j, key)
    const lines = j[key].blocks.map((b) => (b.table ? tableText(b.table) : b.mind ? mindText(b.mind) : b.text)).filter(Boolean)
    const all = `${title}\n${lines.join('\n')}`.toLowerCase()
    if (!words.every((w) => all.includes(w))) continue
    const inTitle = words.filter((w) => title.toLowerCase().includes(w)).length
    const line = lines.find((l) => words.some((w) => l.toLowerCase().includes(w))) ?? lines[0] ?? ''
    hits.push({ key, title, snippet: around(line, words[0]), day: isDayKey(key), score: inTitle * 10 + j[key].updatedAt / 1e13 })
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ score: _, ...h }) => h)
}

const firstLine = (p: Page) => p.blocks.find((b) => b.text.trim())?.text.slice(0, 90) ?? ''

function around(line: string, word: string) {
  const at = line.toLowerCase().indexOf(word)
  if (at < 40) return line.slice(0, 90)
  return `…${line.slice(at - 30, at + 60)}`
}

// ---------- markdown ----------

/** The page as Markdown, for copying out or saving as a file. */
export function toMarkdown(j: Journal, key: string): string {
  const p = j[key]
  if (!p) return ''
  const out: string[] = [`# ${p.icon ? `${p.icon} ` : ''}${titleOf(j, key)}`, '']
  p.blocks.forEach((b) => {
    const pad = '  '.repeat(indentOf(b))
    const line = (() => {
      switch (b.type) {
        case 'h1':
          return `## ${b.text}`
        case 'h2':
          return `### ${b.text}`
        case 'h3':
          return `#### ${b.text}`
        case 'bullet':
        case 'toggle':
          return `- ${b.text}`
        case 'number':
          return `${numberOf(p.blocks, b.id)}. ${b.text}`
        case 'todo':
          return `- [${b.checked ? 'x' : ' '}] ${b.text}`
        case 'quote':
          return `> ${b.text}`
        case 'callout':
          return `> 💡 ${b.text}`
        case 'code':
          return `\`\`\`\n${b.text}\n\`\`\``
        case 'divider':
          return '---'
        case 'page':
          return `📄 ${b.ref ? titleOf(j, b.ref) : b.text}`
        case 'table':
          return b.table ? tableMarkdown(b.table) : ''
        case 'mindmap':
          return b.mind ? mindMarkdown(b.mind) : ''
        default:
          return b.text
      }
    })()
    out.push(pad + line)
  })
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

// ---------- links between pages ----------

/** A link to a page inside a line is written as a Markdown link to "page:<key>". */
export const pageLink = (j: Journal, key: string) => `[${titleOf(j, key).replace(/[[\]]/g, '')}](page:${key})`

/** Pages and days that link to `key`, by a page block or a link in a line. */
export function backlinks(j: Journal, key: string): string[] {
  const mark = isDayKey(key) ? `(day:${key})` : `(page:${key})`
  return Object.keys(j)
    .filter((k) => k !== key && live(j[k]) && (isPageKey(k) || isDayKey(k)))
    .filter((k) => j[k].blocks.some((b) => b.ref === key || b.text.includes(mark)))
    .sort((a, b) => j[b].updatedAt - j[a].updatedAt)
}

/** Free pages whose title starts with or contains `query`, for the [[ picker. */
export function findPages(j: Journal, query: string, limit = 6): string[] {
  const q = query.trim().toLowerCase()
  return Object.keys(j)
    .filter((k) => isPageKey(k) && live(j[k]))
    .map((k) => ({ k, t: titleOf(j, k).toLowerCase() }))
    .filter(({ t }) => !q || t.includes(q))
    .sort((a, b) => Number(b.t.startsWith(q)) - Number(a.t.startsWith(q)) || j[b.k].updatedAt - j[a.k].updatedAt)
    .slice(0, limit)
    .map(({ k }) => k)
}

// ---------- looking back ----------

const shift = (day: string, months: number) => {
  const d = new Date(`${day}T00:00`)
  const want = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  // A day that the month does not have (31 February) has nothing to show.
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  if (want > last) return null
  d.setDate(want)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const b0 = (p: Page) => p.blocks.find((b) => b.ref)?.ref

/** Written day pages from the same date a month, six months and years ago. */
export function onThisDay(j: Journal, day: string): { key: string; label: string; line: string }[] {
  const out: { key: string; label: string; line: string }[] = []
  const look = (months: number, label: string) => {
    const k = shift(day, -months)
    const p = k && j[k]
    if (k && p && !isEmpty(p.blocks)) out.push({ key: k, label, line: p.blocks.find((b) => b.text.trim())?.text ?? (b0(p) ? `📄 ${titleOf(j, b0(p)!)}` : '') })
  }
  look(1, 'A month ago')
  look(6, 'Six months ago')
  for (let y = 1; y <= 5; y++) look(12 * y, y === 1 ? 'A year ago' : `${y} years ago`)
  return out
}

// ---------- dates in a line ----------

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const plus = (day: string, n: number) => {
  const d = new Date(`${day}T00:00`)
  d.setDate(d.getDate() + n)
  return keyOf(d)
}

/** How a date reads inside a line: "Fri 12 Dec", with the year only when it is not this year. */
export function dayLabel(day: string, today: string) {
  const d = new Date(`${day}T00:00`)
  const other = day.slice(0, 4) !== today.slice(0, 4)
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(other ? { year: 'numeric' } : {}) })
}

/** Dates to offer after "@", best first: today, tomorrow, weekdays, or a date typed as "12 dec", "12.12." or "2026-12-12". */
export function dateChoices(query: string, today: string): { key: string; name: string }[] {
  const q = query.trim().toLowerCase()
  const named: { key: string; name: string }[] = [
    { key: today, name: 'Today' },
    { key: plus(today, 1), name: 'Tomorrow' },
    { key: plus(today, -1), name: 'Yesterday' },
  ]
  const dow = new Date(`${today}T00:00`).getDay()
  for (let n = 2; n <= 7; n++) {
    const w = WEEKDAYS[(dow + n) % 7]
    named.push({ key: plus(today, n), name: w[0].toUpperCase() + w.slice(1) })
  }
  const out = named.filter((c) => !q || c.name.toLowerCase().startsWith(q))
  const year = Number(today.slice(0, 4))
  const typed = (() => {
    let m = q.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]
    m = q.match(/^(\d{1,2})[./](\d{1,2})\.?(?:(\d{4}))?$/)
    if (m) return [m[3] ? Number(m[3]) : year, Number(m[2]), Number(m[1])]
    m = q.match(/^(\d{1,2})\.? ?([a-z]{3})[a-z]*(?: (\d{4}))?$/)
    if (m && MONTHS.includes(m[2])) return [m[3] ? Number(m[3]) : year, MONTHS.indexOf(m[2]) + 1, Number(m[1])]
    return null
  })()
  if (typed) {
    const [y, mo, d] = typed
    const date = new Date(y, mo - 1, d)
    if (date.getMonth() === mo - 1 && date.getDate() === d) {
      const key = keyOf(date)
      if (!out.some((c) => c.key === key)) out.unshift({ key, name: dayLabel(key, today) })
    }
  }
  return out.slice(0, 7)
}

/** A date inside a line is written as a Markdown link to "day:<date>". */
export const dayLink = (day: string, today: string) => `[${dayLabel(day, today)}](day:${day})`

// ---------- moving, copying and backing up pages ----------

/** Put a page inside another page, or at the top level. Refuses to put a page inside itself. */
export function movePage(j: Journal, key: string, parent: string | undefined, now = Date.now()): Journal {
  if (!j[key] || (parent && subtree(j, key).includes(parent))) return j
  const { parent: _, ...rest } = j[key]
  return { ...j, [key]: { ...rest, ...(parent ? { parent } : {}), updatedAt: now } }
}

/** Pages a page could move into: every live free page outside its own branch. */
export const moveTargets = (j: Journal, key: string) => {
  const own = subtree(j, key)
  return Object.keys(j)
    .filter((k) => isPageKey(k) && live(j[k]) && !own.includes(k))
    .sort((a, b) => titleOf(j, a).localeCompare(titleOf(j, b)))
}

/** A copy of a page next to it (pages inside it are not copied). */
export function duplicatePage(j: Journal, key: string, now = Date.now()): { journal: Journal; key: string } {
  const p = j[key]
  const k = newPageKey()
  const { fav: _, trashed: _t, ...rest } = p
  const copy: Page = { ...rest, title: `${titleOf(j, key)} (copy)`, blocks: p.blocks.map(fresh), created: now, updatedAt: now }
  return { journal: { ...j, [k]: copy }, key: k }
}

export const favourites = (j: Journal) =>
  Object.keys(j)
    .filter((k) => isPageKey(k) && live(j[k]) && j[k].fav)
    .sort((a, b) => titleOf(j, a).localeCompare(titleOf(j, b)))

const BACKUP_KIND = 'taskeex-notebook'

/** Everything in the notebook as one file to keep somewhere safe. */
export function backup(j: Journal, now = new Date()): string {
  const pages = Object.fromEntries(Object.entries(j).filter(([, p]) => !p.gone))
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, saved: now.toISOString(), pages }, null, 1)
}

/** Read a backup file. Returns null when the file is not a Taskeex notebook backup. */
export function readBackup(text: string): Journal | null {
  try {
    const data = JSON.parse(text)
    if (data?.kind !== BACKUP_KIND || typeof data.pages !== 'object' || !data.pages) return null
    const out: Journal = {}
    for (const [k, p] of Object.entries(data.pages as Record<string, Page>)) {
      if (!p || !Array.isArray(p.blocks) || typeof p.updatedAt !== 'number') continue
      if (!(isDayKey(k) || isPageKey(k) || k === DAY_TEMPLATE)) continue
      out[k] = { ...p, blocks: p.blocks.filter((b) => b && typeof b.id === 'string' && typeof b.text === 'string') }
    }
    return out
  } catch {
    return null
  }
}

/** Every written page and day as one Markdown file, days in order, then pages. */
export function allMarkdown(j: Journal): string {
  const days = Object.keys(j)
    .filter((k) => isDayKey(k) && live(j[k]) && !isEmpty(j[k].blocks))
    .sort()
  const pages = Object.keys(j)
    .filter((k) => isPageKey(k) && live(j[k]))
    .sort((a, b) => (j[a].created ?? 0) - (j[b].created ?? 0))
  return [...days, ...pages].map((k) => toMarkdown(j, k)).join('\n---\n\n')
}
