import { isDayKey, titleOf, type Journal } from './journal'

/** The four places in the app, in the order the tab bar shows them. */
export type Section = 'tasks' | 'journal' | 'notes' | 'maps'

export const SECTIONS: { id: Section; label: string; key: string }[] = [
  { id: 'tasks', label: 'Tasks', key: '1' },
  { id: 'journal', label: 'Journal', key: '2' },
  { id: 'notes', label: 'Notes', key: '3' },
  { id: 'maps', label: 'Mind maps', key: '4' },
]

const live = (j: Journal, key: string) => !!j[key] && !j[key].trashed && !j[key].gone

/** A free page that holds a mind map. */
export const isMindMapPage = (j: Journal, key: string) =>
  !isDayKey(key) && live(j, key) && j[key].blocks.some((b) => b.type === 'mindmap')

/** Which tab lights up for what is open: nothing open is the planner. */
export function sectionOf(j: Journal, openKey: string | null, mapsHome: boolean): Section {
  if (mapsHome) return 'maps'
  if (!openKey) return 'tasks'
  if (isDayKey(openKey)) return 'journal'
  return isMindMapPage(j, openKey) ? 'maps' : 'notes'
}

/** Every mind map page, newest change first. */
export function mindMaps(j: Journal): { key: string; title: string; icon: string; ideas: number; updatedAt: number }[] {
  return Object.keys(j)
    .filter((k) => isMindMapPage(j, k))
    .map((k) => ({
      key: k,
      title: titleOf(j, k),
      icon: j[k].icon || '🧠',
      ideas: j[k].blocks.reduce((n, b) => n + (b.mind?.nodes.length ?? 0), 0),
      updatedAt: j[k].updatedAt,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

/** The note page to open from the Notes tab: the last one looked at if it is still there, else the newest. */
export function noteToOpen(j: Journal, last: string | null): string | null {
  if (last && live(j, last) && !isDayKey(last) && !isMindMapPage(j, last)) return last
  const notes = Object.keys(j).filter((k) => !isDayKey(k) && k.startsWith('p-') && live(j, k) && !isMindMapPage(j, k))
  notes.sort((a, b) => j[b].updatedAt - j[a].updatedAt)
  return notes[0] ?? null
}
