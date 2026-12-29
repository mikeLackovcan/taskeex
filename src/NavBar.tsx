import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SECTIONS, type Section } from './nav'

const ICONS: Record<Section, ReactNode> = {
  tasks: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4M9 14.5l2 2 4-4" />
    </>
  ),
  journal: (
    <>
      <path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6z" />
      <path d="M6 3v18M10 8h5M10 12h5" />
    </>
  ),
  notes: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>
  ),
  maps: (
    <>
      <circle cx="12" cy="12" r="3" />
      <circle cx="4.5" cy="6" r="2" />
      <circle cx="19.5" cy="6" r="2" />
      <circle cx="19.5" cy="18" r="2" />
      <path d="M6.2 7.2 9.6 10.2M17.8 7.2l-3.4 3M17.8 16.8l-3.4-3" />
    </>
  ),
}

const typing = (el: Element | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

/**
 * The four places in the app, always in sight: a bar at the thumb on a phone,
 * a slim rail on the left on a computer. Keys 1 to 4 jump there too.
 */
export function NavBar(props: { current: Section; onGo: (s: Section) => void }) {
  const onGo = useRef(props.onGo)
  onGo.current = props.onGo
  // On a phone the bar steps aside while the keyboard is up, so writing gets the room.
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    const vv = window.visualViewport
    let tallest = window.innerHeight
    const check = () => {
      tallest = Math.max(tallest, window.innerHeight)
      const keyboard = !!vv && vv.height < tallest - 120
      setHidden(keyboard && typing(document.activeElement))
    }
    const later = () => setTimeout(check, 0)
    document.addEventListener('focusin', later)
    document.addEventListener('focusout', later)
    vv?.addEventListener('resize', check)
    return () => {
      document.removeEventListener('focusin', later)
      document.removeEventListener('focusout', later)
      vv?.removeEventListener('resize', check)
    }
  }, [])
  useEffect(() => {
    document.documentElement.classList.toggle('nav-typing', hidden)
  }, [hidden])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || typing(e.target as Element)) return
      const s = SECTIONS.find((x) => x.key === e.key)
      if (!s) return
      // Leave number keys alone while a sheet or menu is open over the page.
      if (document.querySelector('.sheet-backdrop, .mm.full')) return
      e.preventDefault()
      onGo.current(s.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <nav className="nav" aria-label="Sections">
      {SECTIONS.map((s) => (
        <button
          key={s.id}
          type="button"
          className={`nav-tab${props.current === s.id ? ' on' : ''}`}
          aria-current={props.current === s.id ? 'page' : undefined}
          title={`${s.label} (${s.key})`}
          onClick={() => props.onGo(s.id)}
        >
          <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ICONS[s.id]}
          </svg>
          <span>{s.label}</span>
        </button>
      ))}
    </nav>
  )
}
