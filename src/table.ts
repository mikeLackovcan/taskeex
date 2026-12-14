// A small table inside a page, like a simple Notion database: named columns of one kind each, and rows.

export type ColKind = 'text' | 'number' | 'check' | 'date' | 'tag'

export type Col = { id: string; name: string; kind: ColKind }
/** Every cell is kept as text: a ticked checkbox is "x", a date is "2026-12-14". */
export type Row = { id: string; cells: Record<string, string> }
export type Table = { cols: Col[]; rows: Row[]; sort?: { col: string; desc?: boolean } }

export const KINDS: { kind: ColKind; label: string; icon: string }[] = [
  { kind: 'text', label: 'Text', icon: 'Aa' },
  { kind: 'number', label: 'Number', icon: '#' },
  { kind: 'check', label: 'Checkbox', icon: '☑' },
  { kind: 'date', label: 'Date', icon: '📅' },
  { kind: 'tag', label: 'Tag', icon: '🏷' },
]

const id = () => Math.random().toString(36).slice(2, 10)

const emptyRow = (): Row => ({ id: id(), cells: {} })

export const newTable = (): Table => ({
  cols: [
    { id: id(), name: 'Name', kind: 'text' },
    { id: id(), name: 'Tag', kind: 'tag' },
    { id: id(), name: 'Date', kind: 'date' },
  ],
  rows: [emptyRow(), emptyRow(), emptyRow()],
})

export const addRow = (t: Table): Table => ({ ...t, rows: [...t.rows, emptyRow()] })

export const removeRow = (t: Table, rowId: string): Table => ({ ...t, rows: t.rows.filter((r) => r.id !== rowId) })

export function addCol(t: Table, kind: ColKind = 'text'): Table {
  const label = KINDS.find((k) => k.kind === kind)!.label
  let name = label
  for (let n = 2; t.cols.some((c) => c.name === name); n++) name = `${label} ${n}`
  return { ...t, cols: [...t.cols, { id: id(), name, kind }] }
}

/** Remove a column and what is written in it. A table keeps at least one column. */
export function removeCol(t: Table, colId: string): Table {
  if (t.cols.length <= 1) return t
  return {
    ...t,
    cols: t.cols.filter((c) => c.id !== colId),
    rows: t.rows.map((r) => {
      const { [colId]: _, ...cells } = r.cells
      return { ...r, cells }
    }),
    sort: t.sort?.col === colId ? undefined : t.sort,
  }
}

export const renameCol = (t: Table, colId: string, name: string): Table => ({
  ...t,
  cols: t.cols.map((c) => (c.id === colId ? { ...c, name } : c)),
})

/** Change what a column holds. Values that do not fit the new kind are cleared. */
export function setKind(t: Table, colId: string, kind: ColKind): Table {
  const fits = (v: string) =>
    kind === 'text' || kind === 'tag'
      ? true
      : kind === 'number'
        ? !Number.isNaN(Number(v.replace(',', '.')))
        : kind === 'check'
          ? v === 'x'
          : /^\d{4}-\d{2}-\d{2}$/.test(v)
  return {
    cols: t.cols.map((c) => (c.id === colId ? { ...c, kind } : c)),
    rows: t.rows.map((r) => {
      const v = r.cells[colId]
      if (v === undefined || fits(v)) return r
      const { [colId]: _, ...cells } = r.cells
      return { ...r, cells }
    }),
    sort: t.sort,
  }
}

export function setCell(t: Table, rowId: string, colId: string, value: string): Table {
  return {
    ...t,
    rows: t.rows.map((r) => {
      if (r.id !== rowId) return r
      const cells = { ...r.cells }
      if (value === '') delete cells[colId]
      else cells[colId] = value
      return { ...r, cells }
    }),
  }
}

/** Clicking a column's sort: a to z, then z to a, then back to the order rows were added. */
export function cycleSort(t: Table, colId: string): Table {
  if (t.sort?.col !== colId) return { ...t, sort: { col: colId } }
  if (!t.sort.desc) return { ...t, sort: { col: colId, desc: true } }
  const { sort: _, ...rest } = t
  return rest
}

/** Rows in the order to show them. Empty cells always go last. */
export function sortedRows(t: Table): Row[] {
  const s = t.sort
  const col = s && t.cols.find((c) => c.id === s.col)
  if (!s || !col) return t.rows
  const value = (r: Row) => r.cells[col.id] ?? ''
  const cmp = (a: string, b: string) =>
    col.kind === 'number' ? Number(a.replace(',', '.')) - Number(b.replace(',', '.')) : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  return [...t.rows].sort((a, b) => {
    const x = value(a)
    const y = value(b)
    if (!x || !y) return x ? -1 : y ? 1 : 0
    return s.desc ? cmp(y, x) : cmp(x, y)
  })
}

/** The same tag always gets the same soft colour. */
export function tagColor(tag: string) {
  let h = 0
  for (const ch of tag.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % 8
}

/** Tags already used in a column, for suggestions. */
export const tagsIn = (t: Table, colId: string) =>
  [...new Set(t.rows.map((r) => r.cells[colId]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b))

/** Everything written in the table, for search. */
export const tableText = (t: Table) => [...t.cols.map((c) => c.name), ...t.rows.flatMap((r) => Object.values(r.cells).filter((v) => v !== 'x'))].join(' ')

const cell = (c: Col, v: string | undefined) => (c.kind === 'check' ? (v === 'x' ? '✓' : '') : (v ?? '').replace(/\|/g, '\\|'))

export function tableMarkdown(t: Table): string {
  const head = `| ${t.cols.map((c) => c.name.replace(/\|/g, '\\|')).join(' | ')} |`
  const line = `| ${t.cols.map(() => '---').join(' | ')} |`
  const rows = sortedRows(t).map((r) => `| ${t.cols.map((c) => cell(c, r.cells[c.id])).join(' | ')} |`)
  return [head, line, ...rows].join('\n')
}
