/** What the screens share. The database is the truth; this is the copy on display. */

import type { Id, RecordingInfo, Song } from '../core/model'
import { same } from '../core/same'
import { loadSongs, looseRecordings, removeSong, saveSong } from '../platform/db'

export const book = $state({ songs: [] as Song[], loose: [] as RecordingInfo[], ready: false, message: '', /** Goes up when sync has brought something. */ arrivals: 0 })

export async function refresh(): Promise<void> {
  const songs = await loadSongs()
  book.songs = songs
  book.loose = await looseRecordings(songs)
  book.ready = true
}

let listener = () => {}
/** `work` runs whenever the user has changed something that is worth syncing. */
export const onChanged = (work: () => void) => void (listener = work)
export const changed = () => listener()

/** Call after changing a song in place. */
export async function save(song: Song): Promise<void> {
  song.updatedAt = Date.now()
  await saveSong($state.snapshot(song) as Song)
  changed()
  book.loose = await looseRecordings($state.snapshot(book.songs) as Song[])
}

/**
 * For sync: puts `next` in place of `expected`, where null is no song. Returns false, and does nothing, if the song is
 * not as expected because the user has changed it. The copy on display is checked and replaced in one go, as the next
 * edit will save that copy whole.
 */
export async function swapSong(id: Id, expected: Song | null, next: Song | null): Promise<boolean> {
  const at = book.songs.findIndex((s) => s.id === id)
  const now = at < 0 ? null : ($state.snapshot(book.songs[at]) as Song)
  if (!same(now, expected)) return false
  if (next) {
    if (now) book.songs[at] = next
    else book.songs.unshift(next)
    await saveSong(next)
  } else if (now) {
    book.songs.splice(at, 1)
    await removeSong(id)
  }
  return true
}

/** Runs something that may fail, and tells the user if it does. */
export async function attempt(work: () => Promise<void>): Promise<void> {
  try {
    book.message = ''
    await work()
  } catch (e) {
    console.error(e)
    book.message = e instanceof Error ? e.message : String(e)
  }
}

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export const when = (time: number) =>
  new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
