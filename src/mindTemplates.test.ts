import { describe, expect, it } from 'vitest'
import { kids, root, sideOf } from './mindmap'
import { GROUPS, MIND_TEMPLATES, mindFromTemplate } from './mindTemplates'

describe('ready-made mind maps', () => {
  it('follow the rules from the books: 3 to 8 main branches, short words, and something to do', () => {
    expect(MIND_TEMPLATES.length).toBeGreaterThanOrEqual(10)
    for (const t of MIND_TEMPLATES) {
      expect(GROUPS).toContain(t.group)
      expect(t.branches.length).toBeGreaterThanOrEqual(3)
      expect(t.branches.length).toBeLessThanOrEqual(8)
      for (const [text, sub = []] of t.branches) {
        expect(text.split(' ').length).toBeLessThanOrEqual(2)
        for (const k of sub) expect(k.split(' ').filter(Boolean).length).toBeLessThanOrEqual(2)
      }
      expect(t.branches.some((b) => b[2] === '✅')).toBe(true)
    }
    expect(new Set(MIND_TEMPLATES.map((t) => t.id)).size).toBe(MIND_TEMPLATES.length)
  })

  it('copies into a fresh map with its own colours, both sides used and new ids each time', () => {
    for (const t of MIND_TEMPLATES) {
      const m = mindFromTemplate(t)
      const r = root(m)
      expect(r.text).toBe(t.centre)
      expect(r.icon).toBe(t.icon)
      const main = kids(m, r.id)
      expect(main.map((n) => n.text)).toEqual(t.branches.map((b) => b[0]))
      expect(new Set(main.map((n) => n.color)).size).toBe(Math.min(main.length, 8))
      expect(new Set(main.map((n) => sideOf(m, n.id))).size).toBe(2)
      expect(m.nodes.length).toBe(1 + t.branches.reduce((s, b) => s + 1 + (b[1]?.length ?? 0), 0))
    }
    const t = MIND_TEMPLATES[0]
    expect(mindFromTemplate(t).nodes[0].id).not.toBe(mindFromTemplate(t).nodes[0].id)
  })
})
