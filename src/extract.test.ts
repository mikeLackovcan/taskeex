import { describe, expect, it } from 'vitest'
import { dayLoad, isNotes, looksLikeProse, pastedLines, roughDrafts, splitLine } from './extract'
import { readQuickAdd } from './quickadd'
import type { Task } from './schedule'

const now = new Date('2026-11-12T10:00')

describe('pasted notes', () => {
  it('drops bullets, numbers and boxes', () => {
    expect(pastedLines('- Buy milk\n2) Call mum\n[ ] Book dentist\n\n• Pay rent')).toEqual(['Buy milk', 'Call mum', 'Book dentist', 'Pay rent'])
  })
  it('knows a list from a passage', () => {
    expect(isNotes('Buy milk')).toBe(false)
    expect(isNotes('Buy milk\nCall mum')).toBe(true)
    expect(looksLikeProse('Buy milk\nCall mum\nPay rent')).toBe(false)
    expect(looksLikeProse('Met Sam today. We agreed I send the deck by Friday and book the venue next week.')).toBe(true)
  })
})

describe('roughDrafts', () => {
  it('cuts a passage into sentences and keeps a list as it is', () => {
    expect(roughDrafts('Send the deck by Friday. Book the venue next week!')).toEqual(['Send the deck by Friday', 'Book the venue next week'])
    expect(roughDrafts('- Milk\n- Eggs')).toEqual(['Milk', 'Eggs'])
  })
})

describe('splitLine', () => {
  it('splits a line naming several things and keeps the day', () => {
    const text = 'milk, eggs and bread tomorrow'
    expect(splitLine(text, readQuickAdd(text, now))).toEqual(['milk tomorrow', 'eggs tomorrow', 'bread tomorrow'])
  })
  it('leaves a single task alone', () => {
    const text = 'Call mum friday 5pm'
    expect(splitLine(text, readQuickAdd(text, now))).toBeNull()
  })
})

describe('dayLoad', () => {
  it('counts what is left on a day and how long it takes', () => {
    const tasks: Task[] = [
      { id: 'a', title: 'a', duration: 60, day: '2026-11-12', start: 540 },
      { id: 'b', title: 'b', duration: 30, day: '2026-11-12' },
      { id: 'c', title: 'c', duration: 45, day: '2026-11-12', start: 700, done: true },
      { id: 'd', title: 'd', duration: 15, day: '2026-11-13' },
    ]
    expect(dayLoad(tasks, '2026-11-12')).toEqual({ count: 2, minutes: 90 })
  })
})
