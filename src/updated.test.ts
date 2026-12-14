import { describe, expect, it } from 'vitest'
import { updatedLabel } from './useCloud'

describe('updatedLabel', () => {
  const now = new Date(2026, 11, 14, 13, 20).getTime()
  const at = (d: number, h: number, m: number) => new Date(2026, 11, d, h, m).getTime()
  const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  it('is empty before anything was saved', () => expect(updatedLabel(null, now)).toBeNull())
  it('shows the time today', () => expect(updatedLabel(at(14, 9, 5), now)).toBe(`Updated ${time(at(14, 9, 5))}`))
  it('says yesterday', () => expect(updatedLabel(at(13, 18, 5), now)).toBe(`Updated yesterday ${time(at(13, 18, 5))}`))
  it('shows the date for older times', () => expect(updatedLabel(at(10, 8, 0), now)).toMatch(/^Updated .*10.* /))
})
