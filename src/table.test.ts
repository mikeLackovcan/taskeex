import { describe, expect, it } from 'vitest'
import { addCol, addRow, cycleSort, newTable, removeCol, renameCol, setCell, setKind, sortedRows, tableMarkdown, tagColor, tagsIn, type Table } from './table'

const sample = (): Table => ({
  cols: [
    { id: 'n', name: 'Name', kind: 'text' },
    { id: 'p', name: 'Price', kind: 'number' },
    { id: 'd', name: 'Done', kind: 'check' },
  ],
  rows: [
    { id: 'a', cells: { n: 'Milk', p: '2.5' } },
    { id: 'b', cells: { n: 'Bread', p: '10', d: 'x' } },
    { id: 'c', cells: { n: 'Apples' } },
  ],
})

describe('table', () => {
  it('starts with three columns and three rows', () => {
    const t = newTable()
    expect(t.cols.map((c) => c.kind)).toEqual(['text', 'tag', 'date'])
    expect(t.rows).toHaveLength(3)
  })
  it('adds rows and columns with names that do not clash', () => {
    const t = addCol(addCol(sample(), 'number'), 'number')
    expect(t.cols.slice(3).map((c) => c.name)).toEqual(['Number', 'Number 2'])
    expect(addRow(t).rows).toHaveLength(4)
  })
  it('removes a column and what is in it, but never the last one', () => {
    const t = removeCol(sample(), 'p')
    expect(t.cols.map((c) => c.id)).toEqual(['n', 'd'])
    expect(t.rows[0].cells).toEqual({ n: 'Milk' })
    const one: Table = { cols: [{ id: 'x', name: 'X', kind: 'text' }], rows: [] }
    expect(removeCol(one, 'x')).toBe(one)
  })
  it('writes and clears cells, and renames columns', () => {
    let t = setCell(sample(), 'c', 'p', '3')
    expect(t.rows[2].cells.p).toBe('3')
    t = setCell(t, 'c', 'p', '')
    expect(t.rows[2].cells).toEqual({ n: 'Apples' })
    expect(renameCol(t, 'n', 'Item').cols[0].name).toBe('Item')
  })
  it('clears values that do not fit a new kind', () => {
    const t = setKind(sample(), 'n', 'number')
    expect(t.rows.every((r) => r.cells.n === undefined)).toBe(true)
  })
  it('sorts numbers as numbers, empties last, and cycles the sort', () => {
    let t = cycleSort(sample(), 'p')
    expect(sortedRows(t).map((r) => r.id)).toEqual(['a', 'b', 'c'])
    t = cycleSort(t, 'p')
    expect(sortedRows(t).map((r) => r.id)).toEqual(['b', 'a', 'c'])
    t = cycleSort(t, 'p')
    expect(t.sort).toBeUndefined()
    expect(sortedRows(cycleSort(t, 'n')).map((r) => r.id)).toEqual(['c', 'b', 'a'])
  })
  it('gives a tag the same colour every time and lists used tags', () => {
    expect(tagColor('Work')).toBe(tagColor(' work '))
    const t = setCell(setCell(sample(), 'a', 'n', 'x'), 'b', 'n', 'x')
    expect(tagsIn(t, 'n')).toEqual(['Apples', 'x'])
  })
  it('writes Markdown', () => {
    expect(tableMarkdown(sample())).toBe('| Name | Price | Done |\n| --- | --- | --- |\n| Milk | 2.5 |  |\n| Bread | 10 | ✓ |\n| Apples |  |  |')
  })
})
