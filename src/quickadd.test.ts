import { describe, expect, it } from 'vitest'
import { readQuickAdd } from './quickadd'

// Thursday 12 November 2026, 10:00
const now = new Date('2026-11-12T10:00')
/** What was read, without the highlight offsets. */
const plain = (text: string, at = now) => {
  const { marks: _m, ...rest } = readQuickAdd(text, at)
  return rest
}

describe('quick add', () => {
  it('keeps a plain name as a bubble', () => {
    expect(plain('Call mum', now)).toEqual({ title: 'Call mum' })
    expect(plain('Read 3 chapters', now)).toEqual({ title: 'Read 3 chapters' })
  })
  it('reads day, time and length', () => {
    expect(plain('Gym tomorrow 6pm 1h', now)).toEqual({ title: 'Gym', day: '2026-11-13', start: 1080, duration: 60 })
    expect(plain('Dentist on friday at 14:30', now)).toEqual({ title: 'Dentist', day: '2026-11-13', start: 870 })
    expect(plain('Taxes monday 90 min', now)).toEqual({ title: 'Taxes', day: '2026-11-16', duration: 90 })
  })
  it('puts a time with no day on its next occurrence', () => {
    expect(plain('Run 7am', now)).toMatchObject({ title: 'Run', day: '2026-11-13', start: 420 })
    expect(plain('Run at 6', now)).toMatchObject({ day: '2026-11-12', start: 1080 })
  })
  it('reads today and tonight', () => {
    expect(plain('Shop today', now)).toEqual({ title: 'Shop', day: '2026-11-12' })
    expect(plain('Film tonight', now)).toEqual({ title: 'Film', day: '2026-11-12', start: 1140 })
  })
  it('a weekday name means the next one, never today', () => {
    expect(plain('Plan thursday', now).day).toBe('2026-11-19')
    expect(plain('Pay rent on fri', now).day).toBe('2026-11-13')
    expect(plain('Buy sun cream', now)).toEqual({ title: 'Buy sun cream' })
  })
  it('keeps the words when nothing else is left', () => {
    expect(plain('tomorrow', now)).toEqual({ title: 'tomorrow' })
  })

  it('reads priorities the Todoist way', () => {
    expect(plain('Pay rent p1', now)).toEqual({ title: 'Pay rent', priority: 1 })
    expect(plain('Email Anna !2 tomorrow', now)).toEqual({ title: 'Email Anna', priority: 2, day: '2026-11-13' })
    expect(plain('Buy p4 paper', now)).toEqual({ title: 'Buy p4 paper' })
  })
  it('reads repeats', () => {
    expect(plain('Stretch every day 7am', now)).toEqual({ title: 'Stretch', repeat: 'daily', day: '2026-11-12', start: 420 })
    expect(plain('Standup weekdays 9:30', now)).toEqual({ title: 'Standup', repeat: 'weekdays', day: '2026-11-12', start: 570 })
    expect(plain('Bins every monday', now)).toEqual({ title: 'Bins', repeat: 'weekly', day: '2026-11-16' })
    expect(plain('Choir every thursday 7pm', now)).toEqual({ title: 'Choir', repeat: 'weekly', day: '2026-11-12', start: 1140 })
    // Saturday: a weekday repeat starts on Monday
    expect(plain('Standup weekdays', new Date('2026-11-14T10:00'))).toEqual({ title: 'Standup', repeat: 'weekdays', day: '2026-11-16' })
  })
  it('marks where each recognised part is', () => {
    const text = 'Gym tomorrow 6pm 1h p1'
    const q = readQuickAdd(text, now)
    expect(q.marks!.map((m) => [text.slice(m.from, m.to), m.kind])).toEqual([
      ['tomorrow', 'day'],
      ['6pm', 'time'],
      ['1h', 'length'],
      ['p1', 'priority'],
    ])
    const spaced = '  Bins every monday '
    const r = readQuickAdd(spaced, now)
    expect(r.marks!.map((m) => spaced.slice(m.from, m.to))).toEqual(['every monday'])
  })

  it('reads time ranges as start and length', () => {
    expect(plain('Gym 6-7pm', now)).toEqual({ title: 'Gym', day: '2026-11-12', start: 1080, duration: 60 })
    expect(plain('Call 9:30-10:00 tomorrow', now)).toEqual({ title: 'Call', day: '2026-11-13', start: 570, duration: 30 })
    expect(plain('Lunch 11-1pm', now)).toEqual({ title: 'Lunch', day: '2026-11-12', start: 660, duration: 120 })
    expect(plain('Study from 9 to 10 friday', now)).toEqual({ title: 'Study', day: '2026-11-13', start: 540, duration: 60 })
    expect(plain('Read pages 3-4', now)).toEqual({ title: 'Read pages 3-4' })
  })
  it('reads days from now', () => {
    expect(plain('Call bank in 3 days', now)).toEqual({ title: 'Call bank', day: '2026-11-15' })
    expect(plain('Review in a week', now)).toEqual({ title: 'Review', day: '2026-11-19' })
    expect(plain('Plan trip next week', now)).toEqual({ title: 'Plan trip', day: '2026-11-16' })
  })
  it('keeps words the person tapped as plain text', () => {
    expect(plain('Write daily report')).toEqual({ title: 'Write report', repeat: 'daily', day: '2026-11-12' })
    const { marks: _m, ...kept } = readQuickAdd('Write daily report', now, ['daily'])
    expect(kept).toEqual({ title: 'Write daily report' })
    const { marks: _n, ...later } = readQuickAdd('Movie friday night friday 8pm', now, ['friday'])
    expect(later).toEqual({ title: 'Movie friday night friday', day: '2026-11-12', start: 1200 })
  })
})
