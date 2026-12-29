import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatTime, type Task } from './schedule'
import {
  SHAPES,
  STICKERS,
  addChild,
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
type Pop = 'color' | 'shape' | 'sticker' | null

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
      if (!(e.target as HTMLElement).closest('.mm-pop, .mm-tool')) setPop(null)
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
      if (!pop && !sel && !full) return
      if (pop) setPop(null)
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

  const onCanvasDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-mm-id], .mm-tools, .mm-corner, .mm-pop')) return
    canvas.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (editing) finishEdit()
    setPop(null)
    box.current?.focus({ preventScroll: true })
    const ps = [...pointers.current.values()]
    if (ps.length >= 2) {
      const [a, b] = ps
      const rect = canvas.current!.getBoundingClientRect()
      gesture.current = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2 - rect.left, my: (a.y + b.y) / 2 - rect.top, v: view }
    } else gesture.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, v: view, moved: false }
  }

  const onCanvasMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const g = gesture.current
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
    if (g?.kind === 'pan' && !g.moved) setSel(null)
    if (pointers.current.size === 1 && g?.kind === 'pinch') {
      const [p] = [...pointers.current.values()]
      gesture.current = { kind: 'pan', sx: p.x, sy: p.y, v: viewRef.current, moved: true }
    } else if (!pointers.current.size) gesture.current = null
  }

  const onNodeDown = (e: React.PointerEvent, n: MNode) => {
    if (editing?.id === n.id) return
    if ((e.target as HTMLElement).closest('button')) return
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
      else props.onChange(moveBy(m, n.id, drag.dx, drag.dy))
      setDrag(null)
      return
    }
    setDrag(null)
    if (g.wasSel) startEdit(n.id)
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

  const links = visibleNodes
    .filter((n) => n.parent && visibleIds.has(n.parent))
    .map((n) => {
      const p = byId(m, n.parent!)!
      const a = posOf(p)
      const b = posOf(n)
      const mx = (a.x + b.x) / 2
      const d = depth(m, n.id)
      return (
        <path
          key={n.id}
          className={`mm-link c${colorOf(m, n.id)}`}
          d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`}
          strokeWidth={d === 1 ? 5 : d === 2 ? 3 : 2}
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
    const side = isRoot ? 1 : sideOf(m, n.id)
    const ed = editing?.id === n.id
    const lines = (ed ? editing!.text : n.text).split('\n')
    return (
      <div
        key={n.id}
        data-mm-id={n.id}
        className={[
          'mm-node',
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
      className={`mm${full ? ' full' : ''}`}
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
          </svg>
          {nodes}
        </div>
        {empty && !editing && (
          <p className="mm-hint">
            Tap the main idea to name it, then press <b>＋ Idea</b> or drag it onto the map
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

      {pop && selected && (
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
            const t = tidy(withEdit())
            props.onChange(t)
            if (editing) closeEdit()
            const v = fitFor(t)
            if (v) setView(v)
          }}
        >
          <span aria-hidden="true">✨</span>
          <span className="mm-label">Tidy</span>
        </button>
      </div>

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
