import { mindMaps } from './nav'
import type { Journal } from './journal'

const when = (t: number) => {
  const d = new Date(t)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return `Today ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** All mind maps in one place, with a big button for a new one. */
export function MindMapsHome(props: { journal: Journal; onOpen: (key: string) => void; onNew: () => void }) {
  const maps = mindMaps(props.journal)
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
      </div>
    </div>
  )
}
