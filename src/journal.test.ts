import { describe, expect, it } from 'vitest'
import {
  backlinks,
  allMarkdown,
  backup,
  changedDays,
  duplicatePage,
  favourites,
  movePage,
  moveTargets,
  readBackup,
  dateChoices,
  dayLink,
  findPages,
  onThisDay,
  pageLink,
  childPages,
  duplicate,
  forget,
  indent,
  joinUp,
  mergeJournals,
  moveTo,
  newPage,
  nudge,
  numberOf,
  readShortcut,
  remove,
  restore,
  search,
  setType,
  split,
  toMarkdown,
  trash,
  trashed,
  visible,
  type Block,
  type Journal,
} from './journal'

const b = (id: string, type: Block['type'], text: string): Block => ({ id, type, text })

describe('readShortcut', () => {
  it('turns markdown marks into block types', () => {
    expect(readShortcut('# Plan')).toEqual({ type: 'h1', text: 'Plan' })
    expect(readShortcut('## ')).toEqual({ type: 'h2', text: '' })
    expect(readShortcut('- milk')).toEqual({ type: 'bullet', text: 'milk' })
    expect(readShortcut('[] call mum')).toEqual({ type: 'todo', text: 'call mum' })
    expect(readShortcut('" quote')).toEqual({ type: 'quote', text: 'quote' })
    expect(readShortcut('> more')).toEqual({ type: 'toggle', text: 'more' })
    expect(readShortcut('1. first')).toEqual({ type: 'number', text: 'first' })
    expect(readShortcut('---')).toEqual({ type: 'divider', text: '' })
    expect(readShortcut('### Small')).toEqual({ type: 'h3', text: 'Small' })
  })
  it('leaves ordinary text alone', () => {
    expect(readShortcut('#hashtag')).toBeNull()
    expect(readShortcut('Today was good')).toBeNull()
  })
})

describe('split', () => {
  it('breaks a block in two at the cursor', () => {
    const r = split([b('a', 'text', 'Hello world')], 'a', 5)
    expect(r.blocks.map((x) => x.text)).toEqual(['Hello', ' world'])
    expect(r.focus).toBe(r.blocks[1].id)
  })
  it('carries a list on', () => {
    const r = split([b('a', 'bullet', 'milk')], 'a', 4)
    expect(r.blocks[1].type).toBe('bullet')
  })
  it('a heading is followed by text', () => {
    expect(split([b('a', 'h1', 'Day')], 'a', 3).blocks[1].type).toBe('text')
  })
  it('an empty list item ends the list', () => {
    const r = split([b('a', 'bullet', 'milk'), b('c', 'bullet', '')], 'c', 0)
    expect(r.blocks).toHaveLength(2)
    expect(r.blocks[1].type).toBe('text')
  })
  it('a new checkbox starts unticked', () => {
    const r = split([{ ...b('a', 'todo', 'x'), checked: true }], 'a', 1)
    expect(r.blocks[1].checked).toBe(false)
  })
})

describe('joinUp', () => {
  it('turns a styled block back into text first', () => {
    const r = joinUp([b('a', 'text', 'x'), b('c', 'bullet', 'y')], 'c')!
    expect(r.blocks[1].type).toBe('text')
  })
  it('joins plain text onto the block above', () => {
    const r = joinUp([b('a', 'text', 'Hel'), b('c', 'text', 'lo')], 'c')!
    expect(r.blocks).toEqual([b('a', 'text', 'Hello')])
    expect(r).toMatchObject({ focus: 'a', caret: 3 })
  })
  it('does nothing in the first block', () => {
    expect(joinUp([b('a', 'text', 'x')], 'a')).toBeNull()
  })
})

describe('setType', () => {
  it('drops the tick when leaving a checkbox', () => {
    expect(setType([{ ...b('a', 'todo', 'x'), checked: true }], 'a', 'text')[0]).toEqual(b('a', 'text', 'x'))
  })
})

describe('mergeJournals', () => {
  it('keeps the newer page of each day', () => {
    const old = { blocks: [b('a', 'text', 'old')], updatedAt: 1 }
    const fresh = { blocks: [b('a', 'text', 'new')], updatedAt: 2 }
    expect(mergeJournals({ d1: old, d2: fresh }, { d1: fresh, d2: old })).toEqual({ d1: fresh, d2: fresh })
  })
  it('finds the days that changed', () => {
    const p = (t: number) => ({ blocks: [], updatedAt: t })
    expect(changedDays({ a: p(1), b: p(1) }, { a: p(1), b: p(2), c: p(1) })).toEqual(['b', 'c'])
  })
})

const ib = (id: string, type: Block['type'], text: string, indent = 0, extra: Partial<Block> = {}): Block =>
  indent ? { id, type, text, indent, ...extra } : { id, type, text, ...extra }
const shape = (bs: Block[]) => bs.map((x) => `${'.'.repeat(x.indent ?? 0)}${x.id}`)

describe('nesting', () => {
  const page = [ib('a', 'bullet', 'A'), ib('b', 'bullet', 'B'), ib('c', 'bullet', 'C', 1), ib('d', 'text', 'D')]
  it('tucks a block in under the one above, with what is under it', () => {
    expect(shape(indent(page, 'b', 1))).toEqual(['a', '.b', '..c', 'd'])
  })
  it('never more than one step deeper than the block above', () => {
    expect(indent(page, 'c', 1)).toBe(page)
    expect(indent(page, 'a', 1)).toBe(page)
  })
  it('steps out', () => {
    expect(shape(indent(page, 'c', -1))).toEqual(['a', 'b', 'c', 'd'])
  })
  it('hides what sits inside a closed toggle', () => {
    const t = [ib('t', 'toggle', 'T', 0, { open: false }), ib('x', 'text', 'x', 1), ib('y', 'text', 'y', 2), ib('z', 'text', 'z')]
    expect(visible(t).map((x) => x.id)).toEqual(['t', 'z'])
    expect(visible([{ ...t[0], open: true }, ...t.slice(1)]).map((x) => x.id)).toEqual(['t', 'x', 'y', 'z'])
  })
  it('enter on an open toggle starts a line inside it', () => {
    const r = split([ib('t', 'toggle', 'Title', 0, { open: true })], 't', 5)
    expect(r.blocks[1].indent).toBe(1)
  })
  it('an empty tucked-in list item steps out before it ends the list', () => {
    const r = split([ib('a', 'bullet', 'A'), ib('b', 'bullet', '', 1)], 'b', 0)
    expect(shape(r.blocks)).toEqual(['a', 'b'])
    expect(r.blocks[1].type).toBe('bullet')
  })
  it('numbers a list, counting only its own level', () => {
    const n = [ib('a', 'number', ''), ib('x', 'number', '', 1), ib('b', 'number', ''), ib('t', 'text', ''), ib('c', 'number', '')]
    expect(['a', 'x', 'b', 'c'].map((id) => numberOf(n, id))).toEqual([1, 1, 2, 1])
  })
})

describe('moving blocks', () => {
  const page = [ib('a', 'text', ''), ib('b', 'toggle', ''), ib('c', 'text', '', 1), ib('d', 'text', '')]
  it('moves a block with what sits under it', () => {
    expect(shape(moveTo(page, 'b', 4))).toEqual(['a', 'd', 'b', '.c'])
    expect(shape(moveTo(page, 'd', 0))).toEqual(['d', 'a', 'b', '.c'])
  })
  it('nudges past a whole neighbour', () => {
    expect(shape(nudge(page, 'd', -1))).toEqual(['a', 'd', 'b', '.c'])
    expect(shape(nudge(page, 'a', 1))).toEqual(['b', '.c', 'a', 'd'])
  })
  it('a block moved to the top cannot stay tucked in', () => {
    expect(shape(moveTo(page, 'c', 0))).toEqual(['c', 'a', 'b', 'd'])
  })
  it('duplicates and removes', () => {
    const d = duplicate(page, 'b')
    expect(d.blocks).toHaveLength(6)
    expect(d.blocks[3].id).toBe(d.focus)
    expect(shape(remove(page, 'b'))).toEqual(['a', 'c', 'd'])
  })
})

describe('free pages', () => {
  const make = () => {
    const a = newPage(undefined, 'Ideas')
    const b = newPage(a.key, 'Books')
    const j: Journal = { [a.key]: a.page, [b.key]: { ...b.page, created: a.page.created! + 1 }, '2026-12-07': { blocks: [ib('x', 'text', 'ran 5 km')], updatedAt: 5 } }
    return { j, a: a.key, b: b.key }
  }
  it('lists pages inside pages', () => {
    const { j, a, b } = make()
    expect(childPages(j)).toEqual([a])
    expect(childPages(j, a)).toEqual([b])
  })
  it('trashes a page with what is inside it, and brings both back', () => {
    const { j, a, b } = make()
    const t = trash(j, a, 10)
    expect(childPages(t)).toEqual([])
    expect(trashed(t)).toEqual([a])
    const r = restore(t, a, 11)
    expect(childPages(r, a)).toEqual([b])
    expect(r[b].trashed).toBeUndefined()
  })
  it('deletes for good, leaving a marker for other devices', () => {
    const { j, a, b } = make()
    const f = forget(trash(j, a, 10), a, 12)
    expect(f[a]).toEqual({ blocks: [], updatedAt: 12, gone: true })
    expect(f[b].gone).toBe(true)
    expect(trashed(f)).toEqual([])
  })
  it('finds pages and days by what is written', () => {
    const { j, b } = make()
    expect(search(j, 'books')[0].key).toBe(b)
    expect(search(j, '5 km')[0]).toMatchObject({ key: '2026-12-07', day: true, snippet: 'ran 5 km' })
    expect(search(j, 'nothing here')).toEqual([])
  })
  it('writes a page out as Markdown', () => {
    const j: Journal = {
      'p-1': {
        title: 'Plan',
        icon: '🌱',
        updatedAt: 1,
        blocks: [
          ib('a', 'h1', 'Goals'),
          ib('b', 'number', 'Run'),
          ib('c', 'number', 'Read'),
          ib('d', 'todo', 'Book', 1, { checked: true }),
          ib('e', 'divider', ''),
        ],
      },
    }
    expect(toMarkdown(j, 'p-1')).toBe('# 🌱 Plan\n\n## Goals\n1. Run\n2. Read\n  - [x] Book\n---\n')
  })
})

describe('links and looking back', () => {
  const j: Journal = {
    'p-a': { title: 'Alpha', updatedAt: 1, blocks: [] },
    'p-b': { title: 'Beta notes', updatedAt: 2, blocks: [ib('x', 'text', 'see [Alpha](page:p-a)')] },
    't-day': { updatedAt: 3, blocks: [ib('y', 'text', 'template')] },
    '2026-11-10': { updatedAt: 4, blocks: [ib('z', 'text', 'first snow')] },
    '2025-12-10': { updatedAt: 5, blocks: [ib('w', 'page', '', 0, { ref: 'p-a' })] },
  }
  it('finds what links to a page', () => {
    expect(backlinks(j, 'p-a')).toEqual(['2025-12-10', 'p-b'])
  })
  it('suggests pages by title, best match first, and never templates', () => {
    expect(findPages(j, 'be')).toEqual(['p-b'])
    expect(findPages(j, '')).toEqual(['p-b', 'p-a'])
    expect(childPages(j)).toEqual(['p-a', 'p-b'])
  })
  it('writes a page link', () => {
    expect(pageLink(j, 'p-b')).toBe('[Beta notes](page:p-b)')
  })
  it('looks back a month and a year', () => {
    expect(onThisDay(j, '2026-12-10').map((x) => [x.key, x.label])).toEqual([
      ['2026-11-10', 'A month ago'],
      ['2025-12-10', 'A year ago'],
    ])
  })
  it('skips dates a month does not have', () => {
    expect(onThisDay({ '2026-02-28': { updatedAt: 1, blocks: [ib('a', 'text', 'x')] } }, '2026-03-31')).toEqual([])
  })
})

describe('dates in a line', () => {
  it('offers today, tomorrow and weekdays', () => {
    const c = dateChoices('', '2026-12-10')
    expect(c.slice(0, 3).map((x) => x.name)).toEqual(['Today', 'Tomorrow', 'Yesterday'])
    expect(dateChoices('tom', '2026-12-10')).toEqual([{ key: '2026-12-11', name: 'Tomorrow' }])
    expect(dateChoices('mon', '2026-12-10')[0].key).toBe('2026-12-14')
  })
  it('reads typed dates', () => {
    expect(dateChoices('24 dec', '2026-12-10')[0].key).toBe('2026-12-24')
    expect(dateChoices('1.2.', '2026-12-10')[0].key).toBe('2026-02-01')
    expect(dateChoices('2027-01-05', '2026-12-10')[0].key).toBe('2027-01-05')
    expect(dateChoices('31.2.', '2026-12-10')).toEqual([])
  })
  it('writes a day link that pages can find', () => {
    const link = dayLink('2026-12-24', '2026-12-10')
    expect(link).toMatch(/\(day:2026-12-24\)$/)
    const j: Journal = { 'p-x': { title: 'Xmas', updatedAt: 1, blocks: [ib('a', 'text', `plan for ${link}`)] } }
    expect(backlinks(j, '2026-12-24')).toEqual(['p-x'])
  })
})

describe('moving, copying and backing up', () => {
  const base = (): Journal => ({
    'p-a': { title: 'A', created: 1, updatedAt: 1, blocks: [ib('x', 'text', 'hello')] },
    'p-b': { title: 'B', parent: 'p-a', created: 2, updatedAt: 1, blocks: [] },
    'p-c': { title: 'C', created: 3, updatedAt: 1, blocks: [], fav: true },
    '2026-12-12': { updatedAt: 1, blocks: [ib('d', 'text', 'snow')] },
  })
  it('moves a page into another, never into itself', () => {
    const j = base()
    expect(movePage(j, 'p-c', 'p-b', 5)['p-c'].parent).toBe('p-b')
    expect(movePage(j, 'p-a', 'p-b')).toBe(j)
    expect(movePage(j, 'p-b', undefined, 5)['p-b'].parent).toBeUndefined()
    expect(moveTargets(j, 'p-a')).toEqual(['p-c'])
  })
  it('duplicates a page with new block ids', () => {
    const r = duplicatePage(base(), 'p-a', 9)
    expect(r.journal[r.key].title).toBe('A (copy)')
    expect(r.journal[r.key].blocks[0].id).not.toBe('x')
  })
  it('lists favourites', () => {
    expect(favourites(base())).toEqual(['p-c'])
  })
  it('backs up and reads back, and refuses other files', () => {
    const j = base()
    expect(readBackup(backup(j))).toEqual(j)
    expect(readBackup('{"pages":{}}')).toBeNull()
    expect(readBackup('not json')).toBeNull()
  })
  it('writes everything as one Markdown file', () => {
    const md = allMarkdown(base())
    expect(md.indexOf('snow')).toBeLessThan(md.indexOf('# A'))
  })
})
