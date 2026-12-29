import { describe, expect, it } from 'vitest'
import { block, type Journal } from './journal'
import { mindMaps, noteToOpen, sectionOf } from './nav'

const map = () => {
  const b = block('mindmap')
  return b
}

const j: Journal = {
  '2026-12-29': { blocks: [block('text', 'hi')], updatedAt: 1 },
  'p-note': { blocks: [block('text', 'x')], updatedAt: 5, title: 'Ideas' },
  'p-old': { blocks: [block()], updatedAt: 2, title: 'Old' },
  'p-map': { blocks: [map(), block()], updatedAt: 9, title: 'Trip' },
  'p-bin': { blocks: [map()], updatedAt: 10, trashed: 11 },
}

describe('sectionOf', () => {
  it('lights the right tab', () => {
    expect(sectionOf(j, null, false)).toBe('tasks')
    expect(sectionOf(j, '2026-12-29', false)).toBe('journal')
    expect(sectionOf(j, 'p-note', false)).toBe('notes')
    expect(sectionOf(j, 'p-map', false)).toBe('maps')
    expect(sectionOf(j, null, true)).toBe('maps')
  })
})

describe('mindMaps', () => {
  it('lists live mind map pages, newest first', () => {
    const list = mindMaps(j)
    expect(list.map((m) => m.key)).toEqual(['p-map'])
    expect(list[0].title).toBe('Trip')
    expect(list[0].ideas).toBeGreaterThan(0)
  })
})

describe('noteToOpen', () => {
  it('keeps the last note, else the newest note', () => {
    expect(noteToOpen(j, 'p-old')).toBe('p-old')
    expect(noteToOpen(j, 'p-map')).toBe('p-note')
    expect(noteToOpen(j, 'gone')).toBe('p-note')
    expect(noteToOpen({}, null)).toBeNull()
  })
})
