// A journal page for each day, written as a list of blocks, like a Notion page.

export type BlockType = 'text' | 'h1' | 'h2' | 'bullet' | 'todo' | 'quote'

export type Block = { id: string; type: BlockType; text: string; checked?: boolean }

export type Page = { blocks: Block[]; updatedAt: number }

/** Every day's page, keyed by day ("2026-12-05"). */
export type Journal = Record<string, Page>

export const BLOCK_TYPES: { type: BlockType; label: string; hint: string }[] = [
  { type: 'text', label: 'Text', hint: 'Plain writing' },
  { type: 'h1', label: 'Heading', hint: '#' },
  { type: 'h2', label: 'Small heading', hint: '##' },
  { type: 'bullet', label: 'List', hint: '-' },
  { type: 'todo', label: 'Checkbox', hint: '[]' },
  { type: 'quote', label: 'Quote', hint: '>' },
]

export const newId = () => Math.random().toString(36).slice(2, 10)

export const block = (type: BlockType = 'text', text = ''): Block =>
  type === 'todo' ? { id: newId(), type, text, checked: false } : { id: newId(), type, text }

/** A page with nothing written on it counts as no page. */
export const isEmpty = (blocks: Block[]) => blocks.every((b) => !b.text.trim())

/** Typing one of these at the start of a block turns it into that kind of block. */
const SHORTCUTS: [string, BlockType][] = [
  ['## ', 'h2'],
  ['# ', 'h1'],
  ['- ', 'bullet'],
  ['* ', 'bullet'],
  ['[] ', 'todo'],
  ['[ ] ', 'todo'],
  ['> ', 'quote'],
]

/** If `text` starts with a shortcut, the block type it asks for and the text after it. */
export function readShortcut(text: string): { type: BlockType; text: string } | null {
  for (const [mark, type] of SHORTCUTS) if (text.startsWith(mark)) return { type, text: text.slice(mark.length) }
  return null
}

export function setType(blocks: Block[], id: string, type: BlockType): Block[] {
  return blocks.map((b) => {
    if (b.id !== id) return b
    const { checked: _, ...rest } = b
    return type === 'todo' ? { ...rest, type, checked: false } : { ...rest, type }
  })
}

export const setText = (blocks: Block[], id: string, text: string) =>
  blocks.map((b) => (b.id === id ? { ...b, text } : b))

export const toggle = (blocks: Block[], id: string) =>
  blocks.map((b) => (b.id === id ? { ...b, checked: !b.checked } : b))

/**
 * Enter at `at` characters into a block. Lists and checkboxes carry on; an empty list item
 * turns back into text, the way Notion ends a list. Returns the blocks and the block to focus.
 */
export function split(blocks: Block[], id: string, at: number): { blocks: Block[]; focus: string } {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return { blocks, focus: id }
  const b = blocks[i]
  if (!b.text && (b.type === 'bullet' || b.type === 'todo' || b.type === 'quote')) {
    return { blocks: setType(blocks, id, 'text'), focus: id }
  }
  const carry = b.type === 'bullet' || b.type === 'todo' ? b.type : 'text'
  const next = block(carry, b.text.slice(at))
  const out = [...blocks]
  out.splice(i, 1, { ...b, text: b.text.slice(0, at) }, next)
  return { blocks: out, focus: next.id }
}

/**
 * Backspace at the very start of a block. A styled block becomes plain text first;
 * plain text joins the block above. Returns where the cursor goes, or null if nothing changed.
 */
export function joinUp(blocks: Block[], id: string): { blocks: Block[]; focus: string; caret: number } | null {
  const i = blocks.findIndex((b) => b.id === id)
  if (i < 0) return null
  const b = blocks[i]
  if (b.type !== 'text') return { blocks: setType(blocks, id, 'text'), focus: id, caret: 0 }
  if (i === 0) return null
  const prev = blocks[i - 1]
  const out = [...blocks]
  out.splice(i - 1, 2, { ...prev, text: prev.text + b.text })
  return { blocks: out, focus: prev.id, caret: prev.text.length }
}

/** Keep the newer of two copies of each day's page. */
export function mergeJournals(a: Journal, b: Journal): Journal {
  const out: Journal = { ...a }
  for (const [day, page] of Object.entries(b)) if (!out[day] || page.updatedAt > out[day].updatedAt) out[day] = page
  return out
}

/** The days whose page differs between what was synced and what is here now. */
export const changedDays = (before: Journal, now: Journal) =>
  Object.keys(now).filter((d) => before[d]?.updatedAt !== now[d].updatedAt)
