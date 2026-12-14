import { useEffect, useRef, useState } from 'react'
import { changedDays, mergeJournals, type Journal } from './journal'

type Api = typeof import('./cloud')
type Account = import('./cloud').Account

const PUSH_DELAY_MS = 800

/**
 * Keeps journal pages the same on every device signed in to the account.
 * Each day's page is one record; when two devices both changed a day, the later edit wins.
 */
export function useJournalCloud(
  account: Account | null | undefined,
  journal: Journal,
  setJournal: (update: (j: Journal) => Journal) => void,
) {
  const [api, setApi] = useState<Api | null>(null)
  /** The pages as the server last had them. Null until it first answers. */
  const synced = useRef<Journal | null>(null)
  const [heard, setHeard] = useState(0)

  useEffect(() => {
    synced.current = null
    if (!account) return
    let stop = () => {}
    let live = true
    import('./cloud').then((m) => {
      if (!live) return
      setApi(m)
      stop = m.listenJournal(
        account.uid,
        (remote) => {
          synced.current = remote
          setJournal((local) => mergeJournals(local, remote))
          setHeard((n) => n + 1)
        },
        () => {
          // Shown by the task sync, which fails the same way.
        },
      )
    })
    return () => {
      live = false
      stop()
    }
  }, [account, setJournal])

  useEffect(() => {
    if (!api || !account || !synced.current) return
    const base = synced.current
    const days = changedDays(base, journal).filter((d) => !base[d] || journal[d].updatedAt > base[d].updatedAt)
    if (!days.length) return
    const timer = window.setTimeout(() => {
      api.pushJournal(account.uid, Object.fromEntries(days.map((d) => [d, journal[d]]))).catch(() => {})
    }, PUSH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [api, account, journal, heard])
}
