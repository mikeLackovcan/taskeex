import { useEffect, useMemo, useRef, useState } from 'react'
import { Editor } from './Editor'
import { TEMPLATES, fromSaved } from './templates'
import type { SyncState } from './useJournalCloud'
import { GoogleG } from './GoogleG'
import {
  DAY_TEMPLATE,
  allMarkdown,
  backup,
  duplicatePage,
  favourites,
  mergeJournals,
  movePage,
  moveTargets,
  readBackup,
  backlinks,
  childPages,
  forget,
  isDayKey,
  isEmpty,
  longDay,
  newPage,
  onThisDay,
  pathTo,
  restore,
  search,
  titleOf,
  toMarkdown,
  trash,
  trashed,
  type Block,
  type Journal,
  type Page,
} from './journal'
import type { Task } from './schedule'
import { plainText as plainLine } from './inline'

export const TRASH = 'trash'

/** Soft colour covers; they need no pictures stored anywhere. */
export const COVERS: Record<string, string> = {
  sky: 'linear-gradient(120deg, #a1c4fd, #c2e9fb)',
  peach: 'linear-gradient(120deg, #ffd1a9, #ff9a9e)',
  mint: 'linear-gradient(120deg, #b7f8db, #50a7c2)',
  lilac: 'linear-gradient(120deg, #e0c3fc, #8ec5fc)',
  sun: 'linear-gradient(120deg, #fddb92, #f6a35c)',
  forest: 'linear-gradient(120deg, #2f6d5a, #93c47d)',
  night: 'linear-gradient(120deg, #1e2a4a, #4b5d9a)',
  sand: 'linear-gradient(120deg, #f3e7d3, #d8b88a)',
}

const ICONS = ['📝', '📌', '💡', '🎯', '📚', '✅', '🌱', '🏃', '🍎', '💼', '🏠', '✈️', '🎨', '🎵', '💰', '❤️', '⭐', '🔥', '🧠', '🛠️', '📅', '☕', '🌙', '🌿']

/** The empty day page asks one small question, which fits the time of day. */
function dayPrompt(isToday: boolean, now = new Date()) {
  if (!isToday) return 'How did the day go?'
  const h = now.getHours()
  if (h < 12) return 'What matters most today?'
  if (h >= 17) return 'How did today go? What went well?'
  return 'Write, or type / for blocks'
}

const shortDay = (day: string) => {
  const d = new Date(`${day}T00:00`)
  const other = d.getFullYear() !== new Date().getFullYear()
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(other ? { year: 'numeric' } : {}) })
}

function saveFile(name: string, text: string, type = 'text/markdown') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'Untitled'}.md`

type Props = {
  journal: Journal
  setJournal: (update: (j: Journal) => Journal) => void
  openKey: string
  sync: SyncState
  /** Set while signed out: opens the sign-in panel, so pages can be saved to the account. */
  onSignIn?: () => void
  onOpen: (key: string) => void
  onClose: () => void
  todayKey: string
  doneOn: (day: string) => Task[]
  leftCount: (day: string) => number
  onCloseDay: (day: string) => void
  onDay: (step: number) => void
  tasks: Task[]
  onMakeTask: (text: string) => string
  onTaskDone: (id: string) => void
}

/** Days and free pages, side by side: a small Notion inside the planner. */
export function Notebook(props: Props) {
  const { journal, openKey } = props
  const [side, setSide] = useState(false)
  const [finding, setFinding] = useState(false)
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [pageMenu, setPageMenu] = useState(false)
  const [picking, setPicking] = useState(false)
  const [coverPick, setCoverPick] = useState(false)
  const [focusSignal, setFocusSignal] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [backupOpen, setBackupOpen] = useState(false)
  const titleRef = useRef<HTMLTextAreaElement>(null)

  const isDay = isDayKey(openKey)
  const page = journal[openKey]

  const put = (key: string, patch: Partial<Page>) =>
    props.setJournal((j) => ({ ...j, [key]: { ...(j[key] ?? { blocks: [] }), ...patch, updatedAt: Date.now() } }))

  const go = (key: string) => {
    props.onOpen(key)
    setSide(false)
    setPageMenu(false)
    setPicking(false)
  }

  const addPage = (parent?: string, openIt = true, title = '', extra: Partial<Page> = {}) => {
    const { key, page: p } = newPage(parent, title)
    props.setJournal((j) => ({ ...j, [key]: { ...p, ...extra } }))
    if (parent) setOpen((s) => new Set(s).add(parent))
    if (openIt) go(key)
    return key
  }

  // Show the open page in the list, with the pages around it unfolded.
  useEffect(() => {
    if (isDay) return
    const path = pathTo(journal, openKey).slice(0, -1)
    if (path.some((k) => !open.has(k))) setOpen((s) => new Set([...s, ...path]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey])

  // A fresh, untitled page starts with the cursor in its title.
  useEffect(() => {
    if (!isDay && page && !page.title && isEmpty(page.blocks)) titleRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openKey])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setFinding(true)
        return
      }
      if (e.key !== 'Escape') return
      const el = document.activeElement
      if (finding || pageMenu || picking) {
        setFinding(false)
        setPageMenu(false)
        setPicking(false)
      } else if (side) setSide(false)
      else if (!(el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)) props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [finding, pageMenu, picking, side, props])

  useEffect(() => {
    if (!note) return
    const t = window.setTimeout(() => setNote(null), 2200)
    return () => window.clearTimeout(t)
  }, [note])

  const recentDays = useMemo(
    () =>
      Object.keys(journal)
        .filter((k) => isDayKey(k) && k !== props.todayKey && !isEmpty(journal[k].blocks))
        .sort()
        .reverse()
        .slice(0, 5),
    [journal, props.todayKey],
  )

  const bin = trashed(journal)
  const title = isDay ? longDay(openKey) : openKey === TRASH ? 'Trash' : titleOf(journal, openKey)
  const path = isDay || openKey === TRASH ? [] : pathTo(journal, openKey)

  const copyMarkdown = async () => {
    setPageMenu(false)
    try {
      await navigator.clipboard.writeText(toMarkdown(journal, openKey))
      setNote('Copied as Markdown')
    } catch {
      setNote('Could not copy here. Try Download instead.')
    }
  }

  const tree = (parent: string | undefined, depth: number): React.ReactNode =>
    childPages(journal, parent).map((k) => {
      const kids = childPages(journal, k)
      const unfolded = open.has(k)
      return (
        <div key={k}>
          <div className={`nb-row${k === openKey ? ' on' : ''}`} style={{ paddingLeft: 6 + depth * 14 }}>
            <button
              type="button"
              className={`nb-fold${unfolded ? ' open' : ''}${kids.length ? '' : ' empty'}`}
              aria-label={unfolded ? 'Fold' : 'Unfold'}
              onClick={() =>
                setOpen((s) => {
                  const n = new Set(s)
                  if (n.has(k)) n.delete(k)
                  else n.add(k)
                  return n
                })
              }
            >
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M4 2.5 8 6l-4 3.5z" fill="currentColor" />
              </svg>
            </button>
            <button type="button" className="nb-link" onClick={() => go(k)}>
              <span className="nb-icon" aria-hidden="true">
                {journal[k].icon || '📄'}
              </span>
              <span className="nb-name">{titleOf(journal, k)}</span>
            </button>
            <button type="button" className="nb-add" aria-label={`New page inside ${titleOf(journal, k)}`} title="Add a page inside" onClick={() => addPage(k)}>
              +
            </button>
          </div>
          {unfolded && kids.length > 0 && tree(k, depth + 1)}
        </div>
      )
    })

  return (
    <div className="nb-backdrop">
      <div className="notebook" role="dialog" aria-label={`Notebook: ${title}`}>
        <aside className={`nb-side${side ? ' shown' : ''}`} aria-label="Pages">
          <div className="nb-side-head">
            <b>Notebook</b>
            <button type="button" className="ghost nb-hide" aria-label="Hide pages" onClick={() => setSide(false)}>
              ✕
            </button>
          </div>
          <button type="button" className="nb-row nb-tool" onClick={() => setFinding(true)}>
            <span className="nb-icon" aria-hidden="true">
              🔍
            </span>
            <span className="nb-name">Search</span>
            <kbd>Ctrl K</kbd>
          </button>
          {favourites(journal).length > 0 && (
            <>
              <p className="nb-sec">Favourites</p>
              {favourites(journal).map((k) => (
                <button key={k} type="button" className={`nb-row nb-tool${openKey === k ? ' on' : ''}`} onClick={() => go(k)}>
                  <span className="nb-icon" aria-hidden="true">
                    {journal[k].icon || '📄'}
                  </span>
                  <span className="nb-name">{titleOf(journal, k)}</span>
                </button>
              ))}
            </>
          )}
          <p className="nb-sec">Journal</p>
          <button type="button" className={`nb-row nb-tool${openKey === props.todayKey ? ' on' : ''}`} onClick={() => go(props.todayKey)}>
            <span className="nb-icon" aria-hidden="true">
              ☀️
            </span>
            <span className="nb-name">Today</span>
          </button>
          {recentDays.map((d) => (
            <button key={d} type="button" className={`nb-row nb-tool${openKey === d ? ' on' : ''}`} onClick={() => go(d)}>
              <span className="nb-icon" aria-hidden="true">
                🗓️
              </span>
              <span className="nb-name">{shortDay(d)}</span>
            </button>
          ))}
          <p className="nb-sec">
            Pages
            <button type="button" className="nb-add shown" aria-label="New page" title="New page" onClick={() => addPage()}>
              +
            </button>
          </p>
          <div className="nb-tree">
            {tree(undefined, 0)}
            {childPages(journal).length === 0 && (
              <button type="button" className="nb-row nb-tool nb-empty" onClick={() => addPage()}>
                <span className="nb-icon" aria-hidden="true">
                  ＋
                </span>
                <span className="nb-name">New page</span>
              </button>
            )}
          </div>
          <button
            type="button"
            className="nb-row nb-tool"
            onClick={() => {
              const t = TEMPLATES.find((x) => x.id === 'mindmap')!
              addPage(undefined, true, t.name, { icon: t.icon, blocks: t.blocks() })
            }}
          >
            <span className="nb-icon" aria-hidden="true">
              🧠
            </span>
            <span className="nb-name">New mind map</span>
          </button>
          <button type="button" className={`nb-row nb-tool nb-trash${openKey === TRASH ? ' on' : ''}`} onClick={() => go(TRASH)}>
            <span className="nb-icon" aria-hidden="true">
              🗑️
            </span>
            <span className="nb-name">Trash</span>
            {bin.length > 0 && <small>{bin.length}</small>}
          </button>
          <button type="button" className="nb-row nb-tool" aria-expanded={backupOpen} onClick={() => setBackupOpen((o) => !o)}>
            <span className="nb-icon" aria-hidden="true">
              💾
            </span>
            <span className="nb-name">Back up</span>
          </button>
          {backupOpen && (
            <div className="nb-backup">
              <button
                type="button"
                onClick={() => {
                  saveFile(`Taskeex notebook ${props.todayKey}.json`, backup(journal), 'application/json')
                  setNote('Backup saved')
                }}
              >
                Download a backup
              </button>
              <label>
                Restore a backup…
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (!file) return
                    const pages = readBackup(await file.text())
                    if (!pages) return setNote('That file is not a Taskeex backup')
                    props.setJournal((j) => mergeJournals(j, pages))
                    setNote(`Restored ${Object.keys(pages).length} pages`)
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  saveFile(`Taskeex notebook ${props.todayKey}.md`, allMarkdown(journal))
                  setNote('Saved as Markdown')
                }}
              >
                Everything as Markdown
              </button>
              <small>Restoring adds what is missing and keeps the newer copy of each page, so nothing is lost.</small>
            </div>
          )}
        </aside>
        {side && <div className="nb-scrim" onClick={() => setSide(false)} />}

        <main className="nb-main">
          <header className="nb-top">
            <button type="button" className="ghost nb-menu-btn" aria-label="Show pages" onClick={() => setSide(true)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
            <nav className="nb-path" aria-label="Where this page is">
              {isDay ? (
                <>
                  <button type="button" className="ghost arrow" aria-label="Previous day" onClick={() => props.onDay(-1)}>
                    ‹
                  </button>
                  <span className="nb-crumb">{openKey === props.todayKey ? 'Today' : shortDay(openKey)}</span>
                  <button type="button" className="ghost arrow" aria-label="Next day" onClick={() => props.onDay(1)}>
                    ›
                  </button>
                </>
              ) : (
                path.map((k, n) => (
                  <span key={k} className="nb-crumb-wrap">
                    {n > 0 && <span className="nb-slash">/</span>}
                    <button type="button" className="nb-crumb" onClick={() => go(k)}>
                      {journal[k]?.icon ? `${journal[k].icon} ` : ''}
                      {titleOf(journal, k)}
                    </button>
                  </span>
                ))
              )}
              {openKey === TRASH && <span className="nb-crumb">Trash</span>}
            </nav>
            {props.onSignIn ? (
              <button type="button" className="nb-signin" onClick={props.onSignIn} title="Sign in to save your pages to your account">
                <GoogleG />
                <span>Sign in to sync</span>
              </button>
            ) : (
              <SyncDot state={props.sync} />
            )}
            {!isDay && page && openKey !== TRASH && !page.gone && (
              <button
                type="button"
                className={`ghost nb-star${page.fav ? ' on' : ''}`}
                aria-label={page.fav ? 'Remove from favourites' : 'Add to favourites'}
                aria-pressed={!!page.fav}
                title={page.fav ? 'Remove from favourites' : 'Add to favourites'}
                onClick={() => put(openKey, { fav: !page.fav || undefined })}
              >
                {page.fav ? '★' : '☆'}
              </button>
            )}
            {openKey !== TRASH && (
              <div className="nb-more-wrap">
                <button type="button" className="ghost nb-more" aria-label="Page options" aria-expanded={pageMenu} onClick={() => setPageMenu((m) => !m)}>
                  ···
                </button>
                {pageMenu && (
                  <div className="block-menu nb-page-menu" role="menu">
                    <button type="button" role="menuitem" onClick={copyMarkdown}>
                      Copy as Markdown
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        saveFile(fileName(title), toMarkdown(journal, openKey))
                        setPageMenu(false)
                      }}
                    >
                      Download as Markdown
                    </button>
                    {isDay && page && !isEmpty(page.blocks) && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          put(DAY_TEMPLATE, { blocks: page.blocks.map((b) => ({ ...b, ...(b.type === 'todo' ? { checked: false } : {}) })) })
                          setPageMenu(false)
                          setNote('Saved as your day template')
                        }}
                      >
                        Use as my day template
                      </button>
                    )}
                    {!isDay && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setPageMenu(false)
                            setMoving(true)
                          }}
                        >
                          Move to…
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            const r = duplicatePage(journal, openKey)
                            props.setJournal(() => r.journal)
                            setNote('Copied')
                            go(r.key)
                          }}
                        >
                          Duplicate
                        </button>
                      </>
                    )}
                    {!isDay && (
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => {
                          const parent = page?.parent
                          props.setJournal((j) => trash(j, openKey))
                          setNote('Moved to Trash')
                          go(parent && journal[parent] && !journal[parent].trashed ? parent : props.todayKey)
                        }}
                      >
                        Move to Trash
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <button type="button" className="ghost close" aria-label="Close notebook" onClick={props.onClose}>
              ✕
            </button>
          </header>

          <div className="nb-scroll">
            <div className="nb-col">
              {openKey === TRASH ? (
                <TrashList
                  journal={journal}
                  keys={bin}
                  onRestore={(k) => {
                    props.setJournal((j) => restore(j, k))
                    go(k)
                  }}
                  onForget={(k) => props.setJournal((j) => forget(j, k))}
                />
              ) : isDay ? (
                <>
                  <div className="nb-dayhead">
                    <small>{openKey === props.todayKey ? 'Today' : 'Journal'}</small>
                    <h1>{longDay(openKey)}</h1>
                  </div>
                  <Lookback items={onThisDay(journal, openKey)} onOpen={go} />
                  <DayDone day={openKey} done={props.doneOn(openKey)} left={openKey <= props.todayKey ? props.leftCount(openKey) : 0} onCloseDay={() => props.onCloseDay(openKey)} />
                  <Editor
                    pageKey={openKey}
                    blocks={page?.blocks ?? []}
                    onChange={(blocks: Block[]) => put(openKey, { blocks })}
                    prompt={dayPrompt(openKey === props.todayKey)}
                    journal={journal}
                    onOpenPage={go}
                    todayKey={props.todayKey}
                    tasks={props.tasks}
                    onMakeTask={props.onMakeTask}
                    onTaskDone={props.onTaskDone}
                    onNewPage={(t) => addPage(undefined, false, t)}
                  >
                    {isEmpty(page?.blocks ?? []) && (
                      <Starts
                        own={journal[DAY_TEMPLATE]?.blocks.length ? journal[DAY_TEMPLATE].blocks : undefined}
                        day
                        onPick={(blocks) => put(openKey, { blocks })}
                      />
                    )}
                    <Backlinks journal={journal} keys={backlinks(journal, openKey)} onOpen={go} />
                  </Editor>
                </>
              ) : page && !page.gone ? (
                <>
                  {page.trashed && (
                    <div className="nb-banner">
                      This page is in the Trash.
                      <button type="button" className="pill" onClick={() => props.setJournal((j) => restore(j, openKey))}>
                        Restore
                      </button>
                    </div>
                  )}
                  {page.cover && COVERS[page.cover] && (
                    <div className="nb-cover" style={{ background: COVERS[page.cover] }}>
                      <button type="button" className="nb-cover-btn" onClick={() => setCoverPick((c) => !c)}>
                        Change cover
                      </button>
                    </div>
                  )}
                  {coverPick && (
                    <div className="nb-covers" role="menu" aria-label="Pick a cover">
                      {Object.entries(COVERS).map(([k, bg]) => (
                        <button
                          key={k}
                          type="button"
                          role="menuitem"
                          aria-label={`${k} cover`}
                          className={page.cover === k ? 'lit' : ''}
                          style={{ background: bg }}
                          onClick={() => {
                            put(openKey, { cover: k })
                            setCoverPick(false)
                          }}
                        />
                      ))}
                      {page.cover && (
                        <button
                          type="button"
                          role="menuitem"
                          className="nb-nocover"
                          onClick={() => {
                            put(openKey, { cover: undefined })
                            setCoverPick(false)
                          }}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                  <div className={`nb-pagehead${page.cover && page.icon ? ' covered' : ''}`}>
                    {!page.cover && (
                      <button type="button" className="nb-addicon nb-addcover" onClick={() => setCoverPick((c) => !c)}>
                        ▭ Add cover
                      </button>
                    )}
                    <div className="nb-icon-wrap">
                      {page.icon ? (
                        <button type="button" className="nb-bigicon" aria-label="Change icon" onClick={() => setPicking((p) => !p)}>
                          {page.icon}
                        </button>
                      ) : (
                        <button type="button" className="nb-addicon" onClick={() => setPicking((p) => !p)}>
                          ☺ Add icon
                        </button>
                      )}
                      {picking && (
                        <div className="nb-picker" role="menu" aria-label="Pick an icon">
                          {ICONS.map((e) => (
                            <button
                              key={e}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                put(openKey, { icon: e })
                                setPicking(false)
                              }}
                            >
                              {e}
                            </button>
                          ))}
                          {page.icon && (
                            <button
                              type="button"
                              role="menuitem"
                              className="nb-noicon"
                              onClick={() => {
                                put(openKey, { icon: undefined })
                                setPicking(false)
                              }}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <textarea
                      ref={titleRef}
                      className="nb-title"
                      rows={1}
                      placeholder="Untitled"
                      aria-label="Page title"
                      value={page.title ?? ''}
                      onChange={(e) => {
                        put(openKey, { title: e.target.value.replace(/\n/g, '') })
                        e.target.style.height = '0'
                        e.target.style.height = `${e.target.scrollHeight}px`
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'ArrowDown') {
                          e.preventDefault()
                          setFocusSignal((n) => n + 1)
                        }
                      }}
                    />
                  </div>
                  <Editor
                    pageKey={openKey}
                    blocks={page.blocks}
                    onChange={(blocks) => put(openKey, { blocks })}
                    prompt="Write, or type / for headings, lists, toggles and more"
                    journal={journal}
                    onOpenPage={go}
                    todayKey={props.todayKey}
                    tasks={props.tasks}
                    onMakeTask={props.onMakeTask}
                    onTaskDone={props.onTaskDone}
                    onNewPage={(t) => addPage(openKey, false, t)}
                    focusSignal={focusSignal}
                    noAutoFocus={!page.title}
                  >
                    {isEmpty(page.blocks) && (
                      <Starts
                        onPick={(blocks, t) =>
                          put(openKey, { blocks, ...(t && !page.icon ? { icon: t.icon } : {}), ...(t && !page.title ? { title: t.name } : {}) })
                        }
                      />
                    )}
                    <Backlinks journal={journal} keys={backlinks(journal, openKey)} onOpen={go} />
                  </Editor>
                  {childPages(journal, openKey).filter((k) => !page.blocks.some((b) => b.ref === k)).length > 0 && (
                    <div className="nb-children">
                      {childPages(journal, openKey)
                        .filter((k) => !page.blocks.some((b) => b.ref === k))
                        .map((k) => (
                          <button key={k} type="button" className="jb-pagelink" onClick={() => go(k)}>
                            <span className="jb-pageicon" aria-hidden="true">
                              {journal[k].icon || '📄'}
                            </span>
                            <span>{titleOf(journal, k)}</span>
                          </button>
                        ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="nb-missing">
                  <p>This page was deleted.</p>
                  <button type="button" className="pill" onClick={() => go(props.todayKey)}>
                    Go to today
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
        {moving && (
          <Mover
            journal={journal}
            pageKey={openKey}
            onPick={(parent) => {
              props.setJournal((j) => movePage(j, openKey, parent))
              if (parent) setOpen((o) => new Set([...o, ...pathTo(journal, parent)]))
              setMoving(false)
              setNote(parent ? `Moved into ${titleOf(journal, parent)}` : 'Moved to the top level')
            }}
            onClose={() => setMoving(false)}
          />
        )}
        {finding && <Finder journal={journal} onPick={(k) => (setFinding(false), go(k))} onClose={() => setFinding(false)} />}
        {note && (
          <div className="nb-note" role="status">
            {note}
          </div>
        )}
      </div>
    </div>
  )
}

function SyncDot({ state }: { state: SyncState }) {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    window.addEventListener('online', on)
    window.addEventListener('offline', on)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', on)
    }
  }, [])
  const s = !online && state !== 'local' ? 'waiting' : state
  const label = {
    local: 'Saved on this device',
    saving: 'Saving…',
    synced: 'Saved and synced',
    waiting: 'Saved here, will sync when online',
  }[s]
  return (
    <span className={`nb-sync ${s}`} title={label} role="status">
      <i aria-hidden="true" />
      <span>{s === 'synced' ? 'Synced' : s === 'saving' ? 'Saving' : s === 'waiting' ? 'Offline' : 'On this device'}</span>
    </span>
  )
}

/** Ready-made starts for an empty page. */
function Starts(props: { day?: boolean; own?: Block[]; onPick: (blocks: Block[], t?: (typeof TEMPLATES)[number]) => void }) {
  const list = TEMPLATES.filter((t) => !props.day || t.forDay)
  return (
    <div className="nb-starts">
      <p className="nb-sec">Start with</p>
      <div className="nb-start-row">
        {props.own && (
          <button type="button" className="nb-start" onClick={() => props.onPick(fromSaved(props.own!))}>
            <span aria-hidden="true">⭐</span> My template
          </button>
        )}
        {list.map((t) => (
          <button key={t.id} type="button" className="nb-start" onClick={() => props.onPick(t.blocks(), t)}>
            <span aria-hidden="true">{t.icon}</span> {t.name}
          </button>
        ))}
      </div>
    </div>
  )
}

function Lookback(props: { items: { key: string; label: string; line: string }[]; onOpen: (key: string) => void }) {
  if (!props.items.length) return null
  return (
    <div className="nb-lookback">
      <p className="nb-sec">On this day</p>
      {props.items.map((it) => (
        <button key={it.key} type="button" className="nb-memory" onClick={() => props.onOpen(it.key)}>
          <small>{it.label}</small>
          <span>{plainLine(it.line)}</span>
        </button>
      ))}
    </div>
  )
}

function Backlinks(props: { journal: Journal; keys: string[]; onOpen: (key: string) => void }) {
  if (!props.keys.length) return null
  return (
    <div className="nb-backlinks">
      <p className="nb-sec">Linked from</p>
      {props.keys.map((k) => (
        <button key={k} type="button" className="jb-pagelink" onClick={() => props.onOpen(k)}>
          <span className="jb-pageicon" aria-hidden="true">
            {isDayKey(k) ? '🗓️' : props.journal[k].icon || '📄'}
          </span>
          <span>{titleOf(props.journal, k)}</span>
        </button>
      ))}
    </div>
  )
}

function DayDone(props: { day: string; done: Task[]; left: number; onCloseDay: () => void }) {
  if (!props.done.length && !props.left) return null
  return (
    <div className="journal-done">
      {props.done.map((t) => (
        <span key={t.id} className="done-chip">
          <span aria-hidden="true">✓</span> {t.title}
        </span>
      ))}
      {props.left > 0 && (
        <button type="button" className="done-chip close-chip" onClick={props.onCloseDay}>
          Close the day · {props.left} left
        </button>
      )}
    </div>
  )
}

function TrashList(props: { journal: Journal; keys: string[]; onRestore: (k: string) => void; onForget: (k: string) => void }) {
  const [sure, setSure] = useState<string | null>(null)
  return (
    <div className="nb-trashlist">
      <h1 className="nb-title as-text">Trash</h1>
      {props.keys.length === 0 ? (
        <p className="nb-quiet">Nothing in the Trash.</p>
      ) : (
        <ul>
          {props.keys.map((k) => (
            <li key={k}>
              <span className="nb-icon" aria-hidden="true">
                {props.journal[k].icon || '📄'}
              </span>
              <span className="nb-name">{titleOf(props.journal, k)}</span>
              <button type="button" className="pill" onClick={() => props.onRestore(k)}>
                Restore
              </button>
              {sure === k ? (
                <button type="button" className="pill danger" onClick={() => props.onForget(k)}>
                  Delete for good?
                </button>
              ) : (
                <button type="button" className="pill ghost" onClick={() => setSure(k)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Mover(props: { journal: Journal; pageKey: string; onPick: (parent: string | undefined) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const all = moveTargets(props.journal, props.pageKey).filter((k) => titleOf(props.journal, k).toLowerCase().includes(q.trim().toLowerCase()))
  const here = props.journal[props.pageKey]?.parent
  return (
    <div className="nb-finder-backdrop" onClick={props.onClose}>
      <div className="nb-finder" role="dialog" aria-label="Move page" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          type="search"
          placeholder="Move into…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              props.onClose()
            }
          }}
        />
        <ul>
          {here && !q && (
            <li>
              <button type="button" onClick={() => props.onPick(undefined)}>
                <span className="nb-icon" aria-hidden="true">
                  ⬆️
                </span>
                <span className="nb-hit">
                  <b>Top level</b>
                  <small>Not inside another page</small>
                </span>
              </button>
            </li>
          )}
          {all.map((k) => (
            <li key={k}>
              <button type="button" disabled={k === here} onClick={() => props.onPick(k)}>
                <span className="nb-icon" aria-hidden="true">
                  {props.journal[k].icon || '📄'}
                </span>
                <span className="nb-hit">
                  <b>{titleOf(props.journal, k)}</b>
                  {k === here && <small>It is here now</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Finder(props: { journal: Journal; onPick: (key: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [lit, setLit] = useState(0)
  const hits = useMemo(() => search(props.journal, q), [props.journal, q])
  return (
    <div className="nb-finder-backdrop" onClick={props.onClose}>
      <div className="nb-finder" role="dialog" aria-label="Search the notebook" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          type="search"
          placeholder="Search pages and days"
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setLit(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const n = hits.length || 1
              setLit((l) => (l + (e.key === 'ArrowDown' ? 1 : -1) + n) % n)
            }
            if (e.key === 'Enter' && hits[lit]) props.onPick(hits[lit].key)
            if (e.key === 'Escape') {
              e.preventDefault()
              props.onClose()
            }
          }}
        />
        <p className="nb-sec">{q ? `${hits.length || 'No'} result${hits.length === 1 ? '' : 's'}` : 'Recent'}</p>
        <ul>
          {hits.map((h, n) => (
            <li key={h.key}>
              <button type="button" className={n === lit ? 'lit' : ''} onMouseEnter={() => setLit(n)} onClick={() => props.onPick(h.key)}>
                <span className="nb-icon" aria-hidden="true">
                  {h.day ? '🗓️' : props.journal[h.key].icon || '📄'}
                </span>
                <span className="nb-hit">
                  <b>{h.title}</b>
                  {h.snippet && <small>{h.snippet}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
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
