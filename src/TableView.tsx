import { useEffect, useState } from 'react'
import {
  KINDS,
  addCol,
  addRow,
  cycleSort,
  removeCol,
  removeRow,
  renameCol,
  setCell,
  setKind,
  sortedRows,
  tagColor,
  tagsIn,
  type Col,
  type ColKind,
  type Table,
} from './table'

type Change = (t: Table, soft?: boolean) => void

/** A table in a page: click a heading to rename, sort or change it; every cell is edited in place. */
export function TableView({ table, onChange }: { table: Table; onChange: Change }) {
  const [colMenu, setColMenu] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const rows = sortedRows(table)

  useEffect(() => {
    if (!colMenu && !adding) return
    const close = () => {
      setColMenu(null)
      setAdding(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [colMenu, adding])

  return (
    <div className="tbl">
      <div className="tbl-scroll">
        <table>
          <thead>
            <tr>
              {table.cols.map((c) => (
                <th key={c.id} className={`k-${c.kind}`}>
                  <button type="button" className="tbl-head" aria-expanded={colMenu === c.id} onClick={() => setColMenu((m) => (m === c.id ? null : c.id))}>
                    <span className="tbl-kind" aria-hidden="true">
                      {KINDS.find((k) => k.kind === c.kind)!.icon}
                    </span>
                    <span className="tbl-name">{c.name || 'Untitled'}</span>
                    {table.sort?.col === c.id && <span aria-label={table.sort.desc ? 'sorted Z to A' : 'sorted A to Z'}>{table.sort.desc ? '↓' : '↑'}</span>}
                  </button>
                  {colMenu === c.id && <ColMenu col={c} table={table} onChange={onChange} onClose={() => setColMenu(null)} />}
                </th>
              ))}
              <th className="tbl-add-col">
                <button type="button" aria-label="Add a column" title="Add a column" onClick={() => setAdding((a) => !a)}>
                  +
                </button>
                {adding && (
                  <div className="block-menu tbl-menu tbl-menu-right" role="menu" onPointerDown={(e) => e.stopPropagation()}>
                    <p className="bm-label">New column</p>
                    {KINDS.map((k) => (
                      <button
                        key={k.kind}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onChange(addCol(table, k.kind))
                          setAdding(false)
                        }}
                      >
                        <span className="tbl-kind">{k.icon}</span> {k.label}
                      </button>
                    ))}
                  </div>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {table.cols.map((c) => (
                  <td key={c.id} className={`k-${c.kind}`}>
                    <Cell col={c} value={r.cells[c.id] ?? ''} tags={c.kind === 'tag' ? tagsIn(table, c.id) : []} onChange={(v, soft) => onChange(setCell(table, r.id, c.id, v), soft)} />
                  </td>
                ))}
                <td className="tbl-row-end">
                  <button type="button" aria-label="Delete row" title="Delete row" onClick={() => onChange(removeRow(table, r.id))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="tbl-new-row" onClick={() => onChange(addRow(table))}>
        + New row
      </button>
    </div>
  )
}

function ColMenu({ col, table, onChange, onClose }: { col: Col; table: Table; onChange: Change; onClose: () => void }) {
  return (
    <div className="block-menu tbl-menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
      <input
        className="tbl-rename"
        aria-label="Column name"
        value={col.name}
        autoFocus
        onChange={(e) => onChange(renameCol(table, col.id, e.target.value), true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault()
            onClose()
          }
        }}
      />
      <p className="bm-label">Holds</p>
      <div className="tbl-kinds">
        {KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            className={col.kind === k.kind ? 'lit' : ''}
            title={k.label}
            onClick={() => onChange(setKind(table, col.id, k.kind as ColKind))}
          >
            <span className="tbl-kind">{k.icon}</span>
            <small>{k.label}</small>
          </button>
        ))}
      </div>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          onChange(cycleSort(table, col.id))
          onClose()
        }}
      >
        {table.sort?.col !== col.id ? 'Sort A → Z' : !table.sort.desc ? 'Sort Z → A' : 'Stop sorting'}
      </button>
      {table.cols.length > 1 && (
        <button
          type="button"
          role="menuitem"
          className="danger"
          onClick={() => {
            onChange(removeCol(table, col.id))
            onClose()
          }}
        >
          Delete column
        </button>
      )}
    </div>
  )
}

function Cell({ col, value, tags, onChange }: { col: Col; value: string; tags: string[]; onChange: (v: string, soft?: boolean) => void }) {
  const [editing, setEditing] = useState(false)
  if (col.kind === 'check')
    return <input type="checkbox" aria-label={col.name} checked={value === 'x'} onChange={() => onChange(value === 'x' ? '' : 'x')} />
  if (col.kind === 'date')
    return <input type="date" className="tbl-input" aria-label={col.name} value={value} onChange={(e) => onChange(e.target.value)} />
  if (col.kind === 'tag' && !editing)
    return (
      <button type="button" className="tbl-tagcell" aria-label={`${col.name}: ${value || 'empty'}`} onClick={() => setEditing(true)}>
        {value && <span className={`tag-chip c${tagColor(value)}`}>{value}</span>}
      </button>
    )
  const list = col.kind === 'tag' ? `tags-${col.id}` : undefined
  return (
    <>
      <input
        className="tbl-input"
        aria-label={col.name}
        value={value}
        inputMode={col.kind === 'number' ? 'decimal' : undefined}
        autoFocus={col.kind === 'tag'}
        list={list}
        onChange={(e) => onChange(e.target.value, true)}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      {list && (
        <datalist id={list}>
          {tags.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
      )}
    </>
  )
}
