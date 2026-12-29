import { describe, expect, it } from 'vitest'
import {
  addChild,
  addLink,
  addSibling,
  addStroke,
  byId,
  colorOf,
  copyMind,
  curvePts,
  fromFrame,
  kids,
  mindMarkdown,
  moveBy,
  moveLoose,
  moveStroke,
  newMind,
  ownerFor,
  removeLink,
  removeNode,
  removeStroke,
  reparent,
  root,
  shown,
  sideOf,
  simplify,
  strokePts,
  subtree,
  taperD,
  tidy,
  toFrame,
  update,
  type MindMap,
} from './mindmap'
import { block, search, toMarkdown, isEmpty, setType } from './journal'

const grow = () => {
  let m = newMind('Trip')
  const r = root(m).id
  const a = addChild(m, r)
  m = update(a.map, a.id, { text: 'Pack' })
  const b = addChild(m, r)
  m = update(b.map, b.id, { text: 'Book' })
  const c = addChild(m, a.id)
  m = update(c.map, c.id, { text: 'Socks' })
  return { m, r, a: a.id, b: b.id, c: c.id }
}

describe('mind map', () => {
  it('grows branches on both sides of the main idea, kids beside their parent', () => {
    const { m, a, b, c } = grow()
    expect(sideOf(m, a)).toBe(1)
    expect(sideOf(m, b)).toBe(-1)
    expect(sideOf(m, c)).toBe(1)
    expect(byId(m, c)!.x).toBeGreaterThan(byId(m, a)!.x)
  })

  it('gives each main branch its own colour, inherited below', () => {
    const { m, a, b, c } = grow()
    expect(colorOf(m, a)).toBe(1)
    expect(colorOf(m, b)).toBe(2)
    expect(colorOf(m, c)).toBe(1)
    expect(colorOf(update(m, a, { color: 5 }), c)).toBe(5)
  })

  it('removes an idea with its branches but never the main idea', () => {
    const { m, r, a } = grow()
    expect(removeNode(m, a).nodes).toHaveLength(2)
    expect(removeNode(m, r)).toBe(m)
  })

  it('moves a whole branch, and re-hangs it but not under itself', () => {
    const { m, a, b, c } = grow()
    const moved = moveBy(m, a, 10, 20)
    expect(byId(moved, c)!.y).toBe(byId(m, c)!.y + 20)
    expect(reparent(m, a, c)).toBe(m)
    const re = reparent(m, c, b)
    expect(byId(re, c)!.parent).toBe(b)
    expect(sideOf(re, c)).toBe(-1)
  })

  it('adds an idea next to another, pushing lower ones down', () => {
    const { m, a } = grow()
    const s = addSibling(m, a)
    expect(byId(s.map, s.id)!.parent).toBe(byId(m, a)!.parent)
    expect(byId(s.map, s.id)!.y).toBeGreaterThan(byId(m, a)!.y)
  })

  it('folds ideas away and tidies without overlaps', () => {
    let { m, a } = grow()
    for (let i = 0; i < 4; i++) m = addChild(m, root(m).id).map
    expect(shown(update(m, a, { fold: true }))).toHaveLength(m.nodes.length - 1)
    const t = tidy(m)
    const ys = kids(t, root(t).id)
      .filter((k) => sideOf(t, k.id) === 1)
      .map((k) => k.y)
      .sort((x, y) => x - y)
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(50)
  })

  it('writes Markdown, copies with new ids and keeps subtree sets', () => {
    const { m, a } = grow()
    expect(mindMarkdown(m)).toBe('**Trip**\n- Pack\n  - Socks\n- Book')
    const c = copyMind(m)
    expect(c.nodes.map((n) => n.id)).not.toEqual(m.nodes.map((n) => n.id))
    expect(mindMarkdown(c)).toBe(mindMarkdown(m))
    expect(subtree(m, a).size).toBe(2)
  })

  it('is a block in pages: searchable, in Markdown, never an empty page', () => {
    const b = { ...block('mindmap'), mind: grow().m }
    expect(isEmpty([b])).toBe(false)
    const j = { 'p-1': { blocks: [b], updatedAt: 1, title: 'Plans' } }
    expect(search(j, 'socks')).toHaveLength(1)
    expect(toMarkdown(j, 'p-1')).toContain('- Pack')
    expect(setType([b], b.id, 'text')[0].mind).toBeUndefined()
  })
})

describe('drawing on a mind map', () => {
  it('keeps a hand-drawn line in step with its two ends', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 5, y: 8 },
      { x: 10, y: 0 },
    ]
    const f = toFrame(pts, { x: 0, y: 0 }, { x: 10, y: 0 })
    // Same ends: same line. Ends twice as far apart and turned: the line turns and grows with them.
    expect(fromFrame(f, { x: 0, y: 0 }, { x: 10, y: 0 })[1]).toEqual({ x: 5, y: 8 })
    const turned = fromFrame(f, { x: 0, y: 0 }, { x: 0, y: 20 })[1]
    expect(turned.x).toBeCloseTo(-16)
    expect(turned.y).toBeCloseTo(10)
  })

  it('simplifies lines, closed shapes included', () => {
    const line = Array.from({ length: 20 }, (_, i) => ({ x: i, y: 0 }))
    expect(simplify(line)).toHaveLength(2)
    const ring = Array.from({ length: 25 }, (_, i) => ({ x: 20 * Math.cos((i / 24) * Math.PI * 2), y: 20 * Math.sin((i / 24) * Math.PI * 2) }))
    expect(simplify(ring).length).toBeGreaterThan(4)
  })

  it('ties a doodle to the idea it is drawn by, so it moves with it', () => {
    const { m, a } = grow()
    const n = byId(m, a)!
    const near = [
      { x: n.x - 10, y: n.y - 30 },
      { x: n.x + 10, y: n.y - 30 },
    ]
    const owner = ownerFor(m, near)
    expect(owner?.id).toBe(a)
    const d = addStroke(m, near, -1, 3, owner)
    const moved = moveBy(d, a, 50, 0)
    expect(strokePts(moved, moved.strokes![0])[0].x).toBe(n.x + 40)
    // Far away it stays loose on the canvas.
    expect(ownerFor(m, [{ x: 5000, y: 5000 }])).toBeUndefined()
  })

  it('moves a doodle and takes drawings and arrows away with their ideas', () => {
    const { m, a, b, c } = grow()
    let d = addStroke(m, [{ x: 4000, y: 0 }, { x: 4010, y: 5 }], 2, 3)
    d = addLink(d, c, b, [0, 0, 1, 0], -1)
    d = addStroke(d, [{ x: byId(d, c)!.x, y: byId(d, c)!.y + 20 }, { x: byId(d, c)!.x + 5, y: byId(d, c)!.y + 25 }], 1, 3, byId(d, c))
    const s0 = d.strokes![0]
    const moved = moveStroke(d, s0.id, -10, 0)
    expect(strokePts(moved, moved.strokes![0])[0].x).toBe(3990)
    expect(moveLoose(d, 0, 10).strokes![0].pts[1]).toBe(10)
    const gone = removeNode(d, a)
    expect(gone.links).toHaveLength(0)
    expect(gone.strokes).toHaveLength(1)
    expect(removeLink(d, d.links![0].id).links).toHaveLength(0)
    expect(removeStroke(d, s0.id).strokes).toHaveLength(1)
  })

  it('keeps drawings, arrows and the look through edits and copies', () => {
    const { m, b, c } = grow()
    let d: MindMap = { ...addLink(m, c, b, [0, 0, 1, 0], 3), look: 'bubbles' }
    d = addStroke(d, [{ x: 0, y: 40 }, { x: 10, y: 45 }], -1, 3, root(d))
    d = tidy(update(d, b, { text: 'Go' }))
    expect(d.look).toBe('bubbles')
    expect(d.links).toHaveLength(1)
    const cp = copyMind(d)
    const ids = new Set(cp.nodes.map((n) => n.id))
    expect(ids.has(cp.links![0].from) && ids.has(cp.links![0].to)).toBe(true)
    expect(ids.has(cp.strokes![0].on!)).toBe(true)
    expect(taperD(curvePts({ x: 0, y: 0 }, { x: 100, y: 40 }), 16, 6)).toMatch(/^M.*Z$/)
  })
})
