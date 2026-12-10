// Bold, italic, code, strike-through and links inside a line, written the Markdown way.

export type Marks = { b?: boolean; i?: boolean; s?: boolean; code?: boolean }

/** A run of text with one look. `at` is where it starts in the written text, so a click can find its place. */
export type Seg = { text: string; at: number; marks: Marks; href?: string }

const RULE =
  /\*\*(.+?)\*\*|~~(.+?)~~|`([^`]+)`|\[([^\]]+)\]\(((?:https?:\/\/|page:|day:)[^\s)]+)\)|(https?:\/\/[^\s<]*[^\s<.,;:!?)\]'"])|(?<![\w*])\*(?![\s*])(.+?)(?<![\s*])\*(?!\*)|(?<!\w)_(?![\s_])(.+?)(?<![\s_])_(?!\w)/g

/** Whether the line has anything that shows differently from how it is written. */
export const hasInline = (text: string) => {
  RULE.lastIndex = 0
  return RULE.test(text)
}

export function parseInline(text: string, offset = 0, marks: Marks = {}): Seg[] {
  const out: Seg[] = []
  const re = new RegExp(RULE.source, 'g')
  let last = 0
  let m: RegExpExecArray | null
  const plain = (from: number, to: number) => {
    if (to > from) out.push({ text: text.slice(from, to), at: offset + from, marks })
  }
  while ((m = re.exec(text))) {
    plain(last, m.index)
    const at = offset + m.index
    if (m[1] !== undefined) out.push(...parseInline(m[1], at + 2, { ...marks, b: true }))
    else if (m[2] !== undefined) out.push(...parseInline(m[2], at + 2, { ...marks, s: true }))
    else if (m[3] !== undefined) out.push({ text: m[3], at: at + 1, marks: { ...marks, code: true } })
    else if (m[4] !== undefined) out.push({ text: m[4], at: at + 1, marks, href: m[5] })
    else if (m[6] !== undefined) out.push({ text: m[6], at, marks, href: m[6] })
    else if (m[7] !== undefined) out.push(...parseInline(m[7], at + 1, { ...marks, i: true }))
    else if (m[8] !== undefined) out.push(...parseInline(m[8], at + 1, { ...marks, i: true }))
    last = m.index + m[0].length
  }
  plain(last, text.length)
  return out
}

/** The line without its marks, as it reads. */
export const plainText = (text: string) =>
  parseInline(text)
    .map((s) => s.text)
    .join('')

export type Edit = { text: string; start: number; end: number }

/** Put `mark` around the selection, or take it off if it is already there. */
export function wrap(text: string, start: number, end: number, mark: string): Edit {
  const n = mark.length
  if (start >= n && text.slice(start - n, start) === mark && text.slice(end, end + n) === mark) {
    return { text: text.slice(0, start - n) + text.slice(start, end) + text.slice(end + n), start: start - n, end: end - n }
  }
  const inner = text.slice(start, end)
  if (inner.length > 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    return { text: text.slice(0, start) + inner.slice(n, -n) + text.slice(end), start, end: end - 2 * n }
  }
  return { text: text.slice(0, start) + mark + inner + mark + text.slice(end), start: start + n, end: end + n }
}

/** Make the selection a link. With a known address the link is done; otherwise the address part is selected to type into. */
export function link(text: string, start: number, end: number, url?: string): Edit {
  const label = text.slice(start, end) || 'link'
  const href = url ?? 'https://'
  const out = `${text.slice(0, start)}[${label}](${href})${text.slice(end)}`
  if (url) {
    const after = start + label.length + url.length + 4
    return { text: out, start: after, end: after }
  }
  const from = start + label.length + 3
  return { text: out, start: from, end: from + href.length }
}

export const isUrl = (s: string) => /^https?:\/\/\S+$/.test(s.trim())
