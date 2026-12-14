import { formatTime, type Task } from './schedule'

function shortDay(day: string) {
  return new Date(`${day}T00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}

/**
 * End the day calmly: each task that did not happen gets one tap to say what happens to it.
 * Nothing is red, nothing is called overdue.
 */
export function CloseDaySheet(props: {
  day: string
  isToday: boolean
  left: Task[]
  doneCount: number
  onDone: (id: string) => void
  onTomorrow: (id: string) => void
  onLater: (id: string) => void
  onDrop: (id: string) => void
  onAllTomorrow: () => void
  onClose: () => void
}) {
  const { left } = props
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet close-day" role="dialog" aria-label="Close the day" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2 className="sheet-title as-text">{props.isToday ? 'Close the day' : `Close ${shortDay(props.day)}`}</h2>
          <button className="ghost close" aria-label="Close" onClick={props.onClose}>
            ✕
          </button>
        </div>
        <p className="sheet-note">
          {props.doneCount > 0 && (
            <>
              <b>{props.doneCount} done.</b>{' '}
            </>
          )}
          {left.length === 0
            ? 'Nothing is left over. Enjoy your evening.'
            : left.length === 1
              ? 'One thing didn’t happen. Where should it go?'
              : `${left.length} things didn’t happen. Where should they go?`}
        </p>
        {left.length > 0 && (
          <ul className="left-list">
            {left.map((t) => (
              <li key={t.id}>
                <span className="left-title">
                  {t.title}
                  <small>
                    {t.day !== props.day ? shortDay(t.day!) : ''}
                    {t.day !== props.day && t.start !== undefined ? ' · ' : ''}
                    {t.start !== undefined ? formatTime(t.start) : t.day === props.day ? 'any time' : ''}
                  </small>
                </span>
                <span className="left-actions">
                  <button className="pill done" onClick={() => props.onDone(t.id)} aria-label={`${t.title}: did it`}>
                    Did it
                  </button>
                  <button className="pill" onClick={() => props.onTomorrow(t.id)} aria-label={`${t.title}: tomorrow`}>
                    Tomorrow
                  </button>
                  <button className="pill" onClick={() => props.onLater(t.id)} aria-label={`${t.title}: back to bubbles`}>
                    Later
                  </button>
                  <button className="pill ghost" onClick={() => props.onDrop(t.id)} aria-label={`${t.title}: drop it`}>
                    Drop
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="sheet-actions">
          {left.length > 1 && (
            <button className="primary" onClick={props.onAllTomorrow}>
              All to tomorrow
            </button>
          )}
          <button className={left.length > 1 ? 'ghost' : 'primary'} onClick={props.onClose}>
            {left.length === 0 ? 'Done' : 'Leave for now'}
          </button>
        </div>
      </div>
    </div>
  )
}
