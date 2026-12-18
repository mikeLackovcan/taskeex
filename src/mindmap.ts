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
}

export type MindMap = { nodes: MNode[] }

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

const newId = () => Math.random().toString(36).slice(2, 10)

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
  return { map: { nodes: [...nodes, n] }, id }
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
  const moved: MindMap = { nodes: m.nodes.map((x) => (push.has(x.id) ? { ...x, y: x.y + ROW } : x)) }
  const newNode: MNode = { id: newId(), text: '', parent: n.parent, x: n.x, y: bottom + ROW }
  if (n.parent === root(m).id) newNode.color = nextColor(m)
  const parentIdx = moved.nodes.findIndex((x) => x.id === id)
  const nodes = [...moved.nodes]
  nodes.splice(parentIdx + 1, 0, newNode)
  return { map: { nodes }, id: newNode.id }
}

/** Remove an idea and everything that branches from it. The main idea stays. */
export function removeNode(m: MindMap, id: string): MindMap {
  const n = byId(m, id)
  if (!n?.parent) return m
  const gone = subtree(m, id)
  return { nodes: m.nodes.filter((x) => !gone.has(x.id)) }
}

export const update = (m: MindMap, id: string, patch: Partial<MNode>): MindMap => ({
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
  return { nodes: m.nodes.map((n) => (all.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n)) }
}

/** Hang an idea (and its branches) from another idea. An idea cannot hang from one of its own branches. */
export function reparent(m: MindMap, id: string, to: string, at?: { x: number; y: number }): MindMap {
  const n = byId(m, id)
  if (!n?.parent || subtree(m, id).has(to) || n.parent === to) return m
  const without: MindMap = { nodes: m.nodes.map((x) => (x.id === id ? { ...x, parent: '__moving' } : x)) }
  const spot = at ?? spotFor(without, to)
  const r = root(m)
  // A main branch gets a colour of its own; an idea moved under another branch takes on that branch's colour.
  const color = to === r.id ? nextColor(without) : undefined
  const hung = {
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
export function tidy(m: MindMap): MindMap {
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
      const kx = x + side * (widthOf(n) / 2 + GAP_X + widthOf(k) / 2)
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
      place(k.id, r.x + side * (widthOf(r, true) / 2 + GAP_X + 20 + widthOf(k) / 2), y, side)
      y += height.get(k.id)!
    }
  }
  // Ideas folded away keep their place next to the idea they hang from.
  const out = m.nodes.map((n) => {
    const p = pos.get(n.id)
    return p ? { ...n, x: Math.round(p.x), y: Math.round(p.y) } : n
  })
  let tidied: MindMap = { nodes: out }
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
  return {
    nodes: m.nodes.map((n) => {
      const c: MNode = { ...n, id: ids.get(n.id)! }
      if (n.parent) c.parent = ids.get(n.parent)
      delete c.task
      return c
    }),
  }
}
