// A mind map inside a page: one main idea in the middle, with branches of ideas around it.
// Every idea keeps its own place on the canvas, so ideas can be dragged anywhere; "Tidy" lays them out neatly.

export type Shape = 'bubble' | 'box' | 'circle' | 'cloud' | 'plain'

export type MNode = {
  id: string
  text: string
  /** The idea this one branches from. Only the main idea has none. */
  parent?: string
  /** The middle of the idea on the canvas. The main idea starts at 0, 0. */
  x: number
  y: number
  /** One of the eight bubble colours; left out, a branch takes the colour of the idea it grows from. */
  color?: number
  shape?: Shape
  /** A sticker shown before the words. */
  icon?: string
  /** Ideas under this one are hidden. */
  fold?: boolean
  done?: boolean
  /** Also a task in the planner. */
  task?: string
  /** A branch drawn by hand: its points, flat x, y pairs, measured from where it leaves the idea above (0, 0) to where it reaches this one (1, 0). */
  path?: number[]
}

/** A pen line. With `on`, its points are measured from that idea's middle, so it travels with it; without, they sit on the canvas. */
export type Stroke = { id: string; pts: number[]; color: number; w: number; on?: string }

/** A hand-drawn arrow joining two ideas on different branches; `path` is measured like a hand-drawn branch's. */
export type Link = { id: string; from: string; to: string; path: number[]; color: number }

/** `organic` (the default) is the hand-drawn look of a classic mind map: curved branches thick to thin, each word on its own line. */
export type Look = 'organic' | 'bubbles'

export type MindMap = { nodes: MNode[]; strokes?: Stroke[]; links?: Link[]; look?: Look }

/** Pen colours: -1 is ink (black on light paper, white on dark), 0 to 7 the bubble colours. */
export const INK = -1

export const SHAPES: { shape: Shape; label: string }[] = [
  { shape: 'bubble', label: 'Bubble' },
  { shape: 'box', label: 'Box' },
  { shape: 'circle', label: 'Circle' },
  { shape: 'cloud', label: 'Cloud' },
  { shape: 'plain', label: 'Just words' },
]

export const STICKERS = ['💡', '⭐', '❗', '❓', '✅', '🔥', '❤️', '📌', '🎯', '⚠️', '💰', '📚', '🏃', '🛒', '🏠', '✈️']

/** Space between ideas: across from the idea a branch grows from, and down between ideas side by side. */
export const GAP_X = 70
export const ROW = 58

export const newId = () => Math.random().toString(36).slice(2, 10)

export const newMind = (text = ''): MindMap => ({ nodes: [{ id: newId(), text, x: 0, y: 0, shape: 'bubble' }] })

export const root = (m: MindMap) => m.nodes.find((n) => !n.parent) ?? m.nodes[0]
export const byId = (m: MindMap, id: string) => m.nodes.find((n) => n.id === id)
export const kids = (m: MindMap, id: string) => m.nodes.filter((n) => n.parent === id)

/** How far an idea is from the main idea: 0 for the main idea, 1 for its branches, and so on. */
export function depth(m: MindMap, id: string): number {
  let d = 0
  let n = byId(m, id)
  while (n?.parent && d < 100) {
    n = byId(m, n.parent)
    d++
  }
  return d
}

/** The idea and everything that branches from it. */
export function subtree(m: MindMap, id: string): Set<string> {
  const out = new Set([id])
  let grew = true
  while (grew) {
    grew = false
    for (const n of m.nodes)
      if (n.parent && out.has(n.parent) && !out.has(n.id)) {
        out.add(n.id)
        grew = true
      }
  }
  return out
}

/** The colour an idea shows: its own, else the one of the idea it grows from; main branches take turns through the colours. */
export function colorOf(m: MindMap, id: string): number {
  const r = root(m)
  let n = byId(m, id)
  while (n) {
    if (n.color !== undefined) return n.color
    if (!n.parent) return 0
    if (n.parent === r.id) return (kids(m, r.id).indexOf(n) + 1) % 8
    n = byId(m, n.parent)
  }
  return 0
}

/** Which side of the main idea a branch grows on: 1 right, -1 left. */
export function sideOf(m: MindMap, id: string): 1 | -1 {
  const r = root(m)
  let n = byId(m, id)
  while (n?.parent && n.parent !== r.id) n = byId(m, n.parent)
  if (!n || !n.parent) return 1
  return n.x >= r.x ? 1 : -1
}

/** A rough width of an idea on the canvas, from its words; good enough to keep ideas apart. */
export function widthOf(n: MNode, isRoot = false): number {
  if (n.shape === 'circle') return isRoot ? 130 : 96
  const longest = Math.max(...(n.text || 'Idea').split('\n').map((l) => l.length))
  const w = Math.min(isRoot ? 260 : 220, Math.max(isRoot ? 130 : 84, longest * (isRoot ? 10 : 8) + 36)) + (n.icon ? 24 : 0)
  return Math.round(w)
}

/** Ideas that are not tucked away under a folded idea. */
export function shown(m: MindMap): MNode[] {
  const hidden = new Set<string>()
  for (const n of m.nodes) if (n.fold) for (const k of subtree(m, n.id)) if (k !== n.id) hidden.add(k)
  return m.nodes.filter((n) => !hidden.has(n.id))
}

const near = (a: { x: number; y: number }, b: MNode, w: number) => Math.abs(a.x - b.x) < w && Math.abs(a.y - b.y) < ROW - 6

/** A free spot for a new idea growing from `parent`, beside it and below its other branches. */
export function spotFor(m: MindMap, parentId: string, side?: 1 | -1): { x: number; y: number; side: 1 | -1 } {
  const r = root(m)
  const p = byId(m, parentId) ?? r
  let s: 1 | -1
  if (side) s = side
  else if (p.id === r.id) {
    // Grow the main idea on whichever side has fewer branches, right first.
    const ks = kids(m, r.id)
    const right = ks.filter((k) => k.x >= r.x).length
    s = right <= ks.length - right ? 1 : -1
  } else s = sideOf(m, p.id)
  const siblings = kids(m, p.id).filter((k) => (k.x >= p.x ? 1 : -1) === s)
  const x = p.x + s * (widthOf(p, p.id === r.id) / 2 + GAP_X + 60)
  let y = siblings.length ? Math.max(...siblings.map((k) => k.y)) + ROW : p.y
  // Step down until nothing is in the way.
  const others = shown(m)
  for (let tries = 0; tries < 200 && others.some((o) => near({ x, y }, o, (widthOf(o) + 120) / 2)); tries++) y += ROW
  return { x: Math.round(x), y: Math.round(y), side: s }
}

/** The least used colour among the main branches, so each new branch stands out and keeps its colour. */
export function nextColor(m: MindMap): number {
  const used = kids(m, root(m).id).map((k) => colorOf(m, k.id))
  const order = [1, 2, 3, 4, 5, 6, 7, 0]
  return order.reduce((best, c) => (used.filter((u) => u === c).length < used.filter((u) => u === best).length ? c : best), order[0])
}

export function addChild(m: MindMap, parentId: string, at?: { x: number; y: number }, patch: Partial<MNode> = {}): { map: MindMap; id: string } {
  const id = newId()
  const spot = at ?? spotFor(m, parentId)
  const n: MNode = { id, text: '', parent: parentId, x: Math.round(spot.x), y: Math.round(spot.y), ...patch }
  if (parentId === root(m).id && n.color === undefined) n.color = nextColor(m)
  // A folded idea opens up to show the new one.
  const nodes = m.nodes.map((x) => (x.id === parentId && x.fold ? { ...x, fold: false } : x))
  return { map: { ...m, nodes: [...nodes, n] }, id }
}

/** A new idea just below this one, growing from the same idea. The main idea gets a branch instead. */
export function addSibling(m: MindMap, id: string): { map: MindMap; id: string } {
  const n = byId(m, id)
  if (!n?.parent) return addChild(m, id)
  const below = subtree(m, id)
  const bottom = Math.max(...m.nodes.filter((x) => below.has(x.id)).map((x) => x.y))
  const s = sideOf(m, id)
  // Push the ideas lower down on the same side out of the way.
  const sameSide = m.nodes.filter((x) => x.parent && !below.has(x.id) && x.y > n.y && sideOf(m, x.id) === s)
  const push = new Set(sameSide.map((x) => x.id))
  const moved: MindMap = { ...m, nodes: m.nodes.map((x) => (push.has(x.id) ? { ...x, y: x.y + ROW } : x)) }
  const newNode: MNode = { id: newId(), text: '', parent: n.parent, x: n.x, y: bottom + ROW }
  if (n.parent === root(m).id) newNode.color = nextColor(m)
  const parentIdx = moved.nodes.findIndex((x) => x.id === id)
  const nodes = [...moved.nodes]
  nodes.splice(parentIdx + 1, 0, newNode)
  return { map: { ...m, nodes }, id: newNode.id }
}

/** Remove an idea and everything that branches from it. The main idea stays. */
export function removeNode(m: MindMap, id: string): MindMap {
  const n = byId(m, id)
  if (!n?.parent) return m
  const gone = subtree(m, id)
  return dropGone({ ...m, nodes: m.nodes.filter((x) => !gone.has(x.id)) })
}

export const update = (m: MindMap, id: string, patch: Partial<MNode>): MindMap => ({
  ...m,
  nodes: m.nodes.map((n) => {
    if (n.id !== id) return n
    const out = { ...n, ...patch }
    // Firestore keeps no empty values.
    for (const k of Object.keys(out) as (keyof MNode)[]) if (out[k] === undefined) delete out[k]
    return out
  }),
})

/** Move an idea and everything that branches from it. */
export function moveBy(m: MindMap, id: string, dx: number, dy: number): MindMap {
  const all = subtree(m, id)
  return { ...m, nodes: m.nodes.map((n) => (all.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n)) }
}

/** Hang an idea (and its branches) from another idea. An idea cannot hang from one of its own branches. */
export function reparent(m: MindMap, id: string, to: string, at?: { x: number; y: number }): MindMap {
  const n = byId(m, id)
  if (!n?.parent || subtree(m, id).has(to) || n.parent === to) return m
  const without: MindMap = { ...m, nodes: m.nodes.map((x) => (x.id === id ? { ...x, parent: '__moving' } : x)) }
  const spot = at ?? spotFor(without, to)
  const r = root(m)
  // A main branch gets a colour of its own; an idea moved under another branch takes on that branch's colour.
  const color = to === r.id ? nextColor(without) : undefined
  const hung = {
    ...m,
    nodes: m.nodes.map((x) => {
      if (x.id === id) {
        const { color: _c, ...rest } = x
        return color === undefined ? (n.parent === r.id ? { ...rest, parent: to } : { ...x, parent: to }) : { ...rest, parent: to, color }
      }
      return x.id === to && x.fold ? { ...x, fold: false } : x
    }),
  }
  return moveBy(hung, id, spot.x - n.x, spot.y - n.y)
}

/** Lay every idea out neatly: branches spread down each side of the main idea, nothing overlapping. */
export function tidy(m: MindMap, sizeOf?: (n: MNode, isRoot?: boolean) => number): MindMap {
  const w = sizeOf ?? widthOf
  const r = root(m)
  const pos = new Map<string, { x: number; y: number }>()
  const isOpen = (id: string) => !byId(m, id)?.fold
  const height = new Map<string, number>()
  const measure = (id: string): number => {
    const ks = isOpen(id) ? kids(m, id) : []
    const h = ks.length ? Math.max(ROW, ks.reduce((s, k) => s + measure(k.id), 0)) : ROW
    height.set(id, h)
    return h
  }
  const place = (id: string, x: number, top: number, side: 1 | -1) => {
    const n = byId(m, id)!
    const h = height.get(id)!
    pos.set(id, { x, y: top + h / 2 })
    if (!isOpen(id)) return
    let y = top
    for (const k of kids(m, id)) {
      const kx = x + side * (w(n, n.id === r.id) / 2 + GAP_X + w(k) / 2)
      place(k.id, kx, y, side)
      y += height.get(k.id)!
    }
  }
  const ks = kids(m, r.id)
  const rightKids = ks.filter((k) => k.x >= r.x)
  const leftKids = ks.filter((k) => k.x < r.x)
  pos.set(r.id, { x: r.x, y: r.y })
  for (const [list, side] of [
    [rightKids, 1],
    [leftKids, -1],
  ] as [MNode[], 1 | -1][]) {
    // Keep the order the person sees, top to bottom.
    list.sort((a, b) => a.y - b.y)
    const total = list.reduce((s, k) => s + measure(k.id), 0)
    let y = r.y - total / 2
    for (const k of list) {
      place(k.id, r.x + side * (w(r, true) / 2 + GAP_X + 20 + w(k) / 2), y, side)
      y += height.get(k.id)!
    }
  }
  // Ideas folded away keep their place next to the idea they hang from.
  const out = m.nodes.map((n) => {
    const p = pos.get(n.id)
    return p ? { ...n, x: Math.round(p.x), y: Math.round(p.y) } : n
  })
  let tidied: MindMap = { ...m, nodes: out }
  for (const n of m.nodes) {
    if (!n.fold || !pos.has(n.id)) continue
    const p = pos.get(n.id)!
    const dx = p.x - n.x
    const dy = p.y - n.y
    for (const k of kids(m, n.id)) tidied = moveBy(tidied, k.id, dx, dy)
  }
  return tidied
}

/** The ideas as nested Markdown bullets, main idea first. */
export function mindMarkdown(m: MindMap): string {
  const r = root(m)
  const lines = [`**${r.icon ? `${r.icon} ` : ''}${r.text || 'Main idea'}**`]
  const walk = (id: string, d: number) => {
    for (const k of kids(m, id).sort((a, b) => a.y - b.y)) {
      const tick = k.done ? '[x] ' : ''
      lines.push(`${'  '.repeat(d)}- ${tick}${k.icon ? `${k.icon} ` : ''}${k.text.replace(/\n/g, ' ')}`)
      walk(k.id, d + 1)
    }
  }
  walk(r.id, 0)
  return lines.join('\n')
}

/** All the words in the map, for search. */
export const mindText = (m: MindMap) =>
  m.nodes
    .map((n) => n.text)
    .filter(Boolean)
    .join(' · ')

/** A fresh copy with new ids, for duplicating pages. */
export function copyMind(m: MindMap): MindMap {
  const ids = new Map(m.nodes.map((n) => [n.id, newId()]))
  const out: MindMap = {
    ...m,
    nodes: m.nodes.map((n) => {
      const c: MNode = { ...n, id: ids.get(n.id)! }
      if (n.parent) c.parent = ids.get(n.parent)
      delete c.task
      return c
    }),
  }
  if (m.strokes) out.strokes = m.strokes.map((st) => (st.on ? { ...st, id: newId(), on: ids.get(st.on)! } : { ...st, id: newId() }))
  if (m.links) out.links = m.links.map((l) => ({ ...l, id: newId(), from: ids.get(l.from)!, to: ids.get(l.to)! }))
  return out
}

// ---------- drawing by hand ----------

type P = { x: number; y: number }

/** A point as seen from the line a→b: a is (0, 0), b is (1, 0). The same drawing then bends, turns and stretches with its ends. */
export function toFrame(pts: P[], a: P, b: P): number[] {
  const ux = b.x - a.x
  const uy = b.y - a.y
  const l2 = ux * ux + uy * uy || 1
  const out: number[] = []
  for (const p of pts) {
    const px = p.x - a.x
    const py = p.y - a.y
    out.push(round3((px * ux + py * uy) / l2), round3((py * ux - px * uy) / l2))
  }
  return out
}

/** The drawing back on the canvas, for the line a→b. */
export function fromFrame(path: number[], a: P, b: P): P[] {
  const ux = b.x - a.x
  const uy = b.y - a.y
  const out: P[] = []
  for (let i = 0; i + 1 < path.length; i += 2) {
    const qx = path[i]
    const qy = path[i + 1]
    out.push({ x: a.x + qx * ux - qy * uy, y: a.y + qx * uy + qy * ux })
  }
  return out
}

const round3 = (v: number) => Math.round(v * 1000) / 1000
const round1 = (v: number) => Math.round(v * 10) / 10

/** Fewer points along the same line (Ramer–Douglas–Peucker), so drawings stay small to store. */
export function simplify(pts: P[], tol = 1.2): P[] {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    const a = pts[i]
    const b = pts[j]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    let far = -1
    let fd = tol
    for (let k = i + 1; k < j; k++) {
      // A closed shape starts and ends at one point: measure from that point instead.
      const d = len < 1e-6 ? Math.hypot(pts[k].x - a.x, pts[k].y - a.y) : Math.abs((pts[k].x - a.x) * dy - (pts[k].y - a.y) * dx) / len
      if (d > fd) {
        fd = d
        far = k
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([i, far], [far, j])
    }
  }
  return pts.filter((_, i) => keep[i])
}

export const flat = (pts: P[]) => pts.flatMap((p) => [round1(p.x), round1(p.y)])
export const unflat = (f: number[]): P[] => {
  const out: P[] = []
  for (let i = 0; i + 1 < f.length; i += 2) out.push({ x: f[i], y: f[i + 1] })
  return out
}

export const pathLength = (pts: P[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0)

/** A smooth SVG line through the points. */
export function smoothD(pts: P[]): string {
  if (!pts.length) return ''
  if (pts.length === 1) return `M${pts[0].x},${pts[0].y}l0.01,0`
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2
    const my = (pts[i].y + pts[i + 1].y) / 2
    d += `Q${pts[i].x.toFixed(1)},${pts[i].y.toFixed(1)} ${mx.toFixed(1)},${my.toFixed(1)}`
  }
  const l = pts[pts.length - 1]
  return `${d}L${l.x.toFixed(1)},${l.y.toFixed(1)}`
}

/** Points along a cubic curve from a to b that leaves a and reaches b sideways, like a branch growing out. */
export function curvePts(a: P, b: P, n = 20): P[] {
  const mx = (a.x + b.x) / 2
  const c1 = { x: mx, y: a.y }
  const c2 = { x: mx, y: b.y }
  const out: P[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    out.push({
      x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
      y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
    })
  }
  return out
}

/** An SVG outline of a line that is `w0` wide at its start and `w1` at its end: a branch, thick near the middle of the map and thin at its tip. */
export function taperD(pts: P[], w0: number, w1: number): string {
  if (pts.length < 2) return ''
  const total = pathLength(pts) || 1
  const left: P[] = []
  const right: P[] = []
  let run = 0
  for (let i = 0; i < pts.length; i++) {
    if (i) run += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    const a = pts[Math.max(0, i - 1)]
    const b = pts[Math.min(pts.length - 1, i + 1)]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy) || 1
    // Ease the width so the branch swells out of its idea, like a brush stroke.
    const t = run / total
    const w = (w0 + (w1 - w0) * (1 - (1 - t) * (1 - t))) / 2
    left.push({ x: pts[i].x - (dy / len) * w, y: pts[i].y + (dx / len) * w })
    right.push({ x: pts[i].x + (dy / len) * w, y: pts[i].y - (dx / len) * w })
  }
  return `${smoothD(left)}L${smoothD(right.reverse()).slice(1)}Z`.replace(/NaN/g, '0')
}

/** How thick a branch is where it leaves its idea and where it reaches the next one, by how far it is from the middle. */
export function branchWidths(d: number): [number, number] {
  if (d <= 1) return [16, 6]
  if (d === 2) return [6, 3.2]
  if (d === 3) return [3.4, 2]
  return [2.2, 1.6]
}

const strokeOk = (s: Stroke) => s.pts.length >= 2
const cleanObj = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}

/** A doodle on the map. Drawn close to an idea, it belongs to that idea and moves with it. */
export function addStroke(m: MindMap, pts: P[], color: number, w: number, on?: MNode): MindMap {
  const at = on ? { x: on.x, y: on.y } : { x: 0, y: 0 }
  const s: Stroke = cleanObj({ id: newId(), pts: flat(pts.map((p) => ({ x: p.x - at.x, y: p.y - at.y }))), color, w, on: on?.id })
  if (!strokeOk(s)) return m
  return { ...m, strokes: [...(m.strokes ?? []), s] }
}

/** Where a stroke's points are on the canvas. */
export function strokePts(m: MindMap, s: Stroke, posOf: (n: MNode) => P = (n) => n): P[] {
  const n = s.on ? byId(m, s.on) : undefined
  const at = n ? posOf(n) : { x: 0, y: 0 }
  return unflat(s.pts).map((p) => ({ x: p.x + at.x, y: p.y + at.y }))
}

/** The idea a doodle is drawn next to, if any: the nearest one whose middle is within `reach` of the doodle's middle. */
export function ownerFor(m: MindMap, pts: P[], reach = 110): MNode | undefined {
  if (!pts.length) return undefined
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  let best: MNode | undefined
  let bd = reach
  for (const n of shown(m)) {
    const d = Math.hypot(n.x - c.x, n.y - c.y)
    if (d < bd) {
      bd = d
      best = n
    }
  }
  return best
}

/** Move a doodle; dropped near an idea it belongs to it from then on. */
export function moveStroke(m: MindMap, id: string, dx: number, dy: number): MindMap {
  const s = m.strokes?.find((x) => x.id === id)
  if (!s) return m
  const pts = strokePts(m, s).map((p) => ({ x: p.x + dx, y: p.y + dy }))
  const rest = { ...m, strokes: m.strokes!.filter((x) => x.id !== id) }
  const moved = addStroke(rest, pts, s.color, s.w, ownerFor(rest, pts))
  // Keep its id and its place in the drawing order.
  const ns = moved.strokes![moved.strokes!.length - 1]
  return { ...m, strokes: m.strokes!.map((x) => (x.id === id ? { ...ns, id } : x)) }
}

export function removeStroke(m: MindMap, id: string): MindMap {
  return { ...m, strokes: (m.strokes ?? []).filter((s) => s.id !== id) }
}

/** Move the doodles that sit loose on the canvas, as when the whole map is dragged by its main idea. */
export function moveLoose(m: MindMap, dx: number, dy: number): MindMap {
  if (!m.strokes?.some((s) => !s.on)) return m
  return {
    ...m,
    strokes: m.strokes.map((s) => (s.on ? s : { ...s, pts: s.pts.map((v, i) => round1(v + (i % 2 ? dy : dx))) })),
  }
}

export function addLink(m: MindMap, from: string, to: string, path: number[], color: number): MindMap {
  if (from === to || !byId(m, from) || !byId(m, to)) return m
  const others = (m.links ?? []).filter((l) => !(l.from === from && l.to === to))
  return { ...m, links: [...others, { id: newId(), from, to, path, color }] }
}

export function removeLink(m: MindMap, id: string): MindMap {
  return { ...m, links: (m.links ?? []).filter((l) => l.id !== id) }
}

/** Drawings and arrows that belonged to ideas no longer there are taken away too. */
function dropGone(m: MindMap): MindMap {
  const ids = new Set(m.nodes.map((n) => n.id))
  const out: MindMap = { ...m }
  if (m.strokes) out.strokes = m.strokes.filter((s) => !s.on || ids.has(s.on))
  if (m.links) out.links = m.links.filter((l) => ids.has(l.from) && ids.has(l.to))
  return out
}

/** Which way an idea's word line runs from the idea it grows from: 1 to the right, -1 to the left. */
export function dirOf(m: MindMap, n: MNode): 1 | -1 {
  const p = n.parent ? byId(m, n.parent) : undefined
  if (!p) return 1
  return n.x >= p.x ? 1 : -1
}
