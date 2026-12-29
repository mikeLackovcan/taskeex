import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { History } from './history'
import { newTable } from './table'
import { TableView } from './TableView'
import { MindMapView } from './MindMapView'
import { newMind } from './mindmap'
import { formatTime, type Task } from './schedule'
import { plainText } from './inline'
import { hasInline, isUrl, link, parseInline, wrap, type Seg } from './inline'
import {
  BLOCK_TYPES,
  MAX_INDENT,
  block,
  duplicate,
  dateChoices,
  dayLink,
  family,
  findPages,
  flip,
  indent,
  joinUp,
  moveTo,
  nudge,
  numberOf,
  pageLink,
  readShortcut,
  remove,
  setText,
  setType,
  split,
  titleOf,
  toggle,
  visible,
  type Block,
  type BlockType,
  type Journal,
} from './journal'

const PLACEHOLDER: Record<BlockType, string> = {
  text: 'Write, or type / for blocks',
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  bullet: 'List',
  number: 'List',
  todo: 'To-do',
  toggle: 'Toggle',
  quote: 'Quote',
  callout: 'Something to notice',
  code: 'Code',
  divider: '',
  page: '',
  table: '',
  mindmap: '',
}

/** Kinds of block that hold no text of their own. */
const SOLID: BlockType[] = ['divider', 'page', 'table', 'mindmap']

/** Grow a text box to fit what is written in it. */
function fit(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = '0'
  el.style.height = `${el.scrollHeight}px`
}

/** Where in the written line a click landed, using the runs' starting places. */
function caretAt(x: number, y: number, fallback: number): number {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  }
  let node: Node | null = null
  let offset = 0
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) {
    node = pos.offsetNode
    offset = pos.offset
  } else {
    const r = document.caretRangeFromPoint?.(x, y)
    if (r) {
      node = r.startContainer
      offset = r.startOffset
    }
  }
  const run = (node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null))?.closest<HTMLElement>('[data-at]')
  if (!run) return fallback
  return Number(run.dataset.at) + (node?.nodeType === Node.TEXT_NODE ? offset : 0)
}

function Runs({ segs, journal, onPage }: { segs: Seg[]; journal: Journal; onPage: (key: string) => void }) {
  return (
    <>
      {segs.map((s, n) => {
        const cls = [s.marks.b && 'b', s.marks.i && 'i', s.marks.s && 's', s.marks.code && 'code'].filter(Boolean).join(' ')
        if (s.href?.startsWith('day:')) {
          const key = s.href.slice(4)
          return (
            <a
              key={n}
              data-at={s.at}
              className={`inpage inday${cls ? ` ${cls}` : ''}`}
              href={`#${key}`}
              onClick={(e) => {
                e.preventDefault()
                onPage(key)
              }}
            >
              <span aria-hidden="true">📅</span>
              {s.text}
            </a>
          )
        }
        if (s.href?.startsWith('page:')) {
          const key = s.href.slice(5)
          const p = journal[key]
          const gone = !p || p.gone || !!p.trashed
          return (
            <a
              key={n}
              data-at={s.at}
              className={`inpage${gone ? ' missing' : ''}${cls ? ` ${cls}` : ''}`}
              href={`#${key}`}
              onClick={(e) => {
                e.preventDefault()
                if (!gone) onPage(key)
              }}
            >
              <span aria-hidden="true">{p?.icon || '📄'}</span>
              {gone ? s.text : titleOf(journal, key)}
            </a>
          )
        }
        return s.href ? (
          <a key={n} data-at={s.at} className={cls} href={s.href} target="_blank" rel="noreferrer noopener">
            {s.text}
          </a>
        ) : (
          <span key={n} data-at={s.at} className={cls || undefined}>
            {s.text}
          </span>
        )
      })}
    </>
  )
}

type Props = {
  pageKey: string
  blocks: Block[]
  onChange: (blocks: Block[]) => void
  /** The hint on an empty page. */
  prompt: string
  journal: Journal
  onOpenPage: (key: string) => void
  /** Make a page inside this one and return its key. */
  onNewPage: (title?: string) => string
  /** Changes whenever the first line should take the cursor. */
  focusSignal?: number
  /** Leave the cursor where it is when the page opens (the title has it). */
  noAutoFocus?: boolean
  todayKey: string
  /** The planner's tasks, so a to-do that is also a task shows where it is planned. */
  tasks?: Task[]
  /** Make a planner task from a line; returns its id. */
  onMakeTask?: (text: string) => string
  onTaskDone?: (id: string) => void
  /** Shown under the writing, above the empty space that adds a line. */
  children?: React.ReactNode
}

/** A page written in blocks, like a Notion page. */
export function Editor(props: Props) {
  // An unwritten page shows one empty line; it is saved only once something is typed.
  const blank = useMemo(() => block(), [props.pageKey])
  const blocks = props.blocks.length ? props.blocks : [blank]
  const shown = visible(blocks)
  const boxes = useRef(new Map<string, HTMLTextAreaElement>())
  const [focusNext, setFocusNext] = useState<{ id: string; caret: number; end?: number } | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  /** The "/" menu: which block it belongs to and which choice is lit. */
  const [menu, setMenu] = useState<{ id: string; lit: number } | null>(null)
  /** The menu opened from a block's handle. */
  const [blockMenu, setBlockMenu] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; over?: number } | null>(null)
  /** The [[ picker: which block, where the [[ starts, and what is typed after it. */
  const [linkMenu, setLinkMenu] = useState<{ id: string; start: number; query: string; lit: number; kind: 'page' | 'day' } | null>(null)
  const hist = useRef(new History<Block[]>())

  useLayoutEffect(() => {
    boxes.current.forEach(fit)
  })

  useLayoutEffect(() => {
    if (!focusNext) return
    const el = boxes.current.get(focusNext.id)
    if (el) {
      el.focus()
      const at = Math.min(focusNext.caret, el.value.length)
      el.setSelectionRange(at, Math.min(focusNext.end ?? at, el.value.length))
    }
    setFocusNext(null)
  }, [focusNext])

  // A new, empty page starts ready to type in, on a computer.
  useEffect(() => {
    if (!props.noAutoFocus && props.blocks.every((b) => !b.text) && window.matchMedia('(hover: hover)').matches) {
      setFocusNext({ id: blocks[0].id, caret: 0 })
    }
    setMenu(null)
    setBlockMenu(null)
    setLinkMenu(null)
    hist.current.clear()
    // only when the page changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.pageKey])

  useEffect(() => {
    if (props.focusSignal) setFocusNext({ id: blocks[0].id, caret: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusSignal])

  useEffect(() => {
    if (!blockMenu) return
    const close = () => setBlockMenu(null)
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [blockMenu])

  /** Save a change. Typing (`soft`) is grouped into undo steps; anything else is a step of its own. */
  const save = (next: Block[], soft = false) => {
    hist.current.record(props.blocks, !soft)
    props.onChange(next)
  }

  const travel = (back: boolean) => {
    const to = back ? hist.current.undo(props.blocks) : hist.current.redo(props.blocks)
    if (!to) return
    props.onChange(to)
    setMenu(null)
    setLinkMenu(null)
    const keep = to.find((b) => b.id === focused) ?? to[to.length - 1]
    if (keep && !SOLID.includes(keep.type)) setFocusNext({ id: keep.id, caret: keep.text.length })
  }

  // Undo also works when no line has the cursor, such as just after deleting a block from its menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey) return
      const t = e.target as HTMLElement
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return
      const k = e.key.toLowerCase()
      if (k === 'z' || k === 'y') {
        e.preventDefault()
        travel(k === 'z' && !e.shiftKey)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const linkChoices = (b: Block) => {
    if (!linkMenu || linkMenu.id !== b.id) return []
    if (linkMenu.kind === 'day')
      return dateChoices(linkMenu.query, props.todayKey).map((c) => ({ key: c.key, label: c.name, icon: '📅' }))
    const keys = findPages(props.journal, linkMenu.query)
    const q = linkMenu.query.trim()
    const out: { key?: string; label: string; icon: string }[] = keys.map((k) => ({
      key: k,
      label: titleOf(props.journal, k),
      icon: props.journal[k].icon || '📄',
    }))
    if (q && !keys.some((k) => titleOf(props.journal, k).toLowerCase() === q.toLowerCase())) out.push({ label: `New page “${q}”`, icon: '＋' })
    return out
  }

  /** Put a link to a page where the [[ was typed. */
  const linkTo = (b: Block, choice: { key?: string }) => {
    if (!linkMenu) return
    const q = linkMenu.query.trim()
    const day = linkMenu.kind === 'day'
    const key = choice.key ?? props.onNewPage(q)
    const written = day
      ? dayLink(key, props.todayKey)
      : choice.key
        ? pageLink(props.journal, key)
        : `[${q.replace(/[[\]]/g, '')}](page:${key})`
    const end = linkMenu.start + (day ? 1 : 2) + linkMenu.query.length
    const text = b.text.slice(0, linkMenu.start) + written + b.text.slice(end)
    setLinkMenu(null)
    save(setText(blocks, b.id, text))
    const at = linkMenu.start + written.length
    setFocusNext({ id: b.id, caret: at })
  }

  /** Turn a line into a to-do that is also a task in the planner. "Call the bank tomorrow 3pm" lands on the calendar. */
  const makeTask = (b: Block) => {
    if (!props.onMakeTask) return
    const id = props.onMakeTask(plainText(b.text))
    const asTodo = b.type === 'todo' ? blocks : setType(blocks, b.id, 'todo')
    save(asTodo.map((x) => (x.id === b.id ? { ...x, task: id } : x)))
    setBlockMenu(null)
  }

  const menuFor = (b: Block) => {
    if (!menu || menu.id !== b.id || !b.text.startsWith('/')) return []
    const q = b.text.slice(1).toLowerCase()
    return BLOCK_TYPES.filter((t) => t.label.toLowerCase().includes(q) || t.type.startsWith(q))
  }

  /** Turn a block into another kind. Dividers and pages make a fresh line after them to keep writing. */
  const turnInto = (base: Block[], id: string, type: BlockType) => {
    setMenu(null)
    setBlockMenu(null)
    if (type === 'page') {
      const key = props.onNewPage()
      const cur = base.find((b) => b.id === id)
      const title = cur && !cur.text.startsWith('/') ? cur.text : ''
      save(base.map((b) => (b.id === id ? { id: b.id, type: 'page', text: title, ref: key, ...(b.indent ? { indent: b.indent } : {}) } : b)))
      props.onOpenPage(key)
      return
    }
    let next = setType(base, id, type)
    if (type === 'table') next = next.map((b) => (b.id === id ? { ...b, text: '', table: newTable() } : b))
    if (type === 'mindmap') next = next.map((b) => (b.id === id ? { ...b, text: '', mind: newMind() } : b))
    if (SOLID.includes(type)) {
      const i = next.findIndex((b) => b.id === id)
      const after = next[i + 1]
      if (!after || SOLID.includes(after.type)) {
        const fresh = block('text', '', next[i].indent ?? 0)
        next = [...next.slice(0, i + 1), fresh, ...next.slice(i + 1)]
        setFocusNext({ id: fresh.id, caret: 0 })
      } else setFocusNext({ id: after.id, caret: 0 })
      save(next)
      return
    }
    save(next)
    setFocusNext({ id, caret: next.find((b) => b.id === id)!.text.length })
  }

  const choose = (id: string, type: BlockType) => turnInto(setText(blocks, id, ''), id, type)

  const onInput = (b: Block, value: string, caret = value.length) => {
    const short = b.type === 'text' ? readShortcut(value) : null
    if (short) {
      setMenu(null)
      if (SOLID.includes(short.type)) return turnInto(setText(blocks, b.id, ''), b.id, short.type)
      save(setText(setType(blocks, b.id, short.type), b.id, short.text))
      return
    }
    save(setText(blocks, b.id, value), true)
    const asked = b.type === 'code' ? null : value.slice(0, caret).match(/\[\[([^[\]\n]{0,40})$/)
    const dated = b.type === 'code' || asked ? null : value.slice(0, caret).match(/(?:^|\s)@(\w{0,10}(?:[ .\-/]\w{0,10}){0,2}\.?)$/)
    const lit = linkMenu?.id === b.id ? Math.min(linkMenu.lit, 6) : 0
    if (asked) setLinkMenu({ id: b.id, start: caret - asked[0].length, query: asked[1], lit, kind: 'page' })
    else if (dated) setLinkMenu({ id: b.id, start: caret - dated[1].length - 1, query: dated[1], lit, kind: 'day' })
    else if (linkMenu?.id === b.id) setLinkMenu(null)
    if (value.startsWith('/') && (b.text === '' || menu?.id === b.id)) setMenu({ id: b.id, lit: 0 })
    else if (menu?.id === b.id) setMenu(null)
  }

  /** Apply a change to the text of one block and keep a selection in it. */
  const edit = (b: Block, r: { text: string; start: number; end: number }) => {
    save(setText(blocks, b.id, r.text))
    setFocusNext({ id: b.id, caret: r.start, end: r.end })
  }

  const onKeyDown = (b: Block, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    const el = e.currentTarget
    const mod = e.metaKey || e.ctrlKey
    const mod0 = e.metaKey || e.ctrlKey
    if (mod0 && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      e.preventDefault()
      travel(e.key.toLowerCase() === 'z' && !e.shiftKey)
      return
    }
    const links = linkChoices(b)
    if (links.length && linkMenu) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setLinkMenu({ ...linkMenu, lit: (linkMenu.lit + step + links.length) % links.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        linkTo(b, links[Math.min(linkMenu.lit, links.length - 1)])
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setLinkMenu(null)
        return
      }
    }
    const choices = menuFor(b)
    if (choices.length && menu) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setMenu({ ...menu, lit: (menu.lit + step + choices.length) % choices.length })
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        choose(b.id, choices[Math.min(menu.lit, choices.length - 1)].type)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenu(null)
        return
      }
    }
    const s = el.selectionStart
    const t = el.selectionEnd
    if (mod && !e.altKey) {
      const marks: Record<string, string> = { b: '**', i: '*', e: '`' }
      const k = e.key.toLowerCase()
      if (b.type !== 'code' && marks[k] && !e.shiftKey) {
        e.preventDefault()
        return edit(b, wrap(b.text, s, t, marks[k]))
      }
      if (b.type !== 'code' && k === 's' && e.shiftKey) {
        e.preventDefault()
        return edit(b, wrap(b.text, s, t, '~~'))
      }
      if (k === 'k' && s !== t && b.type !== 'code') {
        e.preventDefault()
        e.stopPropagation()
        return edit(b, link(b.text, s, t))
      }
      if (k === 'd') {
        e.preventDefault()
        const r = duplicate(blocks, b.id)
        save(r.blocks)
        setFocusNext({ id: r.focus, caret: s })
        return
      }
      if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        save(nudge(blocks, b.id, e.key === 'ArrowUp' ? -1 : 1))
        setFocusNext({ id: b.id, caret: s })
        return
      }
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      save(indent(blocks, b.id, e.shiftKey ? -1 : 1))
      setFocusNext({ id: b.id, caret: s, end: t })
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      el.blur()
      return
    }
    if (e.key === 'Enter' && b.type === 'code') {
      // Enter writes a new line in code; Shift or Ctrl with Enter leaves it for a new block after.
      if (!mod && !e.shiftKey) return
      e.preventDefault()
      const fresh = block('text', '', b.indent ?? 0)
      const i = blocks.findIndex((x) => x.id === b.id)
      save([...blocks.slice(0, i + 1), fresh, ...blocks.slice(i + 1)])
      setFocusNext({ id: fresh.id, caret: 0 })
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      const text = b.text.slice(0, s) + b.text.slice(t)
      const r = split(setText(blocks, b.id, text), b.id, s)
      save(r.blocks)
      setFocusNext({ id: r.focus, caret: 0 })
      return
    }
    if (e.key === 'Backspace' && s === 0 && t === 0) {
      const r = joinUp(blocks, b.id)
      if (r) {
        e.preventDefault()
        save(r.blocks)
        setFocusNext({ id: r.focus, caret: r.caret })
      }
      return
    }
    const i = shown.findIndex((x) => x.id === b.id)
    const up = (k: number) => shown.slice(0, k).reverse().find((x) => !SOLID.includes(x.type))
    const down = (k: number) => shown.slice(k + 1).find((x) => !SOLID.includes(x.type))
    if (e.key === 'ArrowUp' && s === 0 && t === 0) {
      const p = up(i)
      if (p) {
        e.preventDefault()
        setFocusNext({ id: p.id, caret: p.text.length })
      }
    }
    if (e.key === 'ArrowDown' && s === b.text.length) {
      const n = down(i)
      if (n) {
        e.preventDefault()
        setFocusNext({ id: n.id, caret: 0 })
      }
    }
  }

  /** Pasting an address over a selection makes a link; pasting several lines makes several blocks. */
  const onPaste = (b: Block, e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const text = e.clipboardData.getData('text/plain')
    const el = e.currentTarget
    const s = el.selectionStart
    const t = el.selectionEnd
    if (b.type !== 'code' && s !== t && isUrl(text)) {
      e.preventDefault()
      return edit(b, link(b.text, s, t, text.trim()))
    }
    if (b.type === 'code' || !text.includes('\n')) return
    e.preventDefault()
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
    const before = b.text.slice(0, s)
    const after = b.text.slice(t)
    const first = lines.shift() ?? ''
    const base = b.indent ?? 0
    const made = lines.map((line) => {
      const lead = line.match(/^\s*/)![0].replace(/\t/g, '  ').length
      const bare = line.trim()
      const short = readShortcut(bare) ?? (/^\d+[.)] /.test(bare) ? { type: 'number' as const, text: bare.replace(/^\d+[.)] /, '') } : null)
      const nb = short ? block(short.type, short.text) : block('text', bare)
      if (/^- \[x\] /i.test(bare)) Object.assign(nb, { type: 'todo', text: bare.slice(6), checked: true })
      const level = Math.min(MAX_INDENT, base + Math.floor(lead / 2))
      if (level) nb.indent = level
      return nb
    })
    const last = made[made.length - 1]
    if (last) last.text += after
    const i = blocks.findIndex((x) => x.id === b.id)
    const head = { ...b, text: before + first + (last ? '' : after) }
    save([...blocks.slice(0, i), head, ...made, ...blocks.slice(i + 1)])
    setFocusNext(last ? { id: last.id, caret: last.text.length - after.length } : { id: b.id, caret: (before + first).length })
  }

  const startEditing = (b: Block, e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('a')) return
    e.preventDefault()
    const at = caretAt(e.clientX, e.clientY, b.text.length)
    flushSync(() => setFocused(b.id))
    const el = boxes.current.get(b.id)
    if (el) {
      el.focus()
      el.setSelectionRange(at, at)
    }
  }

  const dropAt = (b: Block, e: React.DragEvent) => {
    if (!drag) return
    e.preventDefault()
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const [i, j] = family(blocks, b.id)
    const over = e.clientY < r.top + r.height / 2 ? i : b.type === 'toggle' && !b.open ? j : i + 1
    if (over !== drag.over) setDrag({ ...drag, over })
  }

  const overIndex = drag?.over

  // On a phone there is no Tab or Ctrl key, so a small bar above the keyboard does those jobs.
  const touch = useMemo(() => window.matchMedia('(hover: none)').matches, [])
  const [keyboard, setKeyboard] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!touch || !vv) return
    const on = () => setKeyboard(Math.max(0, window.innerHeight - vv.height - vv.offsetTop))
    vv.addEventListener('resize', on)
    vv.addEventListener('scroll', on)
    on()
    return () => {
      vv.removeEventListener('resize', on)
      vv.removeEventListener('scroll', on)
    }
  }, [touch])
  const current = focused ? blocks.find((b) => b.id === focused) : undefined
  const act = (fn: (b: Block, el: HTMLTextAreaElement) => void) => () => {
    const el = current && boxes.current.get(current.id)
    if (current && el) fn(current, el)
  }
  const insert = (b: Block, el: HTMLTextAreaElement, str: string) => {
    const s0 = el.selectionStart
    const before = b.text.slice(0, s0)
    const add = str === '@' && before && !/\s$/.test(before) ? ' @' : str
    const value = before + add + b.text.slice(el.selectionEnd)
    onInput(b, value, s0 + add.length)
    setFocusNext({ id: b.id, caret: s0 + add.length })
  }
  const keep = (e: React.SyntheticEvent) => e.preventDefault()
  const tools: { label: string; text: string; run: () => void }[] = current
    ? [
        { label: 'Step out', text: '⇤', run: act((b, el) => (save(indent(blocks, b.id, -1)), setFocusNext({ id: b.id, caret: el.selectionStart }))) },
        { label: 'Tuck in', text: '⇥', run: act((b, el) => (save(indent(blocks, b.id, 1)), setFocusNext({ id: b.id, caret: el.selectionStart }))) },
        {
          label: current.type === 'todo' ? 'Back to text' : 'To-do',
          text: '☐',
          run: act((b, el) => (save(setType(blocks, b.id, b.type === 'todo' ? 'text' : 'todo')), setFocusNext({ id: b.id, caret: el.selectionStart }))),
        },
        { label: 'Bold', text: 'B', run: act((b, el) => edit(b, wrap(b.text, el.selectionStart, el.selectionEnd, '**'))) },
        { label: 'Italic', text: 'I', run: act((b, el) => edit(b, wrap(b.text, el.selectionStart, el.selectionEnd, '*'))) },
        { label: 'Link to a page', text: '[[', run: act((b, el) => insert(b, el, '[[')) },
        { label: 'Date', text: '@', run: act((b, el) => insert(b, el, '@')) },
        { label: 'Undo', text: '↶', run: () => travel(true) },
        { label: 'Hide keyboard', text: '⌄', run: act((_b, el) => el.blur()) },
      ]
    : []

  return (
    <div className="journal-page">
      {shown.map((b) => {
        const choices = menuFor(b)
        const at = blocks.indexOf(b)
        const n = b.indent ?? 0
        const formatted = focused !== b.id && b.type !== 'code' && hasInline(b.text)
        const target = b.ref ? props.journal[b.ref] : undefined
        const task = b.task ? props.tasks?.find((t) => t.id === b.task) : undefined
        return (
          <div
            key={b.id}
            className={[
              'jb',
              `jb-${b.type}`,
              (task ? task.done : b.checked) && 'checked',
              focused === b.id && 'focused',
              drag?.id === b.id && 'dragging',
              overIndex === at && 'drop-before',
            ]
              .filter(Boolean)
              .join(' ')}
            style={n ? ({ '--indent': n } as React.CSSProperties) : undefined}
            onDragOver={(e) => dropAt(b, e)}
            onDrop={(e) => {
              e.preventDefault()
              if (drag && overIndex !== undefined) save(moveTo(blocks, drag.id, overIndex))
              setDrag(null)
            }}
          >
            <div className="jb-gutter">
              <button
                type="button"
                className="jb-handle"
                aria-label="Block menu: move, turn into, delete"
                title="Drag to move, click for more"
                draggable
                onPointerDown={(e) => e.stopPropagation()}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', b.text)
                  const row = (e.currentTarget as HTMLElement).closest('.jb')
                  if (row) e.dataTransfer.setDragImage(row, 0, 12)
                  setDrag({ id: b.id })
                  setBlockMenu(null)
                }}
                onDragEnd={() => setDrag(null)}
                onClick={() => setBlockMenu((m) => (m === b.id ? null : b.id))}
              >
                <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
                  {[3, 8, 13].map((y) => (
                    <g key={y}>
                      <circle cx="2.5" cy={y} r="1.5" />
                      <circle cx="7.5" cy={y} r="1.5" />
                    </g>
                  ))}
                </svg>
              </button>
            </div>
            {b.type === 'bullet' && <span className="jb-mark" aria-hidden="true" />}
            {b.type === 'number' && (
              <span className="jb-num" aria-hidden="true">
                {numberOf(blocks, b.id)}.
              </span>
            )}
            {b.type === 'todo' && (
              <input
                type="checkbox"
                checked={task ? !!task.done : !!b.checked}
                aria-label={(task ? task.done : b.checked) ? 'Done' : 'Not done'}
                onChange={() => (task && props.onTaskDone ? props.onTaskDone(task.id) : save(toggle(blocks, b.id)))}
              />
            )}
            {b.type === 'toggle' && (
              <button type="button" className={`jb-arrow${b.open ? ' open' : ''}`} aria-label={b.open ? 'Fold' : 'Unfold'} aria-expanded={!!b.open} onClick={() => save(flip(blocks, b.id))}>
                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M4 2.5 8 6l-4 3.5z" fill="currentColor" />
                </svg>
              </button>
            )}
            {b.type === 'callout' && (
              <span className="jb-emoji" aria-hidden="true">
                💡
              </span>
            )}
            {b.type === 'divider' && <hr className="jb-rule" />}
            {b.type === 'table' && b.table && (
              <TableView table={b.table} onChange={(t, soft) => save(blocks.map((x) => (x.id === b.id ? { ...x, table: t } : x)), soft)} />
            )}
            {b.type === 'mindmap' && b.mind && (
              <MindMapView
                map={b.mind}
                onChange={(mind, soft) => save(blocks.map((x) => (x.id === b.id ? { ...x, mind } : x)), soft)}
                tasks={props.tasks}
                onMakeTask={props.onMakeTask}
                onTaskDone={props.onTaskDone}
              />
            )}
            {b.type === 'page' && (
              <button type="button" className={`jb-pagelink${!target || target.trashed || target.gone ? ' missing' : ''}`} onClick={() => b.ref && props.onOpenPage(b.ref)}>
                <span className="jb-pageicon" aria-hidden="true">
                  {target?.icon || '📄'}
                </span>
                <span>{!target || target.gone ? 'Deleted page' : titleOf(props.journal, b.ref!)}</span>
              </button>
            )}
            {!SOLID.includes(b.type) && (
              <div className="jb-body">
                {formatted && (
                  <div className="jb-view" onMouseDown={(e) => startEditing(b, e)}>
                    <Runs segs={parseInline(b.text)} journal={props.journal} onPage={props.onOpenPage} />
                  </div>
                )}
                <textarea
                  ref={(el) => {
                    if (el) boxes.current.set(b.id, el)
                    else boxes.current.delete(b.id)
                  }}
                  className={formatted ? 'behind' : undefined}
                  rows={1}
                  value={b.text}
                  spellCheck={b.type !== 'code'}
                  placeholder={
                    at === 0 && b.type === 'text' && blocks.length === 1
                      ? props.prompt
                      : focused === b.id || b.type !== 'text'
                        ? PLACEHOLDER[b.type]
                        : ''
                  }
                  aria-label={PLACEHOLDER[b.type] || 'Line'}
                  onFocus={() => setFocused(b.id)}
                  onChange={(e) => onInput(b, e.target.value, e.target.selectionStart)}
                  onKeyDown={(e) => onKeyDown(b, e)}
                  onPaste={(e) => onPaste(b, e)}
                  onBlur={() => {
                    setFocused((f) => (f === b.id ? null : f))
                    window.setTimeout(() => {
                      setMenu((m) => (m?.id === b.id ? null : m))
                      setLinkMenu((m) => (m?.id === b.id ? null : m))
                    }, 150)
                  }}
                />
              </div>
            )}
            {task && (
              <span className="jb-task" title="Also a task in your planner">
                📅 {task.day ? `${new Date(`${task.day}T00:00`).toLocaleDateString(undefined, { weekday: 'short' })}${task.start !== undefined ? ` ${formatTime(task.start)}` : ''}` : 'In bubbles'}
              </span>
            )}
            {!task && b.type === 'todo' && !b.checked && b.text.trim() && props.onMakeTask && (
              <button type="button" className="jb-plan" title="Add to your planner as a task" onClick={() => makeTask(b)}>
                + Plan
              </button>
            )}
            {choices.length > 0 && (
              <ul className="slash-menu" role="listbox" aria-label="Turn into">
                {choices.map((c, k) => (
                  <li key={c.type}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={k === menu?.lit}
                      className={k === menu?.lit ? 'lit' : ''}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(b.id, c.type)}
                    >
                      <span className={`slash-icon si-${c.type}`} aria-hidden="true" />
                      {c.label}
                      <kbd>{c.hint}</kbd>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {linkChoices(b).length > 0 && (
              <ul className="slash-menu link-menu" role="listbox" aria-label={linkMenu?.kind === 'day' ? 'Link to a day' : 'Link to a page'}>
                <li className="lm-label">{linkMenu?.kind === 'day' ? 'Link to a day' : 'Link to a page'}</li>
                {linkChoices(b).map((c, k) => (
                  <li key={c.key ?? 'new'}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={k === linkMenu?.lit}
                      className={k === linkMenu?.lit ? 'lit' : ''}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => linkTo(b, c)}
                    >
                      <span className="lm-icon" aria-hidden="true">
                        {c.icon}
                      </span>
                      {c.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {blockMenu === b.id && (
              <div className="block-menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
                <p className="bm-label">Turn into</p>
                <div className="bm-types">
                  {BLOCK_TYPES.filter((c) => c.type !== 'page').map((c) => (
                    <button
                      key={c.type}
                      type="button"
                      role="menuitem"
                      title={c.label}
                      aria-label={`Turn into ${c.label}`}
                      className={b.type === c.type ? 'lit' : ''}
                      onClick={() => turnInto(blocks, b.id, c.type)}
                    >
                      <span className={`slash-icon si-${c.type}`} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                {!task && props.onMakeTask && b.text.trim() && !SOLID.includes(b.type) && b.type !== 'code' && (
                  <button type="button" role="menuitem" onClick={() => makeTask(b)}>
                    Add to planner <kbd>📅</kbd>
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => (save(nudge(blocks, b.id, -1)), setBlockMenu(null))}>
                  Move up <kbd>Ctrl ⇧ ↑</kbd>
                </button>
                <button type="button" role="menuitem" onClick={() => (save(nudge(blocks, b.id, 1)), setBlockMenu(null))}>
                  Move down <kbd>Ctrl ⇧ ↓</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    const r = duplicate(blocks, b.id)
                    save(r.blocks)
                    setBlockMenu(null)
                  }}
                >
                  Duplicate <kbd>Ctrl D</kbd>
                </button>
                <button type="button" role="menuitem" className="danger" onClick={() => (save(remove(blocks, b.id)), setBlockMenu(null))}>
                  Delete
                </button>
              </div>
            )}
          </div>
        )
      })}
      {touch && current && current.type !== 'code' && (
        <div className="jb-toolbar" style={{ bottom: keyboard }} role="toolbar" aria-label="Writing tools">
          {tools.map((t) => (
            <button
              key={t.label}
              type="button"
              aria-label={t.label}
              className={`tb-${t.text === 'B' ? 'b' : t.text === 'I' ? 'i' : 'x'}`}
              onMouseDown={keep}
              onPointerDown={keep}
              onClick={t.run}
            >
              {t.text}
            </button>
          ))}
        </div>
      )}
      {props.children}
      <button
        type="button"
        className={`journal-tail${overIndex === blocks.length ? ' drop-before' : ''}`}
        aria-label="Add a line"
        onDragOver={(e) => {
          if (!drag) return
          e.preventDefault()
          if (drag.over !== blocks.length) setDrag({ ...drag, over: blocks.length })
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (drag) save(moveTo(blocks, drag.id, blocks.length))
          setDrag(null)
        }}
        onClick={() => {
          const last = blocks[blocks.length - 1]
          if (last.text || last.type !== 'text' || (last.indent ?? 0) > 0) {
            const next = block()
            save([...blocks, next])
            setFocusNext({ id: next.id, caret: 0 })
          } else setFocusNext({ id: last.id, caret: 0 })
        }}
      />
    </div>
  )
}
