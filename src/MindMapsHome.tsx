import { useMemo } from 'react'
import { mindMaps } from './nav'
import type { Journal } from './journal'
import { GROUPS, MIND_TEMPLATES, mindFromTemplate, type MindTemplate } from './mindTemplates'
import { MindThumb } from './MindThumb'

const when = (t: number) => {
  const d = new Date(t)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return `Today ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** A branch word as it reads in a sentence: TO DO becomes To do, OPTION A becomes Option A. */
const label = (w: string) =>
  w
    .split(' ')
    .map((x, i) => (x.length === 1 ? x : i ? x.toLowerCase() : x.charAt(0) + x.slice(1).toLowerCase()))
    .join(' ')

/** All mind maps in one place, with a big button for a new one. */
export function MindMapsHome(props: { journal: Journal; onOpen: (key: string) => void; onNew: () => void; onTemplate: (t: MindTemplate) => void }) {
  const maps = mindMaps(props.journal)
  // Pictures of the ready-made maps, laid out once.
  const previews = useMemo(() => new Map(MIND_TEMPLATES.map((t) => [t.id, mindFromTemplate(t)])), [])
  return (
    <div className="nb-backdrop maps-home" role="region" aria-label="Mind maps">
      <div className="maps-inner">
        <h2 className="maps-title">Mind maps</h2>
        <div className="maps-grid">
          <button type="button" className="map-card map-new" onClick={props.onNew}>
            <span className="map-icon" aria-hidden="true">
              ＋
            </span>
            <b>New mind map</b>
          </button>
          {maps.map((m) => (
            <button key={m.key} type="button" className="map-card" onClick={() => props.onOpen(m.key)}>
              <span className="map-icon" aria-hidden="true">
                {m.icon}
              </span>
              <b>{m.title}</b>
              <small>
                {m.ideas} {m.ideas === 1 ? 'idea' : 'ideas'} · {when(m.updatedAt)}
              </small>
            </button>
          ))}
        </div>
        {maps.length === 0 && <p className="maps-empty">Your mind maps will show here. Start one and drag ideas around it.</p>}

        <h2 className="maps-title maps-ready">Ready-made maps</h2>
        <p className="maps-lead">
          Each one follows a method from the best books on mind maps. Tap one to get your own copy, then tap a word and type over it. Branches marked ✅ can become tasks.
        </p>
        {GROUPS.map((g) => (
          <section key={g} className="maps-group" aria-label={g}>
            <h3 className="maps-group-title">{g}</h3>
            <div className="maps-grid">
              {MIND_TEMPLATES.filter((t) => t.group === g).map((t) => (
                <button key={t.id} type="button" className="map-card map-tpl" onClick={() => props.onTemplate(t)} title={t.question}>
                  <MindThumb map={previews.get(t.id)!} icon={t.icon} />
                  <b>{t.name}</b>
                  <small className="map-from">{t.from}</small>
                  <small className="map-words">{t.branches.map((b) => label(b[0])).join(' · ')}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
