import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { updatedLabel, useCloud, type Cloud } from './useCloud'
import { applyPlan, cleanRule, describeRule, planSpread, readRule, type SpreadRule } from './spread'
import { cloudConfigured } from './firebase-config'
import { readQuickAdd, type QuickAdd } from './quickadd'
import { Notebook } from './Notebook'
import { NavBar } from './NavBar'
import { MindMapsHome } from './MindMapsHome'
import { isMindMapPage, noteToOpen, sectionOf, type Section } from './nav'
import { TEMPLATES } from './templates'
import { CloseDaySheet } from './CloseDaySheet'
import { TodayLine } from './TodayLine'
import { doneOn, leftovers } from './review'
import { isDayKey, isEmpty, newPage, type Journal } from './journal'
import { useJournalCloud, type SyncState } from './useJournalCloud'
import { GoogleG } from './GoogleG'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
} from '@dnd-kit/core'
import {
  addDays,
  dayKey,
  formatDuration,
  formatTime,
  freeStartAt,
  moveCopy,
  moveToDay,
  onDay,
  placeAt,
  PRIORITIES,
  REPEATS,
  byPriority,
  setRepeat,
  toggleDoneOn,
  resize,
  rollOver,
  schedule,
  setDay,
  setStart,
  unschedule,
  weekStart,
  type Priority,
  type Repeat,
  type Task,
  usualDuration,
  consistency,
  type Consistency,
} from './schedule'

const STORAGE_KEY = 'taskeex.tasks.v1'

/** Ticks a task done (or not) from the round check on its bubble, the way Todoist does. */
const TickContext = createContext<(ref: string) => void>(() => {})
/** The task just ticked, so only it plays the settle motion. */
const JustDoneContext = createContext<string | null>(null)

const PRIORITY_NAMES: Record<Priority, string> = { 1: 'Priority 1', 2: 'Priority 2', 3: 'Priority 3' }
const TRAY = 'tray'
/** Drop target id of a day's header: dropping there moves the task to that day and keeps its time. */
const HEAD = 'head:'
/** The edges that turn the week while a bubble is held on them: `page:-1` and `page:1`. */
const PAGE = 'page:'
/** How long a bubble rests on an edge before the week turns, and again for each further week. */
const PAGE_MS = 700
/** Drop target id of a day's "any time" lane: dropping there puts the task on that day with no set time. */
const ANY = 'any:'
const THEME_KEY = 'taskeex.theme'
const JOURNAL_KEY = 'taskeex.journal.v1'
const LAST_NOTE_KEY = 'taskeex.lastNote.v1'

function loadJournal(): Journal {
  try {
    return JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
const THEMES = ['system', 'light', 'dark'] as const
type Theme = (typeof THEMES)[number]
/** How long a bubble must be held over a day in the phone's strip before the grid switches to it. */
const SPRING_MS = 650
const DURATIONS = [15, 30, 60, 90, 120]
const DEFAULT_DURATION = 30
const UNDO_MS = 6000
/** Height of one hour on the time grid, in px. Keep in step with --hour in styles.css. */
const HOUR_H = 56
const HOURS = Array.from({ length: 24 }, (_, h) => h)
const PALETTE = 8
const PHONE = '(max-width: 760px)'
const PHONE_DAYS = 14

const px = (minutes: number) => (minutes * HOUR_H) / 60

/**
 * What the screen calls a task by. A repeating task shows once per day, so each copy is
 * named by the task and its day.
 */
const refOf = (t: Task) => (t.repeat && t.day ? `${t.id}@${t.day}` : t.id)
const idOf = (ref: string) => ref.split('@')[0]

/** The task a screen name points at; for a repeating task, its copy on that day. */
function findRef(tasks: Task[], ref: string | null): Task | undefined {
  if (!ref) return undefined
  const [id, day] = ref.split('@')
  const t = tasks.find((x) => x.id === id)
  return t && day && t.repeat ? { ...t, day, done: !!t.doneOn?.includes(day) } : t
}

/** How a repeat reads in a sentence, such as "every Friday". */
const repeatPhrase = (repeat: Repeat, day: string) =>
  repeat === 'daily' ? 'every day' : repeat === 'weekdays' ? 'every weekday' : `every ${weekday(day)}`

function loadTasks(): Task[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    // The first visit starts with one bubble that teaches the main move.
    return raw
      ? (JSON.parse(raw) as Task[])
      : [{ id: 'welcome', title: 'Drag me onto a time', duration: DEFAULT_DURATION }]
  } catch {
    return []
  }
}

/** A stable colour per task, so a bubble keeps its look wherever it goes. */
function colour(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 9973
  return h % PALETTE
}

const holds = (el: Element | null, x: number, y: number) => {
  if (!el) return false
  const r = el.getBoundingClientRect()
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
}

// Find the target under the pointer from where things are on screen right now, because the day
// headers stay put while the grid scrolls under them. The headers and the tray sit on top of
// the grid, so they win over a day column.
const collision: CollisionDetection = (args) => {
  const pt = args.pointerCoordinates
  if (!pt) return rectIntersection(args)
  const hits = args.droppableContainers.filter((c) => holds(c.node.current, pt.x, pt.y))
  const page = hits.find((h) => String(h.id).startsWith(PAGE))
  const head = hits.find((h) => String(h.id).startsWith(HEAD) || String(h.id).startsWith(ANY))
  const tray = hits.find((h) => h.id === TRAY)
  const inGrid = holds(document.querySelector('.grid-scroll'), pt.x, pt.y)
  const col = inGrid ? hits.find((h) => h !== head && h !== tray && h !== page) : undefined
  const hit = page ?? head ?? tray ?? col
  return hit ? [{ id: hit.id }] : []
}

type Undo = { message: string; previous: Task[] }
type Preview = { day: string; start: number }

function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const mq = window.matchMedia(PHONE)
    const onChange = () => setPhone(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return phone
}

const weekday = (day: string, style: 'long' | 'short' = 'long') =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: style })

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(loadTasks)
  const [now, setNow] = useState(() => new Date())
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()))
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [undo, setUndo] = useState<Undo | null>(null)
  const undoTimer = useRef<number | undefined>(undefined)
  const scroller = useRef<HTMLDivElement>(null)
  /** True while a bubble is held over a day's name or its "any time" lane. */
  const overTop = useRef(false)
  const spring = useRef<{ day: string | null; timer: number | undefined }>({ day: null, timer: undefined })
  /** The week edge a bubble rests on, and the timer that turns the week. */
  const paging = useRef<{ dir: number; timer: number | undefined }>({ dir: 0, timer: undefined })
  /** Which edge is filling its ring, and a count that restarts the ring after each turn. */
  const [pageArm, setPageArm] = useState<{ dir: number; n: number } | null>(null)
  /** The task that was just ticked done, for its short settle motion. */
  const [justDone, setJustDone] = useState<string | null>(null)
  const justDoneTimer = useRef<number | undefined>(undefined)
  /** A day column that glows for a moment after "Plan tomorrow". */
  const [glowDay, setGlowDay] = useState<string | null>(null)
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY) as Theme | null
      return saved && THEMES.includes(saved) ? saved : 'system'
    } catch {
      return 'system'
    }
  })

  // "system" leaves the choice to the device; the other two pin a theme on the page.
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      // not saved; the choice still holds for this visit
    }
  }, [theme])
  const isPhone = useIsPhone()
  const cloud = useCloud(tasks, setTasks)
  const [journal, setJournal] = useState<Journal>(loadJournal)
  /** The notebook page that is open (a day, or a free page), if any. */
  const [journalDay, setJournalDay] = useState<string | null>(null)
  /** The day being closed: what to do with the tasks that did not happen. */
  const [closingDay, setClosingDay] = useState<string | null>(null)
  const journalSync = useJournalCloud(cloud.account, journal, setJournal)
  /** The list of mind maps is showing (the Mind maps tab with no map open). */
  const [mapsHome, setMapsHome] = useState(false)
  const section = sectionOf(journal, journalDay, mapsHome)
  // The Notes tab goes back to the note last looked at.
  const lastNote = useRef<string | null>(localStorage.getItem(LAST_NOTE_KEY))
  useEffect(() => {
    if (!journalDay || isDayKey(journalDay) || !journal[journalDay] || isMindMapPage(journal, journalDay)) return
    lastNote.current = journalDay
    localStorage.setItem(LAST_NOTE_KEY, journalDay)
  }, [journalDay, journal])
  useEffect(() => {
    try {
      localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal))
    } catch {
      // kept for this visit only
    }
  }, [journal])
  const [accountOpen, setAccountOpen] = useState(false)
  const [spreadOpen, setSpreadOpen] = useState(false)
  /** An empty time that was tapped, waiting for the new task's name. */
  const [newAt, setNewAt] = useState<{ day: string; start: number } | null>(null)
  /** Which way the phone's day last changed by a swipe, for the slide-in. */
  const [slide, setSlide] = useState<'next' | 'prev' | null>(null)
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
    } catch {
      // Storage can be unavailable (private window); the app still works for this visit.
    }
  }, [tasks])

  // Keep the clock current, and bring rolling tasks forward when the app opens or the day changes.
  useEffect(() => {
    const tick = () => {
      setNow(new Date())
      setTasks((ts) => rollOver(ts))
    }
    tick()
    const timer = window.setInterval(tick, 60_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  // Open on the part of the day that matters: a little before now, and never earlier than 7:00.
  useLayoutEffect(() => {
    const minutes = Math.max(7 * 60, new Date().getHours() * 60 - 60)
    if (isPhone) {
      const col = document.querySelector<HTMLElement>('.col')
      const tray = document.querySelector<HTMLElement>('.tray')
      if (col && tray) window.scrollTo(0, col.offsetTop + px(minutes) - tray.offsetHeight)
    } else if (scroller.current) {
      scroller.current.scrollTop = px(minutes)
    }
  }, [isPhone])

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // A short press lifts the bubble, so a swipe still scrolls the page.
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  )

  const todayKey = dayKey(now)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const todayLeft = leftovers(tasks, todayKey)
  const todayLine = (
    <TodayLine
      tasks={tasks}
      today={todayKey}
      minutes={nowMinutes}
      leftCount={todayLeft.length}
      onOpen={(t) => setEditingId(refOf(t))}
      onCloseDay={() => setClosingDay(todayKey)}
      onPlanTomorrow={() => {
        const tomorrow = shiftKey(todayKey, 1)
        if (isPhone) setSlide('next')
        showDay(tomorrow)
        setGlowDay(tomorrow)
        window.setTimeout(() => setGlowDay((d) => (d === tomorrow ? null : d)), 1600)
      }}
    />
  )
  // A computer shows the week. A phone shows one day, picked from a strip that starts today.
  const stripStart = isPhone
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
    : addDays(weekStart(now), weekOffset * 7)
  const strip = useMemo(
    () => Array.from({ length: isPhone ? PHONE_DAYS : 7 }, (_, i) => dayKey(addDays(stripStart, i))),
    [stripStart.getTime(), isPhone],
  )
  const columns = isPhone ? [selectedDay] : strip

  const loose = tasks.filter((t) => !t.day).sort((a, b) => Number(!!a.done) - Number(!!b.done) || byPriority(a, b))
  const dragging = findRef(tasks, draggingId)
  const editing = findRef(tasks, editingId)

  /** Bring a day into view: the phone opens it, the computer turns to its week. */
  function showDay(day: string) {
    if (isPhone) setSelectedDay(day)
    else setWeekOffset(Math.round((weekStart(new Date(`${day}T00:00`)).getTime() - weekStart(now).getTime()) / (7 * 86_400_000)))
  }

  /** Switch to one of the four sections from the tab bar. */
  function goTo(to: Section) {
    if (to === 'tasks') {
      setMapsHome(false)
      setJournalDay(null)
    } else if (to === 'journal') {
      setMapsHome(false)
      // From the planner, the day being looked at; tapping Journal again goes to today.
      const day = section !== 'journal' && isPhone ? selectedDay : todayKey
      setJournalDay(day)
      showDay(day)
    } else if (to === 'notes') {
      setMapsHome(false)
      let key = noteToOpen(journal, lastNote.current)
      if (!key) {
        const made = newPage()
        key = made.key
        setJournal((j) => ({ ...j, [made.key]: made.page }))
      }
      setJournalDay(key)
    } else {
      setJournalDay(null)
      setMapsHome(true)
    }
  }

  /** Add a task typed in one line. "Gym tomorrow 6pm 1h" goes straight onto the calendar. */
  function addTyped(text: string, ignore: string[] = []): string {
    const { next, task, message } = withTyped(tasks, readQuickAdd(text, now, ignore))
    if (!task.day && !message) {
      setTasks(next)
      return task.id
    }
    change(next, message!)
    if (task.day) showDay(task.day)
    return task.id
  }

  /** Several lines pasted at once become several tasks, with one undo for all of them. */
  function addLines(lines: string[]) {
    let next = tasks
    let firstDay: string | undefined
    for (const line of lines) {
      const added = withTyped(next, readQuickAdd(line, now))
      next = added.next
      firstDay = firstDay && added.task.day ? (firstDay < added.task.day ? firstDay : added.task.day) : (firstDay ?? added.task.day)
    }
    change(next, `Added ${lines.length} tasks`)
    if (firstDay) showDay(firstDay)
  }

  /** A typed task added to `ts`: on its day and time if it named them, or as a bubble. */
  function withTyped(ts: Task[], q: QuickAdd): { next: Task[]; task: Task; message?: string } {
    const task = newTask(ts, q)
    const withTask = [...ts, task]
    if (!q.day) return { next: withTask, task }
    let next = q.start === undefined ? setDay(withTask, task.id, q.day) : placeAt(withTask, task.id, q.day, q.start)
    if (q.repeat) next = setRepeat(next, task.id, q.repeat)
    const placed = next.find((t) => t.id === task.id)!
    const when = placed.start === undefined ? ', any time' : ` at ${formatTime(placed.start)}`
    const message = q.repeat ? `Added, ${repeatPhrase(q.repeat, placed.day!)}${when}` : `Added to ${weekday(placed.day!)}${when}`
    return { next, task: placed, message }
  }

  /** A new task from what was typed: its name, length (or the usual one) and priority. */
  function newTask(ts: Task[], q: QuickAdd): Task {
    const task: Task = { id: crypto.randomUUID(), title: q.title, duration: q.duration ?? usualDuration(ts, q.title) ?? DEFAULT_DURATION, at: Date.now() }
    if (q.priority) task.priority = q.priority
    return task
  }

  /** Tick a task done, or untick it. A repeating task is ticked only on the day it is shown. */
  function toggleDone(task: Task) {
    const done = !task.done
    change(
      task.repeat && task.day ? toggleDoneOn(tasks, task.id, task.day) : tasks.map((t) => (t.id === task.id ? { ...t, done } : t)),
      done ? `Done: ${task.title}` : `Not done: ${task.title}`,
    )
    if (done) {
      navigator.vibrate?.(12)
      setJustDone(refOf(task))
      window.clearTimeout(justDoneTimer.current)
      justDoneTimer.current = window.setTimeout(() => setJustDone(null), 500)
    }
  }

  /** Add a task with this name at a time that was tapped on the calendar. */
  function addAt(text: string, day: string, wanted: number) {
    const q = readQuickAdd(text, now)
    const task = newTask(tasks, q)
    let next = placeAt([...tasks, task], task.id, day, wanted)
    if (q.repeat) next = setRepeat(next, task.id, q.repeat)
    change(next, `Added to ${weekday(day)} at ${formatTime(next.find((t) => t.id === task.id)!.start!)}`)
  }

  /** On a phone, a quick sideways swipe over the hours goes to the next or previous day. */
  const swipeHandlers = isPhone
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          const t = e.touches[0]
          swipe.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null
        },
        onTouchEnd: (e: React.TouchEvent) => {
          const start = swipe.current
          swipe.current = null
          if (!start || draggingId) return
          const t = e.changedTouches[0]
          const dx = t.clientX - start.x
          const dy = t.clientY - start.y
          if (Date.now() - start.t > 600 || Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return
          const i = strip.indexOf(selectedDay) + (dx < 0 ? 1 : -1)
          if (i < 0 || i >= strip.length) return
          setSlide(dx < 0 ? 'next' : 'prev')
          setSelectedDay(strip[i])
        },
      }
    : {}

  // While the undo toast shows, Ctrl+Z (or Cmd+Z) takes the change back too, as in Todoist.
  useEffect(() => {
    if (!undo) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || typingIn(e.target)) return
      e.preventDefault()
      setTasks(undo.previous)
      setUndo(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  /** Apply a change and offer to undo it for a few seconds. */
  function change(next: Task[], message: string) {
    setUndo({ message, previous: tasks })
    setTasks(next)
    window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS)
  }

  /** The time under the top edge of the lifted bubble, when it is held over a day column. */
  function landingOn(over: string | null, id: string): Preview | null {
    if (!over || over === TRAY || over.startsWith(HEAD) || over.startsWith(ANY)) return null
    const col = document.querySelector<HTMLElement>(`[data-col="${over}"]`)
    const lifted = document.querySelector<HTMLElement>('.lifted')
    if (!col || !lifted) return null
    const y = lifted.getBoundingClientRect().top - col.getBoundingClientRect().top
    return { day: over, start: freeStartAt(tasks, idOf(id), over, (y / HOUR_H) * 60) }
  }

  // Runs on every move, and again when the target under the bubble changes.
  function onDragMove(e: DragMoveEvent | DragOverEvent) {
    const over = e.over ? String(e.over.id) : null
    overTop.current = !!over && (over.startsWith(HEAD) || over.startsWith(ANY))
    // On a phone, holding a bubble over a day in the strip opens that day, so it can then be dropped on a time.
    const held = isPhone && over?.startsWith(HEAD) ? over.slice(HEAD.length) : null
    if (held !== spring.current.day) {
      window.clearTimeout(spring.current.timer)
      spring.current = { day: held, timer: held ? window.setTimeout(() => setSelectedDay(held), SPRING_MS) : undefined }
    }
    // Resting on the left or right edge of the week turns it, a week at a time, while the bubble stays there.
    const dir = over?.startsWith(PAGE) ? Number(over.slice(PAGE.length)) : 0
    if (dir !== paging.current.dir) {
      window.clearInterval(paging.current.timer)
      paging.current = {
        dir,
        timer: dir
          ? window.setInterval(() => {
              setWeekOffset((w) => w + dir)
              setPageArm((a) => ({ dir, n: (a?.n ?? 0) + 1 }))
              navigator.vibrate?.(6)
            }, PAGE_MS)
          : undefined,
      }
      setPageArm(dir ? { dir, n: 0 } : null)
    }
    const next = landingOn(e.over ? String(e.over.id) : null, String(e.active.id))
    setPreview((p) => (p?.day === next?.day && p?.start === next?.start ? p : next))
  }

  function endDrag() {
    window.clearTimeout(spring.current.timer)
    spring.current = { day: null, timer: undefined }
    window.clearInterval(paging.current.timer)
    paging.current = { dir: 0, timer: undefined }
    setPageArm(null)
    overTop.current = false
    setDraggingId(null)
    setPreview(null)
  }

  function onDragEnd(e: DragEndEvent) {
    const ref = String(e.active.id)
    const id = idOf(ref)
    const target = e.over ? String(e.over.id) : null
    // Measure before the lifted bubble leaves the screen.
    const landing = landingOn(target, ref)
    endDrag()
    const task = tasks.find((t) => t.id === id)
    /** The day the dragged copy was on. */
    const from = findRef(tasks, ref)?.day
    if (!task || !target || target.startsWith(PAGE)) return
    if (target === TRAY) {
      if (task.day) change(unschedule(tasks, id), `“${task.title}” is a bubble again`)
      return
    }
    let place: (ts: Task[], day: string) => Task[]
    let day: string
    if (target.startsWith(ANY)) {
      day = target.slice(ANY.length)
      place = (ts, d) => setDay(ts, id, d)
    } else if (target.startsWith(HEAD)) {
      day = target.slice(HEAD.length)
      place = (ts, d) => moveToDay(ts, id, d)
    } else {
      day = target
      place = (ts, d) => (landing ? placeAt(ts, id, d, landing.start) : schedule(ts, id, d))
    }
    const next = moveCopy(tasks, id, from ?? day, day, place)
    const placed = next.find((t) => t.id === id)!
    if (placed.day === task.day && placed.start === task.start) return
    const when = placed.start === undefined ? ', any time' : ` at ${formatTime(placed.start)}`
    change(
      next,
      placed.repeat && placed.day ? `Now ${repeatPhrase(placed.repeat, placed.day)}${when}` : `Moved to ${weekday(day)}${when}`,
    )
  }

  const first = new Date(`${strip[0]}T00:00`)
  const last = new Date(`${strip[strip.length - 1]}T00:00`)
  const range = `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`

  const heads = (
    <div className="heads">
      {!isPhone && <div className="gutter-head" />}
      {strip.map((key) => (
        <DayHead
          key={key}
          day={key}
          isToday={key === todayKey}
          selected={isPhone && key === selectedDay}
          count={onDay(tasks, key).filter((t) => !t.done).length}
          written={!!journal[key] && !isEmpty(journal[key].blocks)}
          onSelect={() => {
            setSlide(null)
            setSelectedDay(key)
          }}
        />
      ))}
    </div>
  )

  // Tasks for a day with no set time sit in a lane above the grid.
  const lane = (
    <div className="lane">
      {!isPhone && <div className="lane-label">Any time</div>}
      {columns.map((key) => (
        <AnyTime
          key={key}
          day={key}
          tasks={onDay(tasks, key).filter((t) => t.start === undefined)}
          draggingId={draggingId}
          onOpen={setEditingId}
        />
      ))}
    </div>
  )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      // The day names sit at the top edge of the grid. Aiming at one must not scroll the hours away.
      autoScroll={{ canScroll: () => !overTop.current }}
      onDragStart={(e) => {
        setDraggingId(String(e.active.id))
        navigator.vibrate?.(8)
      }}
      onDragMove={onDragMove}
      onDragOver={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
    >
      <TickContext.Provider
        value={(ref) => {
          const t = findRef(tasks, ref)
          if (t) toggleDone(t)
        }}
      >
      <JustDoneContext.Provider value={justDone}>
      <div className="app">
        <Tray
          tasks={loose}
          draggingId={draggingId}
          onAdd={addTyped}
          onAddLines={addLines}
          onOpen={setEditingId}
          hasAny={tasks.length > 0}
          theme={theme}
          onTheme={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length])}
          cloud={cloud}
          onAccount={() => setAccountOpen(true)}
          onSpread={() => setSpreadOpen(true)}
        >
          {isPhone && selectedDay === todayKey && todayLine}
          {isPhone && heads}
          {isPhone && lane}
        </Tray>

        <main className="calendar">
          {!isPhone && (
            <header className="week-bar">
              <h2>{range}</h2>
              <button className="ghost arrow" aria-label="Previous week" onClick={() => setWeekOffset((w) => w - 1)}>
                ‹
              </button>
              <button className="ghost arrow" aria-label="Next week" onClick={() => setWeekOffset((w) => w + 1)}>
                ›
              </button>
              {weekOffset !== 0 && (
                <button className="ghost today-btn" onClick={() => setWeekOffset(0)}>
                  Today
                </button>
              )}
              {weekOffset === 0 && todayLine}
            </header>
          )}
          {!isPhone && draggingId && (
            <>
              <PageEdge dir={-1} arm={pageArm} />
              <PageEdge dir={1} arm={pageArm} />
            </>
          )}
          <div className="grid-scroll" ref={scroller} {...swipeHandlers}>
            {!isPhone && (
              <div className="top">
                {heads}
                {lane}
              </div>
            )}
            <div className="grid" key={isPhone ? selectedDay : 'week'} data-slide={isPhone ? (slide ?? undefined) : undefined}>
              <div className="gutter" aria-hidden="true">
                {HOURS.slice(1).map((h) => (
                  <span key={h} style={{ top: px(h * 60) }}>
                    {h}:00
                  </span>
                ))}
              </div>
              {columns.map((key) => (
                <Column
                  key={key}
                  day={key}
                  isToday={key === todayKey}
                  glow={key === glowDay}
                  nowMinutes={now.getHours() * 60 + now.getMinutes()}
                  tasks={onDay(tasks, key).filter((t) => t.start !== undefined)}
                  draggingId={draggingId}
                  preview={
                    preview?.day === key && dragging
                      ? { ...dragging, start: preview.start }
                      : newAt?.day === key
                        ? { id: 'new', title: '', duration: DEFAULT_DURATION, start: newAt.start }
                        : undefined
                  }
                  onOpen={setEditingId}
                  onEmpty={(start) => setNewAt({ day: key, start })}
                  onResize={(ref, minutes) => {
                    const t = findRef(tasks, ref)
                    if (t) change(resize(tasks, t.id, minutes), `${t.title}: ${formatDuration(minutes)}`)
                  }}
                />
              ))}
            </div>
          </div>
        </main>
      </div>
      </JustDoneContext.Provider>
      </TickContext.Provider>

      <DragOverlay dropAnimation={null}>{dragging && <BubbleFace task={dragging} lifted />}</DragOverlay>

      {editing && (
        <Editor
          task={editing}
          lately={editing.repeat ? consistency(tasks.find((t) => t.id === editing.id)!, todayKey) : undefined}
          onClose={() => setEditingId(null)}
          onRename={(title) => setTasks((ts) => ts.map((t) => (t.id === editing.id ? { ...t, title } : t)))}
          onDuration={(d) => setTasks((ts) => resize(ts, editing.id, d))}
          onStart={(start) => setTasks((ts) => setStart(ts, editing.id, start))}
          onNoTime={() =>
            setTasks((ts) => {
              const day = ts.find((t) => t.id === editing.id)?.day
              return day ? setDay(ts, editing.id, day) : ts
            })
          }
          onRepeat={(repeat) =>
            setTasks((ts) => {
              // "Once" and "Every Sun" both mean the day being looked at, so the task moves its first day there.
              const here = editing.day && (!repeat || repeat === 'weekly')
              const moved = here ? ts.map((t) => (t.id === editing.id ? { ...t, day: editing.day } : t)) : ts
              return setRepeat(moved, editing.id, repeat)
            })
          }
          onRolling={(rolling) => setTasks((ts) => ts.map((t) => (t.id === editing.id ? { ...t, rolling } : t)))}
          onDone={() => {
            toggleDone(editing)
            setEditingId(null)
          }}
          today={todayKey}
          onMoveTo={(day) => {
            change(moveToDay(tasks, editing.id, day), `Moved to ${weekday(day)}`)
            showDay(day)
            setEditingId(null)
          }}
          onPriority={(priority) =>
            setTasks((ts) =>
              ts.map((t) => {
                if (t.id !== editing.id) return t
                const { priority: _p, ...rest } = t
                return priority ? { ...rest, priority } : rest
              }),
            )
          }
          onUnschedule={() => {
            change(unschedule(tasks, editing.id), `“${editing.title}” is a bubble again`)
            setEditingId(null)
          }}
          onDelete={() => {
            change(
              tasks.filter((t) => t.id !== editing.id),
              editing.repeat ? `Deleted “${editing.title}” on every day` : `Deleted “${editing.title}”`,
            )
            setEditingId(null)
          }}
        />
      )}

      {newAt && (
        <NewTaskSheet
          day={newAt.day}
          start={newAt.start}
          onClose={() => setNewAt(null)}
          onAdd={(text) => {
            addAt(text, newAt.day, newAt.start)
            setNewAt(null)
          }}
        />
      )}

      {mapsHome && !journalDay && (
        <MindMapsHome
          journal={journal}
          onOpen={(key) => {
            setMapsHome(false)
            setJournalDay(key)
          }}
          onNew={() => {
            const t = TEMPLATES.find((x) => x.id === 'mindmap')!
            const { key, page } = newPage(undefined, t.name)
            setJournal((j) => ({ ...j, [key]: { ...page, icon: t.icon, blocks: t.blocks() } }))
            setMapsHome(false)
            setJournalDay(key)
          }}
        />
      )}

      <NavBar current={section} onGo={goTo} />

      {journalDay && (
        <Notebook
          journal={journal}
          setJournal={setJournal}
          openKey={journalDay}
          sync={journalSync}
          onSignIn={cloud.configured && cloud.account === null ? () => setAccountOpen(true) : undefined}
          onOpen={(key) => {
            setJournalDay(key)
            if (isDayKey(key)) showDay(key)
          }}
          onClose={() => {
            // Closing a mind map goes back to the list of maps; anything else, to the planner.
            if (section === 'maps') setMapsHome(true)
            setJournalDay(null)
          }}
          todayKey={todayKey}
          doneOn={(day) => doneOn(tasks, day)}
          leftCount={(day) => leftovers(tasks, day).length}
          onCloseDay={(day) => setClosingDay(day)}
          onDay={(step) => {
            const next = dayKey(addDays(new Date(`${journalDay}T00:00`), step))
            setJournalDay(next)
            showDay(next)
          }}
          tasks={tasks}
          onMakeTask={addTyped}
          onTaskDone={(id) => setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))}
        />
      )}

      {closingDay && (
        <CloseDaySheet
          day={closingDay}
          isToday={closingDay === todayKey}
          left={leftovers(tasks, closingDay)}
          doneCount={doneOn(tasks, closingDay).length}
          onDone={(id) => setTasks((ts) => ts.map((t) => (t.id === id ? { ...t, done: true } : t)))}
          onTomorrow={(id) => setTasks((ts) => moveToDay(ts, id, dayKey(addDays(new Date(`${closingDay}T00:00`), 1))))}
          onLater={(id) => setTasks((ts) => unschedule(ts, id))}
          onDrop={(id) => {
            const t = tasks.find((x) => x.id === id)
            change(
              tasks.filter((x) => x.id !== id),
              `Dropped “${t?.title ?? ''}”`,
            )
          }}
          onAllTomorrow={() => {
            const tomorrow = dayKey(addDays(new Date(`${closingDay}T00:00`), 1))
            const left = leftovers(tasks, closingDay)
            change(
              left.reduce((ts, t) => moveToDay(ts, t.id, tomorrow), tasks),
              left.length === 1 ? 'Moved 1 task to tomorrow' : `Moved ${left.length} tasks to tomorrow`,
            )
            setClosingDay(null)
          }}
          onClose={() => setClosingDay(null)}
        />
      )}

      {accountOpen && <AccountSheet cloud={cloud} notebook={journalSync} onClose={() => setAccountOpen(false)} />}

      {spreadOpen && (
        <SpreadSheet
          tasks={tasks}
          choices={loose.filter((t) => !t.done)}
          now={now}
          onClose={() => setSpreadOpen(false)}
          onPlace={(plan) => {
            change(applyPlan(tasks, plan), plan.length === 1 ? 'Placed 1 task' : `Placed ${plan.length} tasks`)
            setSpreadOpen(false)
            // Show where the first one went.
            showDay(plan.map((p) => p.day).sort()[0])
          }}
        />
      )}

      {undo && (
        <div className="toast" role="status">
          <span>{undo.message}</span>
          <button
            onClick={() => {
              setTasks(undo.previous)
              setUndo(null)
            }}
          >
            Undo
          </button>
        </div>
      )}
    </DndContext>
  )
}

const markClass = (kind: string, priority?: Priority) => (kind === 'priority' && priority ? `qa-${kind} qa-p${priority}` : `qa-${kind}`)

/** The typed text with the words the box understood marked, drawn behind the input. */
function Highlighted({ text, marks, priority }: { text: string; marks: QuickAdd['marks'] & object; priority?: Priority }) {
  const out: React.ReactNode[] = []
  let at = 0
  for (const m of marks) {
    if (m.from < at) continue
    out.push(text.slice(at, m.from), <mark key={m.from} className={markClass(m.kind, priority)}>{text.slice(m.from, m.to)}</mark>)
    at = m.to
  }
  out.push(text.slice(at))
  // a trailing space keeps the mirror as wide as the input's text
  return <>{out}&nbsp;</>
}

/**
 * Under the task box: where a typed task will go, and each word that was understood.
 * Tapping a word keeps it as part of the name, so "Write daily report" can stay a name.
 */
function QuickHint({ q, onKeep }: { q: QuickAdd; onKeep: (word: string) => void }) {
  const marks = q.marks ?? []
  if (!marks.length) return null
  const day = q.day && new Date(`${q.day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
  const parts = [
    q.repeat ? repeatPhrase(q.repeat, q.day!) : day,
    q.start !== undefined ? formatTime(q.start) : q.day && 'any time',
    q.duration && formatDuration(q.duration),
    q.priority && PRIORITY_NAMES[q.priority],
  ].filter(Boolean)
  return (
    <div className="quick-hint" aria-live="polite">
      <p>
        <b>{q.title}</b> → {parts.join(' · ')}
      </p>
      <div className="qa-words">
        {marks.map((m) => (
          <button
            key={m.from}
            type="button"
            className={`qa-word ${markClass(m.kind, q.priority)}`}
            onClick={() => onKeep(m.text)}
            aria-label={`Keep “${m.text}” as part of the name`}
            title="Keep as part of the name"
          >
            {m.text} <span aria-hidden="true">✕</span>
          </button>
        ))}
      </div>
    </div>
  )
}

const shiftKey = (day: string, n: number) => dayKey(addDays(new Date(`${day}T00:00`), n))
/** The Monday after `day`. */
const nextMonday = (day: string) => shiftKey(day, ((8 - new Date(`${day}T00:00`).getDay()) % 7) || 7)

/** Whether a key press lands in a place where the person is typing. */
const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

function Tray(props: {
  tasks: Task[]
  draggingId: string | null
  hasAny: boolean
  onAdd: (title: string, ignore: string[]) => void
  onAddLines: (lines: string[]) => void
  onOpen: (id: string) => void
  theme: Theme
  onTheme: () => void
  cloud: Cloud
  onAccount: () => void
  onSpread: () => void
  children?: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: TRAY })
  const [text, setText] = useState('')
  /** Words tapped in the hint to keep as part of the name. */
  const [ignore, setIgnore] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  const mirror = useRef<HTMLDivElement>(null)
  const q = text.trim() ? readQuickAdd(text, undefined, ignore) : null
  const syncScroll = () => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft
  }
  useLayoutEffect(syncScroll)

  // Q opens the task box from anywhere, as in Todoist.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'q' || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <aside ref={setNodeRef} className={`tray${isOver ? ' over' : ''}`}>
      <div className="tray-top">
        <h1 className="wordmark">
          <i aria-hidden="true" />
          taskeex
        </h1>
        {props.cloud.configured && (
          <span className="acct-wide">
            <AccountButton cloud={props.cloud} onClick={props.onAccount} />
          </span>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const title = text.trim()
          if (!title) return
          props.onAdd(title, ignore)
          setText('')
          setIgnore([])
        }}
      >
        <span className="qa">
          {/* The same text drawn behind the box, so the words it understood can be highlighted as you type. */}
          <div className="qa-mirror" aria-hidden="true">
            <div className="qa-clip" ref={mirror}>
              <Highlighted text={text} marks={q?.marks ?? []} priority={q?.priority} />
            </div>
          </div>
          <input
            ref={input}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              if (!e.target.value.trim()) setIgnore([])
            }}
            onScroll={syncScroll}
            onSelect={syncScroll}
            onPaste={(e) => {
              const lines = e.clipboardData
                .getData('text')
                .split(/\r?\n/)
                .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|\[[ x]?\])\s+/i, '').trim())
                .filter(Boolean)
              if (lines.length < 2) return
              e.preventDefault()
              props.onAddLines(lines)
            }}
            placeholder="Add a task"
            aria-label="New task"
            enterKeyHint="done"
            autoComplete="off"
          />
        </span>
        {text.trim() && (
          <button type="submit" className="add" aria-label="Add task">
            +
          </button>
        )}
        <button
          type="button"
          className="ghost theme"
          onClick={props.onTheme}
          aria-label={`Theme: ${props.theme}. Change theme`}
          title={`Theme: ${props.theme}`}
        >
          <ThemeIcon theme={props.theme} />
        </button>
        {props.cloud.configured && (
          <span className="acct-narrow">
            <AccountButton cloud={props.cloud} onClick={props.onAccount} />
          </span>
        )}
      </form>
      {q && <QuickHint q={q} onKeep={(word) => setIgnore((w) => [...w, word])} />}
      <div className="bubbles">
        {props.tasks.map((t) => (
          <Bubble key={refOf(t)} task={t} hidden={refOf(t) === props.draggingId} onOpen={props.onOpen} />
        ))}
        {props.tasks.filter((t) => !t.done).length >= 2 && (
          <button type="button" className="spread-btn" onClick={props.onSpread}>
            <span aria-hidden="true">✦</span> Spread on calendar
          </button>
        )}
        {props.tasks.length === 0 && (
          <p className="hint">
            {props.hasAny ? 'Everything is on the calendar.' : 'Your tasks appear here as bubbles. Drag one onto a time, or type “Gym tomorrow 6pm” to put it straight there.'}
          </p>
        )}
      </div>
      {props.children}
    </aside>
  )
}

/** What the account needs from the person right now, if anything. */
const needsAttention = (cloud: Cloud) => !!cloud.account && (cloud.calendar === 'reconnect' || !!cloud.error)

function AccountButton({ cloud, onClick }: { cloud: Cloud; onClick: () => void }) {
  if (!cloud.account)
    // Signed out: a button that says what it does, so saving to the account is easy to find.
    return (
      <button type="button" className="signin-pill" onClick={onClick} title="Sign in with Google to save and sync">
        <GoogleG />
        <span>Sign in</span>
      </button>
    )
  const label = needsAttention(cloud) ? 'Account: needs attention' : `Account: ${cloud.account.email}`
  return (
    <button type="button" className="ghost theme account" onClick={onClick} aria-label={label} title={label}>
      <span className="avatar" aria-hidden="true">
        {(cloud.account.email[0] ?? '?').toUpperCase()}
      </span>
      <i className={needsAttention(cloud) ? 'dot warn' : 'dot'} aria-hidden="true" />
    </button>
  )
}

function AccountSheet({ cloud, notebook, onClose }: { cloud: Cloud; notebook: SyncState; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const { account } = cloud
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label="Account" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <strong className="sheet-title as-text">{account ? 'Your account' : 'Sync your tasks'}</strong>
          <button className="ghost" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        {!account ? (
          <>
            <p className="sheet-note">
              Sign in with Google to keep your tasks, journal, notebook pages and mind maps in your account, the
              same on your phone and computer, with reminders from Google Calendar. What is already here comes with
              you.
            </p>
            <p className="sheet-note small">
              Google may say it hasn't verified Taskeex. That is expected for a new app: tap Advanced, then Go to
              Taskeex.
            </p>
            <div className="sheet-actions">
              <button className="primary google" onClick={cloud.signIn} disabled={account === undefined}>
                <GoogleG /> Sign in with Google
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="row">
              <span>
                Signed in
                <small>{account.email}</small>
                {cloud.savedAt && <small className="when">{updatedLabel(cloud.savedAt)}</small>}
              </span>
              <span className="state ok">Syncing</span>
            </div>
            <div className="row">
              <span>
                Journal, notebook and mind maps
                <small>{NOTEBOOK_STATE[notebook]}</small>
              </span>
              <span className={notebook === 'waiting' ? 'state warn' : 'state ok'}>
                {notebook === 'synced' ? 'Saved' : notebook === 'saving' ? 'Saving' : notebook === 'waiting' ? 'Waiting' : 'This device'}
              </span>
            </div>
            <div className="row">
              <span>
                Google Calendar
                <small>
                  {cloud.calendar === 'reconnect'
                    ? 'Paused. Connect again to send your latest changes.'
                    : 'Tasks on a day appear in your "Taskeex" calendar.'}
                </small>
                {cloud.calendarAt && cloud.calendar !== 'working' && (
                  <small className="when">{updatedLabel(cloud.calendarAt)}</small>
                )}
              </span>
              {cloud.calendar === 'reconnect' ? (
                <button className="primary small" onClick={cloud.reconnect}>
                  Connect
                </button>
              ) : (
                <span className="state ok">{cloud.calendar === 'working' ? 'Sending' : 'Up to date'}</span>
              )}
            </div>
            <div className="sheet-actions">
              <button
                className="ghost"
                onClick={() => {
                  cloud.signOut()
                  onClose()
                }}
              >
                Sign out
              </button>
            </div>
          </>
        )}
        {cloud.error && (
          <p className="sheet-note error" role="alert">
            {cloud.error}
          </p>
        )}
      </div>
    </div>
  )
}

const NOTEBOOK_STATE: Record<SyncState, string> = {
  local: 'Kept on this device only.',
  saving: 'Saving your latest changes to your account.',
  synced: 'Saved in your account and on every device you sign in on.',
  waiting: 'Kept on this device. They will be saved to your account when the connection is back.',
}

const SUGGESTIONS = ['Every other day, 6 to 8 pm', 'One a day, evenings', 'Weekdays, mornings', 'Today']

/** Pick some bubbles, say in a few words how to spread them, see where they go, then place them. */
function SpreadSheet(props: {
  tasks: Task[]
  choices: Task[]
  now: Date
  onClose: () => void
  onPlace: (plan: { id: string; day: string; start: number }[]) => void
}) {
  const [picked, setPicked] = useState(() => new Set(props.choices.map((t) => t.id)))
  const [text, setText] = useState('')
  const [fromAI, setFromAI] = useState<{ text: string; rule: SpreadRule } | null>(null)
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const reading = readRule(text, props.now)
  const rule = fromAI?.text === text ? fromAI.rule : text.trim() && reading.understood ? reading.rule : null
  const ids = props.choices.filter((t) => picked.has(t.id)).map((t) => t.id)
  const plan = rule ? planSpread(props.tasks, ids, rule, props.now) : []
  const left = ids.length - plan.length
  const needsAI = !!text.trim() && !reading.understood && fromAI?.text !== text

  async function ask() {
    setAsking(true)
    setProblem(null)
    try {
      const { askGemini } = await import('./ai')
      const cleaned = cleanRule(await askGemini(text, props.now), props.now)
      if (cleaned) setFromAI({ text, rule: cleaned })
      else setProblem('Gemini could not make sense of that. Try saying the days and times.')
    } catch {
      setProblem('Gemini is not reachable right now. Try a simpler sentence, like the ones above.')
    } finally {
      setAsking(false)
    }
  }

  const titleOf = (id: string) => props.tasks.find((t) => t.id === id)?.title ?? ''
  const dayName = (day: string) =>
    new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet spread" role="dialog" aria-label="Spread tasks" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <strong className="sheet-title as-text">Spread on calendar</strong>
          <button className="ghost" aria-label="Close" onClick={props.onClose}>
            ✕
          </button>
        </div>
        <div className="chips wrap" role="group" aria-label="Tasks to spread">
          {props.choices.map((t) => {
            const on = picked.has(t.id)
            return (
              <button
                key={t.id}
                className={on ? 'chip on' : 'chip'}
                aria-pressed={on}
                onClick={() =>
                  setPicked((p) => {
                    const next = new Set(p)
                    if (on) next.delete(t.id)
                    else next.add(t.id)
                    return next
                  })
                }
              >
                {t.title}
              </button>
            )
          })}
        </div>
        <form
          className="spread-ask"
          onSubmit={(e) => {
            e.preventDefault()
            if (needsAI && cloudConfigured) void ask()
            else if (plan.length) props.onPlace(plan)
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="How? e.g. every other day 6 to 8 pm"
            aria-label="How to spread them"
            enterKeyHint="go"
            autoComplete="off"
            autoFocus={!window.matchMedia(PHONE).matches}
          />
        </form>
        {!text.trim() && (
          <div className="suggestions">
            {SUGGESTIONS.map((x) => (
              <button key={x} type="button" className="ghost" onClick={() => setText(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        {rule && (
          <div className="plan" aria-live="polite">
            <p className="understood">{describeRule(rule, props.now)}</p>
            <ol>
              {plan.map((p) => (
                <li key={p.id}>
                  <span>{titleOf(p.id)}</span>
                  <time>
                    {dayName(p.day)}, {formatTime(p.start)}
                  </time>
                </li>
              ))}
            </ol>
            {left > 0 && <p className="sheet-note">{left === 1 ? '1 task does not fit' : `${left} tasks do not fit`} and stays a bubble.</p>}
          </div>
        )}
        {needsAI && (
          <p className="sheet-note">
            {cloudConfigured ? (
              <button type="button" className="ghost ai" onClick={ask} disabled={asking}>
                {asking ? 'Asking Gemini…' : '✦ Ask Gemini what that means'}
              </button>
            ) : (
              'Not sure what that means. Try saying the days and times, like the examples.'
            )}
          </p>
        )}
        {problem && (
          <p className="sheet-note error" role="alert">
            {problem}
          </p>
        )}
        <div className="sheet-actions">
          <button className="primary" disabled={!plan.length} onClick={() => props.onPlace(plan)}>
            {plan.length ? (plan.length === 1 ? 'Place 1 task' : `Place ${plan.length} tasks`) : 'Place tasks'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Naming a task for an empty time that was tapped on the calendar. */
function NewTaskSheet(props: { day: string; start: number; onClose: () => void; onAdd: (text: string) => void }) {
  const [text, setText] = useState('')
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const when = `${new Date(`${props.day}T00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })} at ${formatTime(props.start)}`
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" role="dialog" aria-label={`New task, ${when}`} onClick={(e) => e.stopPropagation()}>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (text.trim()) props.onAdd(text)
          }}
        >
          <div className="sheet-head">
            <input
              className="sheet-title"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="New task"
              aria-label="Task name"
              enterKeyHint="done"
              autoComplete="off"
              autoFocus
            />
            <button type="button" className="ghost" aria-label="Close" onClick={props.onClose}>
              ✕
            </button>
          </div>
          <p className="sheet-note">{when}. Add a length if you like, such as “1h”.</p>
          <div className="sheet-actions">
            <button type="submit" className="primary" disabled={!text.trim()}>
              Add
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function DayHead(props: {
  day: string
  isToday: boolean
  selected: boolean
  count: number
  written?: boolean
  onSelect: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: HEAD + props.day })
  const cls = ['head', isOver && 'over', props.isToday && 'today', props.selected && 'selected'].filter(Boolean).join(' ')
  return (
    <button
      ref={setNodeRef}
      className={cls}
      onClick={props.onSelect}
      aria-label={`${weekday(props.day)} ${Number(props.day.slice(8))}, ${props.count} to do`}
    >
      <span>{weekday(props.day, 'short')}</span>
      <b>{Number(props.day.slice(8))}</b>
      <i className={props.count ? 'dot on' : 'dot'} aria-hidden="true" />
      {props.written && <i className="pen" aria-hidden="true" title="Journal written" />}
    </button>
  )
}

function ThemeIcon({ theme }: { theme: Theme }) {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const }
  if (theme === 'light')
    return (
      <svg {...common} aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    )
  if (theme === 'dark')
    return (
      <svg {...common} aria-hidden="true">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
      </svg>
    )
  // follows the device: half light, half dark
  return (
    <svg {...common} aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </svg>
  )
}

function AnyTime(props: { day: string; tasks: Task[]; draggingId: string | null; onOpen: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: ANY + props.day })
  return (
    <div ref={setNodeRef} className={isOver ? 'any over' : 'any'}>
      {props.tasks.map((t) => (
        <Bubble key={refOf(t)} task={t} hidden={refOf(t) === props.draggingId} onOpen={props.onOpen} />
      ))}
      {props.tasks.length === 0 && <span className="any-hint">Any time</span>}
    </div>
  )
}

/** An edge of the week that turns it while a bubble rests there; its ring fills before each turn. */
function PageEdge({ dir, arm }: { dir: number; arm: { dir: number; n: number } | null }) {
  const { setNodeRef } = useDroppable({ id: `${PAGE}${dir}` })
  const armed = arm?.dir === dir
  return (
    <div
      ref={setNodeRef}
      className={`page-edge ${dir < 0 ? 'prev' : 'next'}${armed ? ' armed' : ''}`}
      title={dir < 0 ? 'Hold here for last week' : 'Hold here for next week'}
      aria-hidden="true"
    >
      <span className="page-ring" key={armed ? arm!.n : 'idle'} style={{ animationDuration: `${PAGE_MS}ms` }}>
        {dir < 0 ? '‹' : '›'}
      </span>
    </div>
  )
}

function Column(props: {
  day: string
  isToday: boolean
  glow?: boolean
  nowMinutes: number
  tasks: Task[]
  draggingId: string | null
  preview?: Task
  onOpen: (id: string) => void
  onResize: (ref: string, minutes: number) => void
  onEmpty: (start: number) => void
}) {
  const { setNodeRef } = useDroppable({ id: props.day })
  return (
    <section
      ref={setNodeRef}
      data-col={props.day}
      className={['col', props.isToday && 'today', props.glow && 'glow'].filter(Boolean).join(' ')}
      onClick={(e) => {
        // Only a tap on empty time; tasks handle their own taps.
        if (e.target !== e.currentTarget) return
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top
        props.onEmpty(Math.min(Math.floor(((y / HOUR_H) * 60) / 15) * 15, 24 * 60 - 15))
      }}
    >
      {props.tasks.map((t) => (
        <Bubble key={refOf(t)} task={t} hidden={refOf(t) === props.draggingId} onOpen={props.onOpen} onResize={props.onResize} />
      ))}
      {props.preview && (
        <div className="slot" style={{ top: px(props.preview.start!), height: px(props.preview.duration) }}>
          <time>{formatTime(props.preview.start!)}</time>
        </div>
      )}
      {props.isToday && <div className="now" style={{ top: px(props.nowMinutes) }} aria-hidden="true" />}
    </section>
  )
}

/** A task, as a loose bubble in the tray or as a block on the time grid. */
/** A task, as a loose bubble in the tray or as a block on the time grid. */
function Bubble(props: {
  task: Task
  hidden: boolean
  onOpen: (id: string) => void
  onResize?: (ref: string, minutes: number) => void
}) {
  const { task } = props
  const tick = useContext(TickContext)
  const justDone = useContext(JustDoneContext) === refOf(task)
  const onGrid = task.start !== undefined
  // A done task on the grid stays where it happened, as the day's record. Untick it to move it again.
  const locked = onGrid && !!task.done
  const { setNodeRef, attributes, listeners } = useDraggable({ id: refOf(task), disabled: locked })
  /** The length while the bottom edge is being pulled. */
  const [stretch, setStretch] = useState<number | null>(null)
  const pull = useRef<{ y: number; from: number } | null>(null)
  const justPulled = useRef(false)
  const shown = stretch === null ? task : { ...task, duration: stretch }
  // Keeps a press on the edge from also starting a drag of the whole task.
  const keep = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={['bubble-btn', onGrid && 'block', stretch !== null && 'stretching', locked && 'locked', justDone && 'just-done']
        .filter(Boolean)
        .join(' ')}
      style={{
        opacity: props.hidden ? 0.25 : 1,
        ...(onGrid && { top: px(task.start!), height: px(shown.duration) }),
      }}
      onClick={() => {
        if (justPulled.current) justPulled.current = false
        else props.onOpen(refOf(task))
      }}
      // a long press on Android would otherwise open the browser's menu
      onContextMenu={(e) => e.preventDefault()}
    >
      <BubbleFace task={shown} onTick={() => tick(refOf(task))} />
      {onGrid && props.onResize && !locked && (
        <span
          className="grip"
          aria-hidden="true"
          onMouseDown={keep}
          onTouchStart={keep}
          onKeyDown={keep}
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            pull.current = { y: e.clientY, from: task.duration }
            setStretch(task.duration)
          }}
          onPointerMove={(e) => {
            if (!pull.current) return
            const minutes = pull.current.from + ((e.clientY - pull.current.y) / HOUR_H) * 60
            setStretch(Math.min(Math.max(15, Math.round(minutes / 15) * 15), 24 * 60 - task.start!))
          }}
          onPointerUp={() => {
            const from = pull.current?.from
            pull.current = null
            justPulled.current = true
            if (stretch !== null && stretch !== from) props.onResize!(refOf(task), stretch)
            setStretch(null)
          }}
          onPointerCancel={() => {
            pull.current = null
            setStretch(null)
          }}
        />
      )}
    </button>
  )
}

function BubbleFace({ task, lifted, onTick }: { task: Task; lifted?: boolean; onTick?: () => void }) {
  const cls = ['bubble', `c${colour(task.id)}`, lifted && 'lifted', task.done && 'done', task.priority && `p${task.priority}`]
    .filter(Boolean)
    .join(' ')
  // Keeps a press on the circle from lifting the bubble.
  const keep = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <span className={cls}>
      <span className="title">
        <span
          className="tick"
          aria-hidden="true"
          title={task.done ? 'Mark not done' : 'Mark done'}
          onMouseDown={keep}
          onTouchStart={keep}
          onPointerDown={keep}
          onClick={(e) => {
            e.stopPropagation()
            onTick?.()
          }}
        />
        {task.done && <span className="sr-only">Done: </span>}
        {task.priority && <span className="sr-only">{PRIORITY_NAMES[task.priority]}: </span>}
        {task.title}
        {task.repeat && (
          <span className="repeats" aria-label={`, repeats ${repeatPhrase(task.repeat, task.day ?? '')}`} title="Repeats">
            ↻
          </span>
        )}
      </span>
      {task.start !== undefined && !lifted ? (
        <time>
          {formatTime(task.start)} – {formatTime(task.start + task.duration)}
        </time>
      ) : (
        <small>{formatDuration(task.duration)}</small>
      )}
    </span>
  )
}

/** A repeating task's last two weeks as a quiet row of dots. A count, never a streak that can break. */
function Lately({ lately }: { lately: Consistency }) {
  const { days, done } = lately
  if (!days.length) return null
  const short = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
  return (
    <div className="lately" aria-label={`Done on ${done} of the last ${days.length} days`}>
      <span className="lately-dots" aria-hidden="true">
        {days.map((d) => (
          <i key={d.day} className={d.done ? 'on' : undefined} title={`${short(d.day)}${d.done ? ': done' : ''}`} />
        ))}
      </span>
      <small>
        {done} of the last {days.length === 1 ? 'day' : `${days.length} days`}
      </small>
    </div>
  )
}

/** The short name of a repeat on its button. */
const repeatLabel = (repeat: Repeat, day: string) =>
  repeat === 'daily' ? 'Every day' : repeat === 'weekdays' ? 'Weekdays' : `Every ${weekday(day, 'short')}`

function Editor(props: {
  task: Task
  onClose: () => void
  onRename: (title: string) => void
  onDuration: (minutes: number) => void
  onStart: (minutes: number) => void
  onNoTime: () => void
  onRolling: (rolling: boolean) => void
  onRepeat: (repeat: Repeat | undefined) => void
  onPriority: (priority: Priority | undefined) => void
  onMoveTo: (day: string) => void
  today: string
  /** For a repeating task: how its last days went. */
  lately?: Consistency
  onDone: () => void
  onUnschedule: () => void
  onDelete: () => void
}) {
  const { task } = props
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" role="dialog" aria-label="Task details" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <input
            className="sheet-title"
            value={task.title}
            aria-label="Task name"
            onChange={(e) => props.onRename(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && props.onClose()}
          />
          <button className="ghost" aria-label="Close" onClick={props.onClose}>
            ✕
          </button>
        </div>
        {task.day && (
          <div className="row">
            <span>
              Starts at
              <small>{new Date(`${task.day}T00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</small>
            </span>
            <span className="time-pick">
              {task.start !== undefined && (
                <button type="button" className="ghost" onClick={props.onNoTime}>
                  No time
                </button>
              )}
              <input
                type="time"
                aria-label="Start time"
                step={900}
                value={
                  task.start === undefined
                    ? ''
                    : `${String(Math.floor(task.start / 60)).padStart(2, '0')}:${String(task.start % 60).padStart(2, '0')}`
                }
                onChange={(e) => {
                  const [h, m] = e.target.value.split(':').map(Number)
                  if (!Number.isNaN(h) && !Number.isNaN(m)) props.onStart(h * 60 + m)
                }}
              />
            </span>
          </div>
        )}
        {!task.repeat && (
          <div className="chips" role="group" aria-label="Move to">
            {[
              ['Today', props.today],
              ['Tomorrow', shiftKey(props.today, 1)],
              ['Next week', nextMonday(props.today)],
            ]
              .filter(([, d]) => d !== task.day)
              .map(([label, d]) => (
                <button key={label} className="chip" onClick={() => props.onMoveTo(d)}>
                  {label}
                </button>
              ))}
          </div>
        )}
        <div className="chips" role="group" aria-label="Length">
          {DURATIONS.map((d) => (
            <button key={d} className={d === task.duration ? 'chip on' : 'chip'} onClick={() => props.onDuration(d)}>
              {formatDuration(d)}
            </button>
          ))}
        </div>
        {task.day && (
          <div className="chips" role="group" aria-label="Repeats">
            {[undefined, ...REPEATS].map((r) => (
              <button
                key={r ?? 'once'}
                className={r === task.repeat ? 'chip on' : 'chip'}
                aria-pressed={r === task.repeat}
                onClick={() => props.onRepeat(r)}
              >
                {r ? repeatLabel(r, task.day!) : 'Once'}
              </button>
            ))}
          </div>
        )}
        {task.repeat && props.lately && <Lately lately={props.lately} />}
        <div className="chips" role="group" aria-label="Priority">
          {[undefined, ...PRIORITIES].map((p) => (
            <button
              key={p ?? 'none'}
              className={[p === task.priority ? 'chip on' : 'chip', p && `prio p${p}`].filter(Boolean).join(' ')}
              aria-pressed={p === task.priority}
              aria-label={p ? PRIORITY_NAMES[p] : 'No priority'}
              title={p ? PRIORITY_NAMES[p] : 'No priority'}
              onClick={() => props.onPriority(p)}
            >
              {p ? (
                <>
                  <i className="flag" aria-hidden="true" />P{p}
                </>
              ) : (
                'No priority'
              )}
            </button>
          ))}
        </div>
        {!task.repeat && (
          <label className="row">
            <span>
              Rolling
              <small>Moves to today until it is done</small>
            </span>
            <input type="checkbox" checked={!!task.rolling} onChange={(e) => props.onRolling(e.target.checked)} />
          </label>
        )}
        <div className="sheet-actions">
          {task.day && (
            <button className="ghost" onClick={props.onUnschedule}>
              Take off calendar
            </button>
          )}
          <button className="ghost danger" onClick={props.onDelete}>
            Delete
          </button>
          <button className="primary" onClick={props.onDone}>
            {task.done ? 'Mark not done' : 'Mark done'}
          </button>
        </div>
      </div>
    </div>
  )
}
