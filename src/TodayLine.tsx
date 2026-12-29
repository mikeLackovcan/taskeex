import { nowNext, plannedAhead } from './review'
import { formatTime, onDay, type Task } from './schedule'

/** "45 min", "2 h", "2 h 30 min" */
export function span(minutes: number) {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return `${m} min`
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
}

/** Plans after this hour count as the evening; the day's free time is counted up to it. */
const DAY_END = 22 * 60
const EVENING = 18 * 60

/**
 * One calm line about today: what is on now or next, how full the rest of the day is,
 * and, in the evening, a way to close the day.
 */
export function TodayLine(props: {
  tasks: Task[]
  today: string
  minutes: number
  leftCount: number
  onOpen: (task: Task) => void
  onCloseDay: () => void
  onPlanTomorrow: () => void
}) {
  const { now, next } = nowNext(props.tasks, props.today, props.minutes)
  const ahead = plannedAhead(props.tasks, props.today, props.minutes)
  const free = Math.max(0, DAY_END - props.minutes)
  const full = ahead > free
  const evening = props.minutes >= EVENING

  // Everything on today is ticked: say so calmly, and offer one next step.
  const todays = onDay(props.tasks, props.today)
  if (todays.length > 0 && todays.every((t) => t.done)) {
    return (
      <div className="today-line all-clear" role="status">
        <span className="tl-clear">
          <i className="tl-check" aria-hidden="true" />
          <b>All clear.</b> {todays.length === 1 ? 'Today’s one thing is done.' : `All ${todays.length} things done today.`}
        </span>
        <button className="tl-close" onClick={props.onPlanTomorrow}>
          Plan tomorrow
        </button>
      </div>
    )
  }

  const parts: React.ReactNode[] = []
  if (now) {
    parts.push(
      <button key="now" className="tl-task" onClick={() => props.onOpen(now)}>
        <i className="tl-dot live" aria-hidden="true" />
        <b>{now.title}</b>
        <span>{span(now.start! + now.duration - props.minutes)} left</span>
      </button>,
    )
  } else if (next) {
    parts.push(
      <button key="next" className="tl-task" onClick={() => props.onOpen(next)}>
        <i className="tl-dot" aria-hidden="true" />
        <span>Next</span>
        <b>{next.title}</b>
        <span>
          {formatTime(next.start!)}, in {span(next.start! - props.minutes)}
        </span>
      </button>,
    )
  }
  if (ahead > 0 && !evening) {
    parts.push(
      <span key="load" className={`tl-load${full ? ' full' : ''}`} title="Planned for the rest of today, against the time left until 22:00">
        {full ? `Over-full: ${span(ahead)} planned, ${span(free)} left` : `${span(ahead)} planned of ${span(free)} left`}
      </span>,
    )
  }
  if (evening && props.leftCount > 0) {
    parts.push(
      <button key="close" className="tl-close" onClick={props.onCloseDay}>
        Close the day · {props.leftCount} left
      </button>,
    )
  }
  if (!parts.length) return null
  return (
    <div className="today-line" role="status">
      {parts}
    </div>
  )
}
