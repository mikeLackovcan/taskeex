// Turning pasted notes and long typed lines into several tasks, the way Todoist's
// "Extract tasks" and "split into tasks" do: always as drafts the person checks first.
import type { QuickAdd } from './quickadd'
import { onDay, type Task } from './schedule'

/** The lines of pasted text, without list bullets, numbers or check boxes. */
export const pastedLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)]|\[[ x]?\])\s+/i, '').trim())
    .filter(Boolean)

/** Without the AI: a list's lines, or a passage's sentences, as rough drafts to edit. */
export const roughDrafts = (text: string) =>
  looksLikeProse(text)
    ? pastedLines(text)
        .flatMap((l) => l.split(/(?<=[.!?])\s+/))
        .map((l) => l.replace(/[.!?]+$/, '').trim())
        .filter((l) => l.length > 1)
    : pastedLines(text)

/** Whether pasted text is worth turning into tasks: several lines, or a long passage. */
export const isNotes = (text: string) => pastedLines(text).length >= 2 || text.trim().length > 140

/**
 * Pasted text that reads like prose rather than a neat list, so finding the tasks in it
 * needs the AI: one long passage, or lines that are sentences rather than to-dos.
 */
export function looksLikeProse(text: string) {
  const lines = pastedLines(text)
  if (lines.length < 2) return true
  const long = lines.filter((l) => l.length > 70 || /[.!?]\s+\S/.test(l)).length
  return long / lines.length > 0.4
}

/**
 * One typed line naming several things, such as "milk, eggs and bread tomorrow",
 * as one line per thing, each keeping the day, time and other words that were understood.
 * Null when the line is a single task.
 */
export function splitLine(text: string, q: QuickAdd): string[] | null {
  const parts = q.title
    .split(/\s*[,;]\s*|\s+(?:and|&|\+)\s+/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2)
  if (parts.length < 2 || parts.length > 8) return null
  const extra = (q.marks ?? []).map((m) => text.slice(m.from, m.to)).join(' ')
  return parts.map((p) => (extra ? `${p} ${extra}` : p))
}

/** How full a day already is: the tasks still to do on it, and their total length. */
export function dayLoad(tasks: Task[], day: string) {
  const left = onDay(tasks, day).filter((t) => !t.done)
  return { count: left.length, minutes: left.reduce((sum, t) => sum + t.duration, 0) }
}
