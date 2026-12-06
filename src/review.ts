// Looking at a day as a whole: what is happening now, how full it is, and what is left at its end.
import { onDay, type Task } from './schedule'

/** Undone one-off tasks on `day` or left behind on earlier days. Repeating tasks simply come back, so they are left out. */
export const leftovers = (tasks: Task[], day: string) =>
  tasks
    .filter((t) => !t.repeat && !t.done && !t.rolling && t.day && t.day <= day)
    .sort((a, b) => (a.day! < b.day! ? -1 : a.day! > b.day! ? 1 : (a.start ?? -1) - (b.start ?? -1)))

/** What got done on `day`, including repeating tasks ticked that day. */
export const doneOn = (tasks: Task[], day: string) => onDay(tasks, day).filter((t) => t.done)

/** Minutes of undone, timed tasks still ahead on `day` after `from` minutes. */
export function plannedAhead(tasks: Task[], day: string, from: number) {
  return onDay(tasks, day)
    .filter((t) => !t.done && t.start !== undefined && t.start + t.duration > from)
    .reduce((sum, t) => sum + t.start! + t.duration - Math.max(t.start!, from), 0)
}

export type NowNext = { now?: Task; next?: Task }

/** The task happening at `minutes` on `day`, and the next one to start. */
export function nowNext(tasks: Task[], day: string, minutes: number): NowNext {
  const timed = onDay(tasks, day)
    .filter((t) => !t.done && t.start !== undefined)
    .sort((a, b) => a.start! - b.start!)
  return {
    now: timed.find((t) => t.start! <= minutes && minutes < t.start! + t.duration),
    next: timed.find((t) => t.start! > minutes),
  }
}
