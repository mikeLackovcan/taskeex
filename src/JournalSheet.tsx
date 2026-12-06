import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BLOCK_TYPES,
  block,
  joinUp,
  readShortcut,
  setText,
  setType,
  split,
  toggle,
  type Block,
  type BlockType,
} from './journal'
import type { Task } from './schedule'

/** The empty page asks one small question, which fits the time of day. */
function prompt(isToday: boolean, now = new Date()) {
  if (!isToday) return 'How did the day go?'
  const h = now.getHours()
  if (h < 12) return 'What matters most today?'
  if (h >= 17) return 'How did today go? What went well?'
  return PLACEHOLDER.text
}

const PLACEHOLDER: Record<BlockType, string> = {
  text: 'Write, or type / for headings, lists and checkboxes',
  h1: 'Heading',
  h2: 'Small heading',
  bullet: 'List',
  todo: 'To do',
  quote: 'Quote',
}

function longDay(day: string) {
  return new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

/** Grow a text box to fit what is written in it. */
function fit(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = '0'
  el.style.height = `${el.scrollHeight}px`
}

/** The journal page for one day, written in blocks like a Notion page. */
export function JournalSheet(props: {
  day: string
  isToday: boolean
  blocks: Block[]
  onChange: (blocks: Block[]) => void
  onDay: (step: number) => void
  onClose: () => void
  /** Tasks done on this day, shown above the page. */
  done?: Task[]
  /** Undone tasks the day can still be closed with. */
  leftCount?: number
  onCloseDay?: () => void
}) {
  // An unwritten day shows one empty line; it is saved only once something is typed.
  const blank = useMemo(() => block(), [props.day])
  const blocks = props.blocks.length ? props.blocks : [blank]
  const boxes = useRef(new Map<string, HTMLTextAreaElement>())
  const [focusNext, setFocusNext] = useState<{ id: string; caret: number } | null>(null)
  /** The "/" menu: which block it belongs to and which choice is lit. */
  const [menu, setMenu] = useState<{ id: string; lit: number } | null>(null)

  useLayoutEffect(() => {
    boxes.current.forEach(fit)
  })

  useLayoutEffect(() => {
    if (!focusNext) return
    const el = boxes.current.get(focusNext.id)
    if (el) {
      el.focus()
      const at = Math.min(focusNext.caret, el.value.length)
      el.setSelectionRange(at, at)
    }
    setFocusNext(null)
  }, [focusNext])

  // A new, empty page starts ready to type in.
  useEffect(() => {
    if (props.blocks.every((b) => !b.text) && window.matchMedia('(hover: hover)').matches) {
      setFocusNext({ id: blocks[0].id, caret: 0 })
    }
    setMenu(null)
    // only when the day changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.day])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu) props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menu, props])

  const save = (next: Block[]) => props.onChange(next)

  const menuFor = (b: Block) => {
    if (!menu || menu.id !== b.id || !b.text.startsWith('/')) return []
    const q = b.text.slice(1).toLowerCase()
    return BLOCK_TYPES.filter((t) => t.label.toLowerCase().includes(q) || t.type.startsWith(q))
  }

  const choose = (id: string, type: BlockType) => {
    save(setText(setType(blocks, id, type), id, ''))
    setMenu(null)
    setFocusNext({ id, caret: 0 })
  }

  const onInput = (b: Block, value: string) => {
    const short = b.type === 'text' ? readShortcut(value) : null
    if (short) {
      save(setText(setType(blocks, b.id, short.type), b.id, short.text))
      setMenu(null)
      return
    }
    save(setText(blocks, b.id, value))
    if (value.startsWith('/') && (b.text === '' || menu?.id === b.id)) setMenu({ id: b.id, lit: 0 })
    else if (menu?.id === b.id) setMenu(null)
  }

  const onKeyDown = (b: Block, i: number, e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    const el = e.currentTarget
    const choices = menuFor(b)
    if (choices.length && menu) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setMenu({ ...menu, lit: (menu.lit + step + choices.length) % choices.length })
        return
      }
      if (e.key === 'Enter') {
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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      const start = el.selectionStart
      const text = b.text.slice(0, start) + b.text.slice(el.selectionEnd)
      const r = split(setText(blocks, b.id, text), b.id, start)
      save(r.blocks)
      setFocusNext({ id: r.focus, caret: 0 })
      return
    }
    if (e.key === 'Backspace' && el.selectionStart === 0 && el.selectionEnd === 0) {
      const r = joinUp(blocks, b.id)
      if (r) {
        e.preventDefault()
        save(r.blocks)
        setFocusNext({ id: r.focus, caret: r.caret })
      }
      return
    }
    if (e.key === 'ArrowUp' && el.selectionStart === 0 && i > 0) {
      e.preventDefault()
      setFocusNext({ id: blocks[i - 1].id, caret: blocks[i - 1].text.length })
    }
    if (e.key === 'ArrowDown' && el.selectionEnd === b.text.length && i < blocks.length - 1) {
      e.preventDefault()
      setFocusNext({ id: blocks[i + 1].id, caret: 0 })
    }
  }

  return (
    <div className="sheet-backdrop journal-backdrop" onClick={props.onClose}>
      <section className="journal" role="dialog" aria-label={`Journal, ${longDay(props.day)}`} onClick={(e) => e.stopPropagation()}>
        <header className="journal-head">
          <button className="ghost arrow" aria-label="Previous day" onClick={() => props.onDay(-1)}>
            ‹
          </button>
          <div className="journal-day">
            <small>{props.isToday ? 'Today' : 'Journal'}</small>
            <h2>{longDay(props.day)}</h2>
          </div>
          <button className="ghost arrow" aria-label="Next day" onClick={() => props.onDay(1)}>
            ›
          </button>
          <button className="ghost close" aria-label="Close journal" onClick={props.onClose}>
            ✕
          </button>
        </header>
        {(!!props.done?.length || !!props.leftCount) && (
          <div className="journal-done">
            {props.done?.map((t) => (
              <span key={t.id} className="done-chip">
                <span aria-hidden="true">✓</span> {t.title}
              </span>
            ))}
            {!!props.leftCount && props.onCloseDay && (
              <button type="button" className="done-chip close-chip" onClick={props.onCloseDay}>
                Close the day · {props.leftCount} left
              </button>
            )}
          </div>
        )}
        <div className="journal-page">
          {blocks.map((b, i) => {
            const choices = menuFor(b)
            return (
              <div key={b.id} className={`jb jb-${b.type}${b.checked ? ' checked' : ''}`}>
                {b.type === 'bullet' && <span className="jb-mark" aria-hidden="true" />}
                {b.type === 'todo' && (
                  <input
                    type="checkbox"
                    checked={!!b.checked}
                    aria-label={b.checked ? 'Done' : 'Not done'}
                    onChange={() => save(toggle(blocks, b.id))}
                  />
                )}
                <textarea
                  ref={(el) => {
                    if (el) boxes.current.set(b.id, el)
                    else boxes.current.delete(b.id)
                  }}
                  rows={1}
                  value={b.text}
                  placeholder={
                    i === 0 && b.type === 'text' && blocks.length === 1
                      ? prompt(props.isToday)
                      : i === 0 || b.type !== 'text'
                        ? PLACEHOLDER[b.type]
                        : ''
                  }
                  aria-label={PLACEHOLDER[b.type]}
                  onChange={(e) => onInput(b, e.target.value)}
                  onKeyDown={(e) => onKeyDown(b, i, e)}
                  onBlur={() => window.setTimeout(() => setMenu((m) => (m?.id === b.id ? null : m)), 150)}
                />
                {choices.length > 0 && (
                  <ul className="slash-menu" role="listbox" aria-label="Turn into">
                    {choices.map((c, n) => (
                      <li key={c.type}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={n === menu?.lit}
                          className={n === menu?.lit ? 'lit' : ''}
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
              </div>
            )
          })}
          <button
            type="button"
            className="journal-tail"
            aria-label="Add a line"
            onClick={() => {
              const last = blocks[blocks.length - 1]
              if (last.text || last.type !== 'text') {
                const next = block()
                save([...blocks, next])
                setFocusNext({ id: next.id, caret: 0 })
              } else setFocusNext({ id: last.id, caret: 0 })
            }}
          />
        </div>
      </section>
    </div>
  )
}

export function JournalIcon() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6z" />
      <path d="M6 3v18M10 8h5M10 12h5" />
    </svg>
  )
}
