import { describe, expect, it } from 'vitest'
import { hasInline, link, parseInline, plainText, wrap } from './inline'

describe('parseInline', () => {
  it('reads bold, italic, code, strike and links', () => {
    const s = parseInline('a **b** *c* `d` ~~e~~ [f](https://x.io) https://y.io')
    expect(s.filter((x) => x.text.trim()).map((x) => [x.text, x.marks, x.href])).toEqual([
      ['a ', {}, undefined],
      ['b', { b: true }, undefined],
      ['c', { i: true }, undefined],
      ['d', { code: true }, undefined],
      ['e', { s: true }, undefined],
      ['f', {}, 'https://x.io'],
      ['https://y.io', {}, 'https://y.io'],
    ])
  })
  it('knows where each run starts in the written line', () => {
    const s = parseInline('x **bold** y')
    expect(s.map((x) => x.at)).toEqual([0, 4, 10])
  })
  it('nests italic in bold', () => {
    expect(parseInline('**a _b_**')[1]).toMatchObject({ text: 'b', marks: { b: true, i: true } })
  })
  it('leaves ordinary stars and snake_case alone', () => {
    expect(hasInline('5 * 3 = 15')).toBe(false)
    expect(hasInline('my_file_name')).toBe(false)
    expect(plainText('a **b** c')).toBe('a b c')
  })
})

describe('wrap', () => {
  it('puts marks around the selection and takes them off again', () => {
    const on = wrap('hello world', 6, 11, '**')
    expect(on).toEqual({ text: 'hello **world**', start: 8, end: 13 })
    expect(wrap(on.text, on.start, on.end, '**')).toEqual({ text: 'hello world', start: 6, end: 11 })
  })
  it('makes a link and selects the address to type', () => {
    const r = link('see docs', 4, 8)
    expect(r.text).toBe('see [docs](https://)')
    expect(r.text.slice(r.start, r.end)).toBe('https://')
    expect(link('see docs', 4, 8, 'https://a.b').text).toBe('see [docs](https://a.b)')
  })
})

describe('page links', () => {
  it('reads a link to a page', () => {
    expect(parseInline('see [Plan](page:p-1)')[1]).toMatchObject({ text: 'Plan', href: 'page:p-1' })
  })
})
