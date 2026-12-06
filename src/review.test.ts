import { describe, expect, it } from 'vitest'
import { doneOn, leftovers, nowNext, plannedAhead } from './review'
import type { Task } from './schedule'

const t = (id: string, extra: Partial<Task>): Task => ({ id, title: id, duration: 60, ...extra })

describe('leftovers', () => {
  const tasks = [
    t('a', { day: '2026-12-06', start: 600 }),
    t('b', { day: '2026-12-06', start: 540, done: true }),
    t('c', { day: '2026-12-04' }),
    t('d', { day: '2026-12-07' }),
    t('e', { day: '2026-12-01', repeat: 'daily' }),
    t('f', { day: '2026-12-05', rolling: true }),
    t('g', {}),
  ]
  it('lists undone one-off tasks of the day and earlier days, oldest first', () => {
    expect(leftovers(tasks, '2026-12-06').map((x) => x.id)).toEqual(['c', 'a'])
  })
})

describe('doneOn', () => {
  it('counts repeating tasks ticked that day', () => {
    const tasks = [t('r', { day: '2026-12-01', repeat: 'daily', doneOn: ['2026-12-06'] }), t('x', { day: '2026-12-06', done: true })]
    expect(doneOn(tasks, '2026-12-06').map((x) => x.id)).toEqual(['r', 'x'])
    expect(doneOn(tasks, '2026-12-05').map((x) => x.id)).toEqual([])
  })
})

describe('nowNext and plannedAhead', () => {
  const tasks = [t('gym', { day: 'd', start: 600, duration: 60 }), t('read', { day: 'd', start: 720, duration: 30 })]
  it('finds the current and next task', () => {
    expect(nowNext(tasks, 'd', 630)).toMatchObject({ now: { id: 'gym' }, next: { id: 'read' } })
    expect(nowNext(tasks, 'd', 700).now).toBeUndefined()
  })
  it('counts only time still ahead', () => {
    expect(plannedAhead(tasks, 'd', 630)).toBe(30 + 30)
    expect(plannedAhead(tasks, 'd', 800)).toBe(0)
  })
})
