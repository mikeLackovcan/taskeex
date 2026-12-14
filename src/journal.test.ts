import { describe, expect, it } from 'vitest'
import { changedDays, joinUp, mergeJournals, readShortcut, setType, split, type Block } from './journal'

const b = (id: string, type: Block['type'], text: string): Block => ({ id, type, text })

describe('readShortcut', () => {
  it('turns markdown marks into block types', () => {
    expect(readShortcut('# Plan')).toEqual({ type: 'h1', text: 'Plan' })
    expect(readShortcut('## ')).toEqual({ type: 'h2', text: '' })
    expect(readShortcut('- milk')).toEqual({ type: 'bullet', text: 'milk' })
    expect(readShortcut('[] call mum')).toEqual({ type: 'todo', text: 'call mum' })
    expect(readShortcut('> quote')).toEqual({ type: 'quote', text: 'quote' })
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
