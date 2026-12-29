// Ready-made starts for an empty page.
import { block, fresh, type Block, type BlockType } from './journal'

export type Template = { id: string; name: string; icon: string; forDay?: boolean; blocks: () => Block[] }

type Line = [BlockType, string?, number?]

const make = (lines: Line[]) => () =>
  lines.map(([type, text = '', indent = 0]) => block(type, text, indent))

export const TEMPLATES: Template[] = [
  {
    id: 'day',
    name: 'Daily reflection',
    icon: '☀️',
    forDay: true,
    blocks: make([
      ['h2', 'Top three today'],
      ['number'],
      ['number'],
      ['number'],
      ['h2', 'Notes'],
      ['text'],
      ['h2', 'Grateful for'],
      ['bullet'],
    ]),
  },
  {
    id: 'meeting',
    name: 'Meeting notes',
    icon: '🗣️',
    blocks: make([
      ['callout', 'Who was there:'],
      ['h2', 'Agenda'],
      ['bullet'],
      ['h2', 'Notes'],
      ['text'],
      ['h2', 'Action items'],
      ['todo'],
    ]),
  },
  {
    id: 'week',
    name: 'Weekly review',
    icon: '🔁',
    forDay: true,
    blocks: make([
      ['h2', 'Wins this week'],
      ['bullet'],
      ['h2', 'What got stuck'],
      ['bullet'],
      ['h2', "Next week's focus"],
      ['number'],
      ['toggle', 'Questions to think about'],
      ['bullet', 'What gave me energy?', 1],
      ['bullet', 'What drained it?', 1],
      ['bullet', 'What can I drop?', 1],
    ]),
  },
  {
    id: 'project',
    name: 'Project',
    icon: '🎯',
    blocks: make([
      ['callout', 'Goal:'],
      ['h2', 'Why it matters'],
      ['text'],
      ['h2', 'Steps'],
      ['todo'],
      ['h2', 'Links and notes'],
      ['bullet'],
    ]),
  },
  {
    id: 'mindmap',
    name: 'Mind map',
    icon: '🧠',
    forDay: true,
    blocks: make([['mindmap'], ['text']]),
  },
  {
    id: 'reading',
    name: 'Reading notes',
    icon: '📚',
    blocks: make([
      ['h2', 'Big ideas'],
      ['bullet'],
      ['h2', 'Quotes'],
      ['quote'],
      ['h2', "What I'll try"],
      ['todo'],
    ]),
  },
]

/** A fresh copy of saved blocks, with new ids and ticks cleared, for the person's own template. */
export const fromSaved = (blocks: Block[]): Block[] =>
  blocks.map((b) => {
    const c: Block = fresh(b)
    if (c.type === 'todo') c.checked = false
    return c
  })
