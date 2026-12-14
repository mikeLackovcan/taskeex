import { describe, expect, it } from 'vitest'
import { History } from './history'

describe('History', () => {
  it('groups quick typing into one step', () => {
    const h = new History<string>()
    h.record('', false, 1000)
    h.record('a', false, 1200)
    h.record('ab', false, 1400)
    expect(h.undo('abc')).toBe('')
    expect(h.undo('')).toBeNull()
  })
  it('starts a new step after a pause, and for other changes', () => {
    const h = new History<string>()
    h.record('', false, 1000)
    h.record('a', false, 5000)
    h.record('ab', true, 5100)
    expect(h.undo('abc')).toBe('ab')
    expect(h.undo('ab')).toBe('a')
    expect(h.undo('a')).toBe('')
  })
  it('redoes what was undone, until something new is written', () => {
    const h = new History<string>()
    h.record('x', true)
    expect(h.undo('y')).toBe('x')
    expect(h.redo('x')).toBe('y')
    h.undo('y')
    h.record('x', true)
    expect(h.redo('z')).toBeNull()
  })
})
