// Reading a new task typed in one line, such as "Gym tomorrow 6pm 1h", so it can go straight
// onto the calendar. Anything not recognised stays part of the name.
import { addDays, dayKey, type Priority, type Repeat } from './schedule'

/** A recognised part of the typed text, as character offsets into it, for highlighting. */
export type Mark = { from: number; to: number; kind: 'day' | 'time' | 'length' | 'repeat' | 'priority'; text: string }

export type QuickAdd = {
  title: string
  duration?: number
  day?: string
  start?: number
  repeat?: Repeat
  priority?: Priority
  /** Where each recognised part sits in the text. */
  marks?: Mark[]
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

/** Minutes after midnight for "6pm", "6:30 pm", "18:00", "18.30"; null for anything else. */
function readTime(hour: string, minute: string | undefined, meridiem: string | undefined) {
  let h = Number(hour)
  const m = Number(minute ?? 0)
  if (h > 24 || m > 59) return null
  if (meridiem === 'pm' && h < 12) h += 12
  if (meridiem === 'am' && h === 12) h = 0
  return h * 60 + m
}

/**
 * Read a typed line. `ignore` holds words the person tapped to keep as plain text,
 * such as "monthly" in "Write monthly report", so they stay part of the name.
 */
export function readQuickAdd(text: string, now = new Date(), ignore: string[] = []): QuickAdd {
  const lead = text.length - text.trimStart().length
  let rest = ` ${text.trim()} `
  const out: QuickAdd = { title: '' }
  const marks: Mark[] = []
  // A used part is blanked out with spaces of the same length, so offsets keep pointing at the typed text.
  const skip = new Set(ignore.map((w) => w.trim().toLowerCase()))
  const take = (re: RegExp, use: (m: RegExpExecArray) => boolean, kind: Mark['kind']) => {
    const all = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')
    for (let m = all.exec(rest); m; m = all.exec(rest)) {
      const word = m[0].trim()
      if (skip.has(word.toLowerCase()) || !use(m)) continue
      const from = m.index + (m[0].length - m[0].trimStart().length)
      const to = m.index + m[0].length
      rest = rest.slice(0, from) + ' '.repeat(to - from) + rest.slice(to)
      marks.push({ from: from - 1 + lead, to: to - 1 + lead, kind, text: word })
      return
    }
  }
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const nextWeekday = (want: number) => dayKey(addDays(today, (want - today.getDay() + 7) % 7 || 7))
  const weekdayIndex = (name: string) => WEEKDAYS.findIndex((d) => d.startsWith(name.toLowerCase().slice(0, 3)))

  // Priority, the Todoist way: "p1" is the most important, "p3" the least that is marked.
  take(/\s(?:p|!)([123])(?=\s)/i, (m) => {
    out.priority = Number(m[1]) as Priority
    return true
  }, 'priority')

  // Repeats: "every day", "daily", "every weekday", "weekdays", "every monday", "weekly".
  take(/\s(every\s?day|daily|every\s+weekday|weekdays|every\s+week|weekly|every\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*)(?=\s)/i, (m) => {
    const said = m[1].toLowerCase()
    if (m[2]) {
      const want = weekdayIndex(m[2])
      if (want < 0) return false
      out.repeat = 'weekly'
      out.day = today.getDay() === want ? dayKey(today) : nextWeekday(want)
    } else if (/weekday/.test(said)) {
      out.repeat = 'weekdays'
    } else if (/week/.test(said)) {
      out.repeat = 'weekly'
    } else {
      out.repeat = 'daily'
    }
    return true
  }, 'repeat')

  // Length: "1h", "1.5 h", "90m", "30 min", "2 hours"
  take(/\s(?:for\s)?(\d+(?:[.,]\d+)?)\s?(h|hrs?|hours?|m|mins?|minutes?)(?=\s)/i, (m) => {
    const n = Number(m[1].replace(',', '.'))
    const minutes = /^h/i.test(m[2]) ? n * 60 : n
    if (minutes < 5 || minutes > 12 * 60) return false
    out.duration = Math.max(15, Math.round(minutes / 15) * 15)
    return true
  }, 'length')

  // A time range gives both start and length: "6-7pm", "9:30-10:00", "from 9 to 10".
  take(/\s(from\s)?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?\s?(?:-|–|to)\s?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?(?=\s)/i, (m) => {
    // A bare "3-4" could be anything ("pages 3-4"), so a range needs am/pm, minutes or "from".
    if (!m[1] && !m[3] && !m[4] && !m[6] && !m[7]) return false
    const endMeridiem = m[7]?.toLowerCase()
    const end = readTime(m[5], m[6], endMeridiem)
    let start = readTime(m[2], m[3], m[4]?.toLowerCase() ?? (endMeridiem && Number(m[2]) <= Number(m[5]) ? endMeridiem : undefined))
    if (start === null || end === null) return false
    if (!m[4] && !endMeridiem && start < 7 * 60 && end <= 12 * 60) start += 12 * 60
    const length = end - (start ?? 0)
    if (length < 15 || length > 12 * 60) return false
    out.start = start
    out.duration = out.duration ?? Math.round(length / 15) * 15
    return true
  }, 'time')

  // Time: "6pm", "at 6", "6:30 pm", "18:00", "at 18". A bare number such as "3 chapters" is not a time.
  if (out.start === undefined) take(/\s(?:at\s)?(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)(?=\s)/i, (m) => {
    const t = readTime(m[1], m[2], m[3].toLowerCase())
    if (t === null) return false
    out.start = t
    return true
  }, 'time')
  if (out.start === undefined) {
    take(/\s(?:at\s)?(\d{1,2})[:.](\d{2})(?=\s)/i, (m) => {
      const t = readTime(m[1], m[2], undefined)
      if (t === null) return false
      out.start = t
      return true
    }, 'time')
  }
  if (out.start === undefined) {
    take(/\sat\s(\d{1,2})(?=\s)/i, (m) => {
      const h = Number(m[1])
      if (h > 23) return false
      // "at 6" with no am or pm: the next 6 o'clock that makes sense during waking hours.
      out.start = (h >= 1 && h <= 7 ? h + 12 : h) * 60
      return true
    }, 'time')
  }

  // Day: "today", "tonight", "tomorrow", "monday", "on fri", "next friday". A weekly repeat already named its day.
  if (!out.day) take(/\s(today|tonight|tomorrow|tmrw)(?=\s)/i, (m) => {
    out.day = dayKey(/^to(day|night)$/i.test(m[1]) ? today : addDays(today, 1))
    if (/tonight/i.test(m[1]) && out.start === undefined) out.start = 19 * 60
    return true
  }, 'day')
  if (!out.day) {
    // "in 3 days", "in a week", "next week" (its Monday)
    take(/\s(?:in\s(\d{1,2}|a|one|two|three)\s(days?|weeks?)|(next\sweek))(?=\s)/i, (m) => {
      if (m[3]) {
        out.day = nextWeekday(1)
        return true
      }
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ({ a: 1, one: 1, two: 2, three: 3 } as Record<string, number>)[m[1].toLowerCase()]
      if (!n) return false
      out.day = dayKey(addDays(today, /^w/i.test(m[2]) ? n * 7 : n))
      return true
    }, 'day')
  }
  if (!out.day) {
    // Full names anywhere; short ones ("fri") only after "on" or "next", so "sun cream" stays a name.
    take(/\s(?:(on|next)\s)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?=\s)/i, (m) => {
      if (!m[1] && !m[2].toLowerCase().endsWith('day')) return false
      const want = weekdayIndex(m[2])
      if (want < 0) return false
      out.day = nextWeekday(want)
      return true
    }, 'day')
  }

  // A repeat with no day starts today, or on the next weekday for a weekday repeat.
  if (out.repeat && !out.day) {
    let first = today
    while (out.repeat === 'weekdays' && first.getDay() % 6 === 0) first = addDays(first, 1)
    out.day = dayKey(first)
  }

  // A time with no day means the next time it comes round.
  if (out.start !== undefined && !out.day) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes()
    out.day = dayKey(out.start > nowMinutes ? today : addDays(today, 1))
  }

  out.title = rest.replace(/\s+/g, ' ').trim().replace(/^[,.\-–\s]+|[,.\-–\s]+$/g, '')
  if (!out.title) return { title: text.trim() }
  if (marks.length) out.marks = marks.sort((a, b) => a.from - b.from)
  return out
}
