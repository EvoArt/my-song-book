/** What the screens share. The database is the truth; this is the copy on display. */

import type { RecordingInfo, Song } from '../core/model'
import { loadSongs, looseRecordings, saveSong } from '../platform/db'

export const book = $state({ songs: [] as Song[], loose: [] as RecordingInfo[], ready: false, message: '' })

export async function refresh(): Promise<void> {
  const songs = await loadSongs()
  book.songs = songs
  book.loose = await looseRecordings(songs)
  book.ready = true
}

/** Call after changing a song in place. */
export async function save(song: Song): Promise<void> {
  song.updatedAt = Date.now()
  await saveSong($state.snapshot(song) as Song)
  book.loose = await looseRecordings($state.snapshot(book.songs) as Song[])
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
