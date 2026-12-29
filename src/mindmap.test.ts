import { describe, expect, it } from 'vitest'
import { addChild, addSibling, byId, colorOf, copyMind, kids, mindMarkdown, moveBy, newMind, removeNode, reparent, root, shown, sideOf, subtree, tidy, update } from './mindmap'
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
