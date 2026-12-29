// "Tasks from notes": pasted notes become draft tasks to check before anything is added,
// like Todoist's Extract tasks. A neat list is read on the device; prose goes to Gemini.
import { useEffect, useState } from 'react'
import { cloudConfigured } from './firebase-config'
import { looksLikeProse, pastedLines, roughDrafts } from './extract'
import { readQuickAdd } from './quickadd'
import { formatDuration, formatTime } from './schedule'

/** What a draft line will become, in a few words: "Fri · 18:00 · 1 h". */
function summary(line: string, now: Date) {
  const q = readQuickAdd(line, now)
  const parts = [
    q.day && new Date(`${q.day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    q.start !== undefined && formatTime(q.start),
    q.duration && formatDuration(q.duration),
    q.repeat && '↻',
    q.priority && `P${q.priority}`,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Bubble'
}

export function NotesSheet(props: { text: string; now: Date; onClose: () => void; onAdd: (lines: string[]) => void }) {
  const [notes, setNotes] = useState(props.text)
  const [drafts, setDrafts] = useState<string[] | null>(() => (props.text && !looksLikeProse(props.text) ? pastedLines(props.text) : null))
  const [asking, setAsking] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  async function ask() {
    setAsking(true)
    setProblem(null)
    try {
      const { askTasks } = await import('./ai')
      const found = await askTasks(notes, props.now)
      if (found.length) setDrafts(found)
      else setProblem('No tasks found in that. You can still write them below.')
      if (!found.length) setDrafts((d) => d ?? [''])
    } catch {
      setProblem('Gemini is not reachable right now, so here is each sentence to tidy by hand.')
      setDrafts(roughDrafts(notes))
    } finally {
      setAsking(false)
    }
  }

  // Prose that was pasted goes straight to Gemini, so the drafts are there when the sheet opens.
  useEffect(() => {
    if (props.text && looksLikeProse(props.text)) {
      if (cloudConfigured) void ask()
      else setDrafts(roughDrafts(props.text))
    }
  }, [])

  const ready = (drafts ?? []).map((d) => d.trim()).filter(Boolean)
  const edit = (i: number, value: string) => setDrafts((d) => d!.map((x, j) => (j === i ? value : x)))

  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet spread notes-sheet" role="dialog" aria-label="Tasks from notes" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <strong className="sheet-title as-text">Tasks from notes</strong>
          <button className="ghost" aria-label="Close" onClick={props.onClose}>
            ✕
          </button>
        </div>

        {drafts === null ? (
          <>
            <textarea
              className="notes-in"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Paste or write notes, an email, a plan… The tasks in it become bubbles you can check first."
              aria-label="Notes"
              rows={6}
              autoFocus
            />
            <div className="sheet-actions">
              <button type="button" className="ghost" disabled={!notes.trim()} onClick={() => setDrafts(roughDrafts(notes))}>
                One task per line
              </button>
              {cloudConfigured && (
                <button type="button" className="primary" disabled={!notes.trim() || asking} onClick={ask}>
                  {asking ? 'Finding tasks…' : '✦ Find the tasks'}
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p className="sheet-note">Check them over. Nothing is added until you say so.</p>
            <ol className="drafts">
              {drafts.map((d, i) => (
                <li key={i}>
                  <input value={d} onChange={(e) => edit(i, e.target.value)} aria-label={`Task ${i + 1}`} autoComplete="off" />
                  <small>{d.trim() ? summary(d, props.now) : ''}</small>
                  <button type="button" className="ghost" aria-label={`Leave out “${d}”`} onClick={() => setDrafts((x) => x!.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                </li>
              ))}
            </ol>
            <button type="button" className="ghost ai" onClick={() => setDrafts((d) => [...d!, ''])}>
              + Another task
            </button>
          </>
        )}

        {asking && drafts !== null && <p className="sheet-note">Finding tasks…</p>}
        {problem && (
          <p className="sheet-note error" role="alert">
            {problem}
          </p>
        )}

        {drafts !== null && (
          <div className="sheet-actions">
            <button type="button" className="ghost" onClick={() => setDrafts(null)}>
              Back to notes
            </button>
            <button className="primary" disabled={!ready.length} onClick={() => props.onAdd(ready)}>
              {ready.length === 1 ? 'Add 1 task' : `Add ${ready.length} tasks`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
