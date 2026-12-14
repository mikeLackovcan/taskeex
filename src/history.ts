// Undo and redo for one page. Typing is grouped into steps by pauses; other changes are steps of their own.

const PAUSE_MS = 1000
const MOST = 200

export class History<T> {
  private past: T[] = []
  private future: T[] = []
  private last = -Infinity

  /** Note that the page is about to change from `before`. */
  record(before: T, hard = false, now = Date.now()) {
    if (hard || now - this.last > PAUSE_MS) {
      this.past.push(before)
      if (this.past.length > MOST) this.past.shift()
    }
    this.last = hard ? -Infinity : now
    this.future = []
  }

  /** The page one step back, given how it is now; null when there is nothing to undo. */
  undo(current: T): T | null {
    const prev = this.past.pop()
    if (prev === undefined) return null
    this.future.push(current)
    this.last = -Infinity
    return prev
  }

  redo(current: T): T | null {
    const next = this.future.pop()
    if (next === undefined) return null
    this.past.push(current)
    this.last = -Infinity
    return next
  }

  clear() {
    this.past = []
    this.future = []
    this.last = -Infinity
  }
}
