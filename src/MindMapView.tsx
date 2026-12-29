import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MIND_TEMPLATES, mindFromTemplate } from './mindTemplates'
import { formatTime, type Task } from './schedule'
import {
  INK,
  SHAPES,
  STICKERS,
  addChild,
  addLink,
  addStroke,
  branchWidths,
  curvePts,
  fromFrame,
  moveLoose,
  moveStroke,
  ownerFor,
  pathLength,
  removeLink,
  removeStroke,
  simplify,
  smoothD,
  strokePts,
  taperD,
  toFrame,
  addSibling,
  byId,
  colorOf,
  depth,
  kids,
  moveBy,
  removeNode,
  reparent,
  root,
  shown,
  sideOf,
  subtree,
  tidy,
  update,
  widthOf,
  type MindMap,
  type MNode,
  type Shape,
} from './mindmap'

type Props = {
  map: MindMap
  /** `soft` changes (typing) are grouped into one undo step. */
  onChange: (m: MindMap, soft?: boolean) => void
  tasks?: Task[]
  onMakeTask?: (text: string) => string
  onTaskDone?: (id: string) => void
}

type View = { x: number; y: number; k: number }
type Pop = 'color' | 'shape' | 'sticker' | 'ready' | null
type Pt = { x: number; y: number }
/** move: drag ideas and the map. pen: draw. erase: rub out drawings. */
type Tool = 'move' | 'pen' | 'erase'

const PEN_W = { thin: 3, thick: 7 }

/** Distance from a point to the nearest part of a line through `pts`. */
function distTo(p: Pt, pts: Pt[]): number {
  let best = Infinity
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[Math.min(i + 1, pts.length - 1)]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const l2 = dx * dx + dy * dy
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)))
  }
  return best
}

/** The part of a line outside two boxes, so an arrow starts and stops at the edges of its ideas. */
function trimTo(raw: Pt[], a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): Pt[] {
  // Cut the line into short steps first, so it stops close to the edge.
  const pts: Pt[] = []
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i]
    const q = raw[i + 1]
    pts.push(p)
    if (!q) break
    const steps = Math.min(40, Math.floor(Math.hypot(q.x - p.x, q.y - p.y) / 5))
    for (let k = 1; k < steps; k++) pts.push({ x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps })
  }
  const inside = (p: Pt, r: typeof a) => Math.abs(p.x - r.x) < r.w / 2 + 6 && Math.abs(p.y - r.y) < r.h / 2 + 6
  let i = 0
  let j = pts.length - 1
  while (i < j - 1 && inside(pts[i], a)) i++
  while (j > i + 1 && inside(pts[j], b)) j--
  return pts.slice(i, j + 1)
}

const MIN_K = 0.25
const MAX_K = 2.5
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k))

/** The id of the idea under a point on screen, leaving out the ones in `skip`. */
function ideaAt(x: number, y: number, skip?: Set<string>): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    const id = (el as HTMLElement).closest?.<HTMLElement>('[data-mm-id]')?.dataset.mmId
    if (id && !skip?.has(id)) return id
  }
  return undefined
}

/** A mind map: ideas as bubbles joined by curved branches. Drag ideas anywhere, drop one on another to hang it there. */
export function MindMapView(props: Props) {
  const m = props.map
  const r = root(m)
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const [full, setFull] = useState(false)
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 })
  const [sel, setSel] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; text: string; fresh?: boolean; typed?: boolean } | null>(null)
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number; over?: string; set: Set<string> } | null>(null)
  /** A new idea being carried from the tools onto the map, in screen coordinates. */
  const [ghost, setGhost] = useState<{ x: number; y: number; over?: string } | null>(null)
  const [pop, setPop] = useState<Pop>(null)
  const [tool, setTool] = useState<Tool>('move')
  const [pen, setPen] = useState<{ color: number; w: number }>({ color: INK, w: PEN_W.thin })
  /** The line being drawn right now, on the canvas. */
  const [ink, setInk] = useState<Pt[] | null>(null)
  /** Drawings rubbed out in the gesture going on, taken away for good when it ends. */
  const [rubbed, setRubbed] = useState<Set<string>>(new Set())
  const [strokeDrag, setStrokeDrag] = useState<{ id: string; dx: number; dy: number } | null>(null)
  /** How big each idea really is on screen, in map units, so branches meet the words exactly. */
  const [sizes, setSizes] = useState<Map<string, { w: number; h: number }>>(new Map())
  const els = useRef(new Map<string, HTMLElement>())
  const organic = m.look !== 'bubbles'
  /** The edit already put in, so a late blur does not put it in twice. */
  const closed = useRef<object | null>(null)
  const closeEdit = () => {
    closed.current = editing
    setEditing(null)
  }
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<
    | { kind: 'pan'; sx: number; sy: number; v: View; moved: boolean }
    | { kind: 'pinch'; d: number; mx: number; my: number; v: View }
    | { kind: 'node'; id: string; sx: number; sy: number; moved: boolean; wasSel: boolean; pid: number }
    | { kind: 'ghost'; sx: number; sy: number; moved: boolean }
    | { kind: 'draw'; pid: number; pts: Pt[]; from?: string }
    | { kind: 'erase'; pid: number }
    | { kind: 'stroke'; id: string; pid: number; sx: number; sy: number; moved: boolean }
    | null
  >(null)
  const viewRef = useRef(view)
  viewRef.current = view
  const selected = sel ? byId(m, sel) : undefined
  const visibleNodes = shown(m)

  /** Show every idea, as big as fits. */
  const fitFor = (mm: MindMap, most = 1.15): View | null => {
    const el = canvas.current
    if (!el) return null
    const W = el.clientWidth
    const H = el.clientHeight
    const ns = shown(mm)
    const rt = root(mm)
    const xs = ns.flatMap((n) => [n.x - widthOf(n, n.id === rt.id) / 2, n.x + widthOf(n, n.id === rt.id) / 2])
    const ys = ns.flatMap((n) => [n.y - 30, n.y + 30])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const k = clampK(Math.min(most, (W - 48) / Math.max(1, x1 - x0), (H - 120) / Math.max(1, y1 - y0)))
    return { k, x: W / 2 - ((x0 + x1) / 2) * k, y: (H - 56) / 2 - ((y0 + y1) / 2) * k }
  }
  const fit = () => {
    const v = fitFor(props.map)
    if (v) setView(v)
  }

  // Measure the ideas after each change, so the branches and word lines fit them.
  useLayoutEffect(() => {
    let changed = false
    const next = new Map(sizes)
    for (const [id, el] of els.current) {
      const w = el.offsetWidth
      const h = el.offsetHeight
      const o = next.get(id)
      if (!o || Math.abs(o.w - w) > 0.5 || Math.abs(o.h - h) > 0.5) {
        next.set(id, { w, h })
        changed = true
      }
    }
    if (changed) setSizes(next)
  })

  // Fit when the map opens and when it goes full screen or back.
  useLayoutEffect(() => {
    fit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full])

  // Full screen: the page behind stays still.
  useEffect(() => {
    if (!full) return
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    box.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = before
    }
  }, [full])

  // Zoom with the wheel (pinch on a trackpad); in full screen the wheel also pans.
  useEffect(() => {
    const el = canvas.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const v = viewRef.current
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const rect = el.getBoundingClientRect()
        const px = e.clientX - rect.left
        const py = e.clientY - rect.top
        const k = clampK(v.k * Math.exp(-e.deltaY * 0.01))
        setView({ k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k })
      } else if (full) {
        e.preventDefault()
        setView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [full])

  // A popover closes when something else is pressed.
  useEffect(() => {
    if (!pop) return
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('.mm-pop, .mm-tool, .mm-ready-btn')) setPop(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [pop])

  // Undo can take away the selected idea.
  useEffect(() => {
    if (sel && !byId(m, sel)) setSel(null)
    if (editing && !byId(m, editing.id)) setEditing(null)
  }, [m, sel, editing])

  /** Keep an idea on screen, such as a new one being named: zoom out a little to show everything, or else pan. */
  const reveal = (n: { x: number; y: number }, mm: MindMap) => {
    const el = canvas.current
    if (!el) return
    const v = viewRef.current
    const off = (w: View) => {
      const sx = n.x * w.k + w.x
      const sy = n.y * w.k + w.y
      return sx < 70 || sx > el.clientWidth - 70 || sy < 50 || sy > el.clientHeight - 110
    }
    if (!off(v)) return
    const all = fitFor(mm, v.k)
    if (all && all.k >= Math.min(v.k, 0.5)) return setView(all)
    const sx = n.x * v.k + v.x
    const sy = n.y * v.k + v.y
    const pad = 90
    let { x, y } = v
    if (sx < pad) x += pad - sx
    if (sx > el.clientWidth - pad) x -= sx - (el.clientWidth - pad)
    if (sy < pad) y += pad - sy
    if (sy > el.clientHeight - pad - 50) y -= sy - (el.clientHeight - pad - 50)
    if (x !== v.x || y !== v.y) setView({ ...v, x, y })
  }

  /** The map with the words being typed put in. A new idea left empty is taken out again. */
  const withEdit = (base: MindMap = m): MindMap => {
    if (!editing) return base
    const text = editing.text.trim()
    if (!text && editing.fresh) return removeNode(base, editing.id)
    const n = byId(base, editing.id)
    if (!n || n.text === text) return base
    return update(base, editing.id, { text })
  }

  const finishEdit = () => {
    if (!editing || closed.current === editing) return
    const next = withEdit()
    if (editing.fresh && !editing.text.trim()) setSel(byId(m, editing.id)?.parent ?? null)
    closeEdit()
    if (next !== m) props.onChange(next)
    box.current?.focus({ preventScroll: true })
  }

  const startEdit = (id: string, text?: string) => {
    const n = byId(m, id)
    if (!n) return
    setSel(id)
    setPop(null)
    setEditing({ id, text: text ?? n.text, typed: text !== undefined })
  }

  /** Add an idea and start naming it. */
  const grow = (made: { map: MindMap; id: string }) => {
    closed.current = editing
    props.onChange(made.map)
    setSel(made.id)
    setEditing({ id: made.id, text: '', fresh: true })
    const n = byId(made.map, made.id)
    if (n) requestAnimationFrame(() => reveal(n, made.map))
  }

  const addIdea = (base = withEdit()) => {
    const from = sel && byId(base, sel) ? sel : root(base).id
    grow(addChild(base, from))
  }
  const addNext = (base = withEdit()) => {
    const from = sel && byId(base, sel) ? sel : root(base).id
    grow(addSibling(base, from))
  }

  const removeSel = () => {
    if (!selected?.parent) return
    props.onChange(removeNode(m, selected.id))
    setSel(selected.parent)
  }

  const taskOf = (n: MNode) => (n.task ? props.tasks?.find((t) => t.id === n.task) : undefined)
  const isDone = (n: MNode) => {
    const t = taskOf(n)
    return t ? !!t.done : !!n.done
  }
  const toggleDone = (n: MNode) => {
    const t = taskOf(n)
    if (t && props.onTaskDone) props.onTaskDone(t.id)
    else props.onChange(update(m, n.id, { done: !n.done || undefined }))
  }
  const plan = (n: MNode) => {
    if (!props.onMakeTask || !n.text.trim()) return
    const id = props.onMakeTask(n.text.replace(/\n/g, ' '))
    props.onChange(update(m, n.id, { task: id }))
  }

  const style = (patch: Partial<MNode>) => {
    if (!selected) return
    props.onChange(update(m, selected.id, patch))
  }

  // ---------- keys ----------

  const go = (dir: 'up' | 'down' | 'left' | 'right') => {
    if (!selected) return setSel(r.id)
    const n = selected
    const side = n.id === r.id ? 0 : sideOf(m, n.id)
    if (dir === 'up' || dir === 'down') {
      if (!n.parent) return
      const sibs = kids(m, n.parent)
        .filter((k) => n.parent !== r.id || sideOf(m, k.id) === side)
        .sort((a, b) => a.y - b.y)
      const i = sibs.findIndex((k) => k.id === n.id)
      const to = sibs[i + (dir === 'up' ? -1 : 1)]
      if (to) setSel(to.id)
      return
    }
    const outward = n.id === r.id ? (dir === 'right' ? 1 : -1) : side === (dir === 'right' ? 1 : -1) ? side : 0
    if (outward) {
      if (n.fold) return
      const ks = kids(m, n.id).filter((k) => n.id !== r.id || sideOf(m, k.id) === outward)
      if (ks.length) setSel(ks.sort((a, b) => Math.abs(a.y - n.y) - Math.abs(b.y - n.y))[0].id)
    } else if (n.parent) setSel(n.parent)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (editing || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const k = e.key
    if (k === 'Escape') {
      // With nothing to put away, Escape is left for the notebook.
      if (!pop && !sel && !full && tool === 'move') return
      if (pop) setPop(null)
      else if (tool !== 'move') setTool('move')
      else if (sel) setSel(null)
      else setFull(false)
      e.preventDefault()
      return
    }
    if (k === 'Tab') {
      e.preventDefault()
      addIdea()
    } else if (k === 'Enter') {
      e.preventDefault()
      if (!selected) setSel(r.id)
      else addNext()
    } else if ((k === 'Delete' || k === 'Backspace') && selected) {
      e.preventDefault()
      removeSel()
    } else if ((k === 'F2' || k === ' ') && selected) {
      e.preventDefault()
      startEdit(selected.id)
    } else if (k.startsWith('Arrow')) {
      e.preventDefault()
      go(k.slice(5).toLowerCase() as 'up')
    } else if (k.length === 1 && selected) {
      e.preventDefault()
      startEdit(selected.id, k)
    }
  }

  // ---------- pointer ----------

  const toWorld = (cx: number, cy: number) => {
    const rect = canvas.current!.getBoundingClientRect()
    return { x: (cx - rect.left - view.x) / view.k, y: (cy - rect.top - view.y) / view.k }
  }

  /** Whether this press draws: the pen tool is on, or it is a stylus such as an Apple Pencil. */
  const draws = (e: React.PointerEvent) => tool === 'pen' || (tool === 'move' && e.pointerType === 'pen')

  const onCanvasDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement
    if (t.closest('.mm-tools, .mm-corner, .mm-pop, .mm-penbar, .mm-fold, .mm-hint')) return
    const handHeld = tool !== 'move' || e.pointerType === 'pen'
    if (!handHeld && t.closest('[data-mm-id], [data-mm-stroke]')) return
    if (editing && t.closest('.mm-edit')) return
    canvas.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (editing) finishEdit()
    setPop(null)
    box.current?.focus({ preventScroll: true })
    const ps = [...pointers.current.values()]
    if (ps.length === 1 && (draws(e) || tool === 'erase')) {
      e.preventDefault()
      const at = toWorld(e.clientX, e.clientY)
      if (tool === 'erase') {
        gesture.current = { kind: 'erase', pid: e.pointerId }
        rubAt(at)
      } else {
        gesture.current = { kind: 'draw', pid: e.pointerId, pts: [at], from: ideaAt(e.clientX, e.clientY) }
        setInk([at])
      }
      return
    }
    if (ps.length >= 2) {
      // A second finger: stop drawing and pinch instead.
      setInk(null)
      setRubbed(new Set())
      const [a, b] = ps
      const rect = canvas.current!.getBoundingClientRect()
      gesture.current = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - rect.left, my: (a.y + b.y) / 2 - rect.top, v: view }
    } else gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: view, moved: false }
  }

  const onCanvasMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
    if (g?.kind === 'draw' && g.pid === e.pointerId) {
      const at = toWorld(e.clientX, e.clientY)
      const last = g.pts[g.pts.length - 1]
      if (Math.hypot(at.x - last.x, at.y - last.y) * view.k < 2) return
      g.pts.push(at)
      setInk([...g.pts])
      return
    }
    if (g?.kind === 'erase' && g.pid === e.pointerId) return rubAt(toWorld(e.clientX, e.clientY))
    if (g?.kind === 'pan') {
      const dx = e.clientX - g.sx
      const dy = e.clientY - g.sy
      if (!g.moved && Math.hypot(dx, dy) < 4) return
      g.moved = true
      setView({ ...g.v, x: g.v.x + dx, y: g.v.y + dy })
    } else if (g?.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()]
      if (!b) return
      const k = clampK((g.v.k * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, g.d))
      const rect = canvas.current!.getBoundingClientRect()
      const mx = (a.x + b.x) / 2 - rect.left
      const my = (a.y + b.y) / 2 - rect.top
      setView({ k, x: mx - ((g.mx - g.v.x) * k) / g.v.k, y: my - ((g.my - g.v.y) * k) / g.v.k })
    }
  }

  const onCanvasUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (g?.kind === 'draw' && g.pid === e.pointerId) finishInk(g, e)
    if (g?.kind === 'erase' && g.pid === e.pointerId) finishRub()
    if (g?.kind === 'pan' && !g.moved) setSel(null)
    if (pointers.current.size === 1 && g?.kind === 'pinch') {
      const [p] = [...pointers.current.values()]
      gesture.current = { kind: 'pan', sx: p.x, sy: p.y, v: viewRef.current, moved: true }
    } else if (!pointers.current.size) gesture.current = null
  }

  const onNodeDown = (e: React.PointerEvent, n: MNode) => {
    if (editing?.id === n.id) return
    if ((e.target as HTMLElement).closest('button')) return
    // Drawing and rubbing out start on the canvas, even over an idea.
    if (tool !== 'move' || e.pointerType === 'pen') return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const base = withEdit()
    if (editing && closed.current !== editing) {
      closeEdit()
      if (base !== m) props.onChange(base)
    }
    gesture.current = { kind: 'node', id: n.id, sx: e.clientX, sy: e.clientY, moved: false, wasSel: sel === n.id && !editing, pid: e.pointerId }
    setSel(n.id)
    setPop(null)
    box.current?.focus({ preventScroll: true })
  }

  const onNodeMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g?.kind !== 'node' || g.pid !== e.pointerId) return
    const dx = (e.clientX - g.sx) / view.k
    const dy = (e.clientY - g.sy) / view.k
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5) return
    g.moved = true
    const set = drag?.id === g.id ? drag.set : subtree(m, g.id)
    const node = byId(m, g.id)
    const over = node?.parent ? ideaAt(e.clientX, e.clientY, set) : undefined
    setDrag({ id: g.id, dx, dy, over, set })
  }

  const onNodeUp = (e: React.PointerEvent, n: MNode) => {
    const g = gesture.current
    if (g?.kind !== 'node' || g.pid !== e.pointerId) return
    gesture.current = null
    if (g.moved && drag) {
      if (drag.over && drag.over !== n.parent) props.onChange(reparent(m, n.id, drag.over))
      else if (!n.parent) props.onChange(moveLoose(moveBy(m, n.id, drag.dx, drag.dy), drag.dx, drag.dy))
      else props.onChange(moveBy(m, n.id, drag.dx, drag.dy))
      setDrag(null)
      return
    }
    setDrag(null)
    if (g.wasSel) startEdit(n.id)
  }

  // ---------- pen ----------

  const sizeOf = (n: MNode) => sizes.get(n.id) ?? { w: widthOf(n, !n.parent), h: n.parent ? 30 : 58 }
  /** A word sits on its own line, the end of its branch, as in a hand-drawn mind map. */
  const isLine = (n: MNode) => organic && !!n.parent && !n.shape

  /** Where a branch reaching this idea ends: the near end of its word line, or its middle. */
  const nearEnd = (n: MNode, at: Pt, dir: 1 | -1): Pt => {
    if (!isLine(n)) return at
    const z = sizeOf(n)
    return { x: at.x - (dir * z.w) / 2, y: at.y + z.h / 2 }
  }
  /** Where a branch leaves an idea: the end of its word line on the side the branch grows, or its middle. */
  const farEnd = (n: MNode, at: Pt, dir: 1 | -1): Pt => {
    if (!isLine(n)) return at
    const z = sizeOf(n)
    return { x: at.x + (dir * z.w) / 2, y: at.y + z.h / 2 }
  }

  /** Ends the drawn line: a line from an idea out into space grows a new branch there; from one idea to another, an arrow; anything else stays a drawing. */
  const finishInk = (g: { pts: Pt[]; from?: string }, e: React.PointerEvent) => {
    setInk(null)
    const pts = g.pts
    const len = pathLength(pts)
    const base = withEdit()
    const from = g.from ? byId(base, g.from) : undefined
    if (len * view.k < 6) {
      // Just a tap.
      if (from) {
        if (sel === from.id) startEdit(from.id)
        else setSel(from.id)
      } else setSel(null)
      return
    }
    const to = ideaAt(e.clientX, e.clientY)
    const end = pts[pts.length - 1]
    if (from && to && to !== from.id && byId(base, to)) {
      const tn = byId(base, to)!
      const color = pen.color >= 0 ? pen.color : colorOf(base, from.id)
      props.onChange(addLink(base, from.id, to, toFrame(simplify(pts, 1), from, tn), color))
      return
    }
    if (from && !to && len > 36 && Math.hypot(end.x - from.x, end.y - from.y) > 40) {
      // A new branch, just as it was drawn; the word goes on its end.
      const dir: 1 | -1 = end.x >= from.x ? 1 : -1
      const est = { w: 70, h: 28 }
      const at = organic ? { x: end.x + (dir * est.w) / 2, y: end.y - est.h / 2 } : end
      const patch: Partial<MNode> = {}
      if (pen.color >= 0) patch.color = pen.color
      const made = addChild(base, from.id, at, patch)
      const a = farEnd(from, from, dir)
      // Ease the start of the line onto the edge of the idea it grows from.
      const lineLen = len || 1
      let run = 0
      const shift = { x: a.x - pts[0].x, y: a.y - pts[0].y }
      const eased = pts.map((p, i) => {
        if (i) run += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y)
        const f = Math.max(0, 1 - run / (lineLen * 0.35)) ** 2
        return { x: p.x + shift.x * f, y: p.y + shift.y * f }
      })
      const path = toFrame(simplify(eased, 1), a, end)
      grow({ map: update(made.map, made.id, { path }), id: made.id })
      return
    }
    const clean = simplify(pts, 0.6)
    props.onChange(addStroke(base, clean, pen.color, pen.w, ownerFor(base, clean)))
  }

  /** What the eraser touches at this point: drawings, arrows, and the hand-drawn shape of a branch. */
  const rubAt = (p: Pt) => {
    const reach = 10 / view.k
    const hit = new Set(rubbed)
    for (const st of m.strokes ?? []) if (!hit.has(st.id) && distTo(p, strokePts(m, st)) < reach + st.w / 2) hit.add(st.id)
    for (const l of drawnLinks) if (!hit.has(l.id) && distTo(p, l.pts) < reach) hit.add(l.id)
    for (const b of drawnBranches) if (b.hand && !hit.has(`b:${b.id}`) && distTo(p, b.pts) < reach + 4) hit.add(`b:${b.id}`)
    if (hit.size !== rubbed.size) setRubbed(hit)
  }
  const finishRub = () => {
    if (!rubbed.size) return
    let next = m
    for (const id of rubbed) {
      if (id.startsWith('b:')) next = update(next, id.slice(2), { path: undefined })
      else if (next.strokes?.some((s) => s.id === id)) next = removeStroke(next, id)
      else next = removeLink(next, id)
    }
    setRubbed(new Set())
    props.onChange(next)
  }

  // A drawing can be picked up and moved; put down near an idea, it belongs to that idea.
  const onStrokeDown = (e: React.PointerEvent, id: string) => {
    if (tool !== 'move' || e.pointerType === 'pen') return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    gesture.current = { kind: 'stroke', id, pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false }
    setSel(null)
  }
  const onStrokeMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g?.kind !== 'stroke' || g.pid !== e.pointerId) return
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return
    g.moved = true
    setStrokeDrag({ id: g.id, dx: (e.clientX - g.sx) / view.k, dy: (e.clientY - g.sy) / view.k })
  }
  const onStrokeUp = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g?.kind !== 'stroke' || g.pid !== e.pointerId) return
    gesture.current = null
    if (g.moved && strokeDrag) props.onChange(moveStroke(m, g.id, strokeDrag.dx, strokeDrag.dy))
    setStrokeDrag(null)
  }

  // The ＋ Idea tool: tap to add, or carry it onto the map.
  const onGhostDown = (e: React.PointerEvent) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    gesture.current = { kind: 'ghost', sx: e.clientX, sy: e.clientY, moved: false }
  }
  const onGhostMove = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g?.kind !== 'ghost') return
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 6) return
    g.moved = true
    setGhost({ x: e.clientX, y: e.clientY, over: ideaAt(e.clientX, e.clientY) })
  }
  const onGhostUp = (e: React.PointerEvent) => {
    const g = gesture.current
    if (g?.kind !== 'ghost') return
    gesture.current = null
    setGhost(null)
    const base = withEdit()
    if (!g.moved) return addIdea(base)
    const rect = canvas.current!.getBoundingClientRect()
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return
    const over = ideaAt(e.clientX, e.clientY)
    if (over && byId(base, over)) return grow(addChild(base, over))
    // Dropped on empty space: it hangs from the nearest idea.
    const at = toWorld(e.clientX, e.clientY)
    const near = shown(base).sort((a, b) => Math.hypot(a.x - at.x, a.y - at.y) - Math.hypot(b.x - at.x, b.y - at.y))[0]
    grow(addChild(base, near?.id ?? root(base).id, at))
  }

  // ---------- drawing ----------

  const posOf = (n: MNode) => (drag && drag.set.has(n.id) ? { x: n.x + drag.dx, y: n.y + drag.dy } : { x: n.x, y: n.y })
  const visibleIds = new Set(visibleNodes.map((n) => n.id))

  /** Each branch as it is drawn on the canvas right now. */
  const drawnBranches = visibleNodes
    .filter((n) => n.parent && visibleIds.has(n.parent))
    .map((n) => {
      const p = byId(m, n.parent!)!
      const pa = posOf(p)
      const b0 = posOf(n)
      const dir: 1 | -1 = b0.x >= pa.x ? 1 : -1
      const a = farEnd(p, pa, dir)
      const b = nearEnd(n, b0, dir)
      const pts = n.path ? fromFrame(n.path, a, b) : organic ? curvePts(a, b) : curvePts(pa, b0)
      const under = isLine(n) ? [b, farEnd(n, b0, dir)] : null
      return { id: n.id, n, pts, under, hand: !!n.path, d: depth(m, n.id) }
    })

  const drawnLinks = (m.links ?? [])
    .filter((l) => visibleIds.has(l.from) && visibleIds.has(l.to))
    .map((l) => {
      const f = byId(m, l.from)!
      const t = byId(m, l.to)!
      const fa = posOf(f)
      const ta = posOf(t)
      const pts = trimTo(fromFrame(l.path, fa, ta), { ...fa, ...sizeOf(f) }, { ...ta, ...sizeOf(t) })
      return { id: l.id, color: l.color, pts }
    })

  const links = [
    ...drawnBranches.map(({ id, n, pts, under, d }) => {
      const [w0, w1] = organic ? branchWidths(d) : [d === 1 ? 7 : d === 2 ? 4 : 2.6, d === 1 ? 3.5 : 2]
      return (
        <g
          key={id}
          className={`mm-branch c${colorOf(m, id)}${rubbed.has(`b:${id}`) ? ' rubbed' : ''}${sel === id ? ' sel' : ''}`}
          onPointerDown={(e) => onNodeDown(e, n)}
          onPointerMove={onNodeMove}
          onPointerUp={(e) => onNodeUp(e, n)}
        >
          <path className="mm-link" d={taperD(pts, w0, w1)} />
          {under && <path className="mm-under" d={`M${under[0].x},${under[0].y}L${under[1].x},${under[1].y}`} strokeWidth={w1} />}
          <path className="mm-hit" d={smoothD(pts)} />
        </g>
      )
    }),
    ...drawnLinks.map((l) => {
      const n = l.pts.length
      if (n < 2) return null
      const tip = l.pts[n - 1]
      const back = l.pts[Math.max(0, n - 3)]
      const ang = Math.atan2(tip.y - back.y, tip.x - back.x)
      const head = (o: number) => `${tip.x - 12 * Math.cos(ang + o)},${tip.y - 12 * Math.sin(ang + o)}`
      return (
        <g key={l.id} className={`mm-arrow ${l.color >= 0 ? `c${l.color}` : 'ink'}${rubbed.has(l.id) ? ' rubbed' : ''}`}>
          <path d={smoothD(l.pts)} />
          <path d={`M${head(0.45)}L${tip.x},${tip.y}L${head(-0.45)}`} />
        </g>
      )
    }),
  ]

  const strokes = (m.strokes ?? []).map((st) => {
    let pts = strokePts(m, st, posOf)
    if (strokeDrag?.id === st.id) pts = pts.map((p) => ({ x: p.x + strokeDrag.dx, y: p.y + strokeDrag.dy }))
    else if (!st.on && drag && drag.id === r.id) pts = pts.map((p) => ({ x: p.x + drag.dx, y: p.y + drag.dy }))
    return (
      <path
        key={st.id}
        data-mm-stroke={st.id}
        className={`mm-stroke ${st.color >= 0 ? `c${st.color}` : 'ink'}${rubbed.has(st.id) ? ' rubbed' : ''}${tool === 'move' ? ' grab' : ''}`}
        d={smoothD(pts)}
        strokeWidth={st.w}
        onPointerDown={(e) => onStrokeDown(e, st.id)}
        onPointerMove={onStrokeMove}
        onPointerUp={onStrokeUp}
      />
    )
  })

  const nodes = visibleNodes.map((n) => {
    const isRoot = n.id === r.id
    const p = posOf(n)
    const d = Math.min(depth(m, n.id), 3)
    const shape: Shape = n.shape ?? 'bubble'
    const childCount = kids(m, n.id).length
    const t = taskOf(n)
    const line = isLine(n)
    const side = isRoot ? 1 : line && n.parent ? (p.x >= posOf(byId(m, n.parent) ?? n).x ? 1 : -1) : sideOf(m, n.id)
    const ed = editing?.id === n.id
    const lines = (ed ? editing!.text : n.text).split('\n')
    return (
      <div
        key={n.id}
        data-mm-id={n.id}
        ref={(el) => {
          if (el) els.current.set(n.id, el)
          else els.current.delete(n.id)
        }}
        className={[
          'mm-node',
          line && 'line',
          organic && isRoot && 'organic',
          `c${colorOf(m, n.id)}`,
          `s-${shape}`,
          `d${d}`,
          isRoot && 'root',
          isRoot && n.color === undefined && 'root-auto',
          sel === n.id && 'sel',
          (drag?.over === n.id || ghost?.over === n.id) && 'over',
          drag?.set.has(n.id) && 'lifted',
          isDone(n) && 'done',
          side < 0 && 'left',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ left: p.x, top: p.y }}
        onPointerDown={(e) => onNodeDown(e, n)}
        onPointerMove={onNodeMove}
        onPointerUp={(e) => onNodeUp(e, n)}
        onPointerCancel={() => {
          gesture.current = null
          setDrag(null)
        }}
        onDoubleClick={() => startEdit(n.id)}
      >
        {isDone(n) && !isRoot && <span className="mm-tick" aria-hidden="true">✓</span>}
        {n.icon && (
          <span className="mm-icon" aria-hidden="true">
            {n.icon}
          </span>
        )}
        {ed ? (
          <textarea
            className="mm-edit"
            autoFocus
            value={editing!.text}
            rows={lines.length}
            style={{ width: `${Math.max(5, ...lines.map((l) => l.length + 1))}ch` }}
            placeholder={isRoot ? 'Main idea' : 'Idea'}
            aria-label="Idea"
            onFocus={(e) => (editing!.typed ? e.currentTarget.setSelectionRange(9999, 9999) : e.currentTarget.select())}
            onChange={(e) => setEditing({ ...editing!, text: e.target.value })}
            onBlur={finishEdit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                if (editing!.fresh) {
                  props.onChange(removeNode(m, n.id))
                  setSel(n.parent ?? null)
                }
                closeEdit()
                box.current?.focus({ preventScroll: true })
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                finishEdit()
              } else if (e.key === 'Tab') {
                e.preventDefault()
                const base = withEdit()
                closeEdit()
                if (!byId(base, n.id)) return props.onChange(base)
                grow(e.shiftKey && n.parent ? addSibling(base, n.id) : addChild(base, n.id))
              }
            }}
          />
        ) : (
          <span className={`mm-text${n.text ? '' : ' empty'}`}>{n.text || (isRoot ? 'Main idea' : 'Idea')}</span>
        )}
        {t && (
          <span className="mm-task" title="Also a task in your planner">
            📅 {t.day ? `${new Date(`${t.day}T00:00`).toLocaleDateString(undefined, { weekday: 'short' })}${t.start !== undefined ? ` ${formatTime(t.start)}` : ''}` : 'Planned'}
          </span>
        )}
        {!isRoot && childCount > 0 && (
          <button
            type="button"
            className={`mm-fold${n.fold ? ' folded' : ''}${side < 0 ? ' left' : ''}`}
            aria-label={n.fold ? `Show ${childCount} hidden ideas` : 'Hide the ideas under this one'}
            title={n.fold ? 'Show' : 'Fold away'}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              props.onChange(update(m, n.id, { fold: !n.fold || undefined }))
            }}
          >
            {n.fold ? subtree(m, n.id).size - 1 : '−'}
          </button>
        )}
      </div>
    )
  })

  const canPlan = !!props.onMakeTask && !!selected?.parent && !!selected.text.trim() && !selected.task
  const empty = m.nodes.length === 1 && !r.text

  const map = (
    <div
      ref={box}
      className={`mm${full ? ' full' : ''}${organic ? ' organic' : ''} tool-${tool}`}
      tabIndex={0}
      onKeyDown={onKey}
      aria-label="Mind map. Tab adds an idea, Enter adds one next to it, arrows move between ideas."
    >
      <div
        ref={canvas}
        className="mm-canvas"
        style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.k}px ${24 * view.k}px` }}
        onPointerDown={onCanvasDown}
        onPointerMove={onCanvasMove}
        onPointerUp={onCanvasUp}
        onPointerCancel={onCanvasUp}
      >
        <div className="mm-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
          <svg className="mm-links" width="1" height="1" aria-hidden="true">
            {links}
            {strokes}
          </svg>
          {nodes}
          {ink && (
            <svg className="mm-links mm-ink" width="1" height="1" aria-hidden="true">
              <path className={`mm-stroke ${pen.color >= 0 ? `c${pen.color}` : 'ink'}`} d={smoothD(ink)} strokeWidth={pen.w} />
            </svg>
          )}
        </div>
        {empty && !editing && (
          <p className="mm-hint">
            Tap the main idea to name it, then press <b>＋ Idea</b>, or pick <b>Draw</b> and pull a branch out of it.{' '}
            <button type="button" className="mm-ready-btn" onClick={() => setPop((p) => (p === 'ready' ? null : 'ready'))}>
              Or start from a ready-made map
            </button>
          </p>
        )}
      </div>

      <div className="mm-corner">
        {full && (
          <button type="button" className="mm-cbtn mm-done" onClick={() => setFull(false)}>
            Close
          </button>
        )}
        <button type="button" className="mm-cbtn" aria-label="Zoom out" title="Zoom out" onClick={() => setView((v) => zoomAround(v, canvas.current, 1 / 1.25))}>
          −
        </button>
        <button type="button" className="mm-cbtn mm-pct" title="Show everything" onClick={fit}>
          {Math.round(view.k * 100)}%
        </button>
        <button type="button" className="mm-cbtn" aria-label="Zoom in" title="Zoom in" onClick={() => setView((v) => zoomAround(v, canvas.current, 1.25))}>
          +
        </button>
        {!full && (
        <button
            type="button"
            className="mm-cbtn mm-full"
            aria-label={full ? 'Leave full screen' : 'Full screen'}
            title={full ? 'Leave full screen' : 'Full screen'}
            onClick={() => {
              finishEdit()
              setFull((f) => !f)
            }}
          >
            {full ? (
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
        )}
      </div>

      {pop === 'ready' && empty && (
        <div className="mm-pop mm-pop-ready" role="dialog" aria-label="Ready-made maps">
          {MIND_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="mm-ready"
              title={t.question}
              onClick={() => {
                setPop(null)
                setSel(null)
                const made = mindFromTemplate(t)
                props.onChange({ ...made, look: m.look })
                const v = fitFor(made)
                if (v) setView(v)
              }}
            >
              <span aria-hidden="true">{t.icon}</span>
              <span>
                <b>{t.name}</b>
                <small>{t.from}</small>
              </span>
            </button>
          ))}
        </div>
      )}

      {pop && pop !== 'ready' && selected && (
        <div className={`mm-pop mm-pop-${pop}`} role="dialog" aria-label={pop === 'color' ? 'Colour' : pop === 'shape' ? 'Shape' : 'Sticker'}>
          {pop === 'color' && (
            <>
              {Array.from({ length: 8 }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  className={`mm-swatch c${i}${colorOf(m, selected.id) === i ? ' on' : ''}`}
                  aria-label={`Colour ${i + 1}`}
                  onClick={() => style({ color: i })}
                />
              ))}
              <button type="button" className="mm-swatch auto" title="Same as the branch" aria-label="Same colour as the branch" onClick={() => style({ color: undefined })}>
                ↺
              </button>
            </>
          )}
          {pop === 'shape' &&
            SHAPES.map((s) => (
              <button
                key={s.shape}
                type="button"
                className={`mm-shape-pick${(selected.shape ?? 'bubble') === s.shape ? ' on' : ''}`}
                onClick={() => style({ shape: s.shape === 'bubble' ? undefined : s.shape })}
              >
                <span className={`mm-mini s-${s.shape} c${colorOf(m, selected.id)}`} aria-hidden="true" />
                {s.label}
              </button>
            ))}
          {pop === 'sticker' && (
            <>
              {STICKERS.map((s) => (
                <button key={s} type="button" className={`mm-sticker${selected.icon === s ? ' on' : ''}`} onClick={() => style({ icon: s })}>
                  {s}
                </button>
              ))}
              <button type="button" className="mm-sticker none" aria-label="No sticker" onClick={() => style({ icon: undefined })}>
                ✕
              </button>
            </>
          )}
        </div>
      )}

      <div className="mm-tools" role="toolbar" aria-label="Mind map tools">
        <button
          type="button"
          className="mm-tool mm-add"
          title="Add an idea to the selected one, or drag it onto the map"
          onPointerDown={onGhostDown}
          onPointerMove={onGhostMove}
          onPointerUp={onGhostUp}
          onPointerCancel={() => {
            gesture.current = null
            setGhost(null)
          }}
        >
          <span aria-hidden="true">＋</span> Idea
        </button>
        <button type="button" className="mm-tool" title="Add an idea next to this one (Enter)" disabled={!selected?.parent} onClick={() => addNext()}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <rect x="2" y="2.5" width="14" height="5" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <rect x="2" y="10.5" width="14" height="5" rx="2.5" fill="currentColor" opacity=".35" />
          </svg>
          <span className="mm-label">Next to it</span>
        </button>
        <button
          type="button"
          className={`mm-tool${tool !== 'move' ? ' on' : ''}`}
          title="Draw by hand: pull a branch out of an idea, join two ideas with an arrow, or doodle anywhere"
          aria-pressed={tool !== 'move'}
          onClick={() => {
            finishEdit()
            setPop(null)
            setTool((t) => (t === 'move' ? 'pen' : 'move'))
          }}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M3 15l1-4 8-8 3 3-8 8-4 1zM10.5 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
          <span className="mm-label">Draw</span>
        </button>
        <span className="mm-sep" />
        <button type="button" className={`mm-tool${pop === 'color' ? ' on' : ''}`} title="Colour" disabled={!selected} onClick={() => setPop((p) => (p === 'color' ? null : 'color'))}>
          <span className={`mm-dot c${selected ? colorOf(m, selected.id) : 0}`} aria-hidden="true" />
          <span className="mm-label">Colour</span>
        </button>
        <button type="button" className={`mm-tool${pop === 'shape' ? ' on' : ''}`} title="Shape" disabled={!selected} onClick={() => setPop((p) => (p === 'shape' ? null : 'shape'))}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <circle cx="6" cy="7" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <rect x="8" y="8" width="8" height="8" rx="2" fill="currentColor" opacity=".35" />
          </svg>
          <span className="mm-label">Shape</span>
        </button>
        <button type="button" className={`mm-tool${pop === 'sticker' ? ' on' : ''}`} title="Sticker" disabled={!selected} onClick={() => setPop((p) => (p === 'sticker' ? null : 'sticker'))}>
          <span aria-hidden="true">{selected?.icon ?? '😀'}</span>
          <span className="mm-label">Sticker</span>
        </button>
        <span className="mm-sep" />
        <button type="button" className={`mm-tool${selected && isDone(selected) ? ' on' : ''}`} title="Mark done" disabled={!selected?.parent} onClick={() => selected && toggleDone(selected)}>
          <span aria-hidden="true">✓</span>
          <span className="mm-label">Done</span>
        </button>
        {props.onMakeTask && (
          <button type="button" className="mm-tool" title="Add to your planner as a task" disabled={!canPlan} onClick={() => selected && plan(selected)}>
            <span aria-hidden="true">📅</span>
            <span className="mm-label">Plan</span>
          </button>
        )}
        <button type="button" className="mm-tool" title="Delete the idea and what branches from it" disabled={!selected?.parent} onClick={removeSel}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="mm-label">Delete</span>
        </button>
        <span className="mm-sep" />
        <button
          type="button"
          className="mm-tool"
          title="Lay the ideas out neatly"
          disabled={m.nodes.length < 2}
          onClick={() => {
            const t = tidy(withEdit(), (n) => sizeOf(n).w)
            props.onChange(t)
            if (editing) closeEdit()
            const v = fitFor(t)
            if (v) setView(v)
          }}
        >
          <span aria-hidden="true">✨</span>
          <span className="mm-label">Tidy</span>
        </button>
        <button
          type="button"
          className="mm-tool"
          title={organic ? 'Show ideas as bubbles' : 'Hand-drawn look: curved branches, each word on its line'}
          onClick={() => props.onChange({ ...withEdit(), look: organic ? 'bubbles' : 'organic' })}
        >
          <span aria-hidden="true">{organic ? '🫧' : '🌿'}</span>
          <span className="mm-label">{organic ? 'Bubbles' : 'Hand-drawn'}</span>
        </button>
      </div>

      {tool !== 'move' && (
        <div className="mm-penbar" role="toolbar" aria-label="Pen">
          <button
            type="button"
            className={`mm-swatch ink${tool === 'pen' && pen.color === INK ? ' on' : ''}`}
            aria-label="Ink"
            onClick={() => {
              setTool('pen')
              setPen((p) => ({ ...p, color: INK }))
            }}
          />
          {[1, 2, 3, 4, 5, 6, 7, 0].map((c) => (
            <button
              key={c}
              type="button"
              className={`mm-swatch c${c}${tool === 'pen' && pen.color === c ? ' on' : ''}`}
              aria-label={`Colour ${c + 1}`}
              onClick={() => {
                setTool('pen')
                setPen((p) => ({ ...p, color: c }))
              }}
            />
          ))}
          <span className="mm-sep" />
          <button
            type="button"
            className={`mm-tool mm-width${pen.w === PEN_W.thick ? ' on' : ''}`}
            title={pen.w === PEN_W.thick ? 'Thick pen' : 'Thin pen'}
            onClick={() => {
              setTool('pen')
              setPen((p) => ({ ...p, w: p.w === PEN_W.thick ? PEN_W.thin : PEN_W.thick }))
            }}
          >
            <svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true">
              <path d="M3 12c4-7 8 3 16-6" fill="none" stroke="currentColor" strokeWidth={pen.w === PEN_W.thick ? 4.5 : 2} strokeLinecap="round" />
            </svg>
          </button>
          <button type="button" className={`mm-tool${tool === 'erase' ? ' on' : ''}`} title="Rub out drawings and arrows" onClick={() => setTool((t) => (t === 'erase' ? 'pen' : 'erase'))}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M7 15h8M3.5 10.5l6-6.5 5 5-5.5 6H6.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
            <span className="mm-label">Eraser</span>
          </button>
          <button type="button" className="mm-tool mm-add" onClick={() => setTool('move')}>
            Done
          </button>
        </div>
      )}

      {ghost && (
        <div className={`mm-ghost c${ghost.over ? colorOf(m, ghost.over) : 1}`} style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          Idea
        </div>
      )}
    </div>
  )

  if (!full) return map
  return (
    <>
      <div className="mm mm-away">
        <button type="button" className="pill" onClick={() => setFull(false)}>
          Mind map is open full screen
        </button>
      </div>
      {createPortal(map, document.body)}
    </>
  )
}

function zoomAround(v: View, el: HTMLElement | null, f: number): View {
  const W = el?.clientWidth ?? 0
  const H = el?.clientHeight ?? 0
  const k = clampK(v.k * f)
  return { k, x: W / 2 - ((W / 2 - v.x) * k) / v.k, y: H / 2 - ((H / 2 - v.y) * k) / v.k }
}
