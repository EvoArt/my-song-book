/** What the screens share. The database is the truth; this is the copy on display. */

import type { Arrangement, Item } from '../core/arrangement'
import { activeVersion, bornAt, inSongOrder, KIND_NAMES, looseScrap, type Id, type RecordingInfo, type Scrap, type Song } from '../core/model'
import { audible } from '../core/mixer'
import { same } from '../core/same'
import {
  allRecordings, deleteScrap, loadArrangements, loadScraps, loadSongs, looseRecordings, removeArrangement, removeScrap, removeSong,
  saveArrangement, saveScrap, saveSong,
} from '../platform/db'
import { layersOf } from '../platform/listener'
import { laidOut, mixTrial } from '../platform/mix'
import { play, stop } from '../platform/player'
import { attend } from './recall.svelte'

export const book = $state({
  songs: [] as Song[],
  /** Every scrap, including those made up for loose recordings, which are marked `loose`. */
  scraps: [] as Scrap[],
  arrangements: [] as Arrangement[],
  /** What is known about each recording here, for lengths. One missing has not arrived from another device yet. */
  recordings: {} as Record<Id, RecordingInfo>,
  ready: false,
  message: '',
  /** Goes up when sync has brought something. */
  arrivals: 0,
})

const stored = () => book.scraps.filter((s) => !s.loose)

export async function refresh(): Promise<void> {
  const [songs, scraps, arrangements] = await Promise.all([loadSongs(), loadScraps(), loadArrangements()])
  book.songs = songs
  book.scraps = scraps
  book.arrangements = arrangements
  await relist()
  book.ready = true
}

/** Brings the loose recordings up to date: one appears when the last version using it goes, and goes when it is filed. */
async function relist(): Promise<void> {
  const all = await allRecordings()
  book.recordings = Object.fromEntries(all.map((r) => [r.id, r]))
  const loose = await looseRecordings($state.snapshot(stored()) as Scrap[])
  const wanted = new Set(loose.map((r) => r.id))
  const keep = book.scraps.filter((s) => !s.loose || wanted.has(s.versions[0].recordingId))
  const taken = new Set(keep.map((s) => s.id))
  for (const r of loose) {
    if (keep.some((s) => s.loose && s.versions[0].recordingId === r.id)) continue
    const scrap = looseScrap(r, taken)
    taken.add(scrap.id)
    keep.push(scrap)
  }
  book.scraps = keep
}

let listener = () => {}
/** `work` runs whenever the user has changed something that is worth syncing. */
export const onChanged = (work: () => void) => void (listener = work)
export const changed = () => listener()

/** Call after changing a song, scrap or arrangement in place, or to keep a new one. A loose scrap saved becomes one like the rest. */
export async function save(item: Item): Promise<void> {
  item.updatedAt = Date.now()
  if ('versions' in item) {
    delete item.loose
    if (!book.scraps.includes(item)) book.scraps.push(item)
    await saveScrap($state.snapshot(item) as Scrap)
  } else if ('layout' in item) {
    if (!book.arrangements.includes(item)) book.arrangements.unshift(item)
    await saveArrangement($state.snapshot(item) as Arrangement)
  } else {
    if (!book.songs.includes(item)) book.songs.unshift(item)
    await saveSong($state.snapshot(item) as Song)
  }
  changed()
  await relist()
}

/** A scrap and the audio no other scrap uses. A loose one is only its recording. */
export async function forgetScrap(scrap: Scrap): Promise<void> {
  await deleteScrap($state.snapshot(scrap) as Scrap)
  book.scraps = book.scraps.filter((s) => s.id !== scrap.id)
  changed()
  await relist()
}

/** An arrangement. The scraps in it stay where they are. */
export async function forgetArrangement(arrangement: Arrangement): Promise<void> {
  book.arrangements = book.arrangements.filter((a) => a.id !== arrangement.id)
  await removeArrangement(arrangement.id)
  changed()
}

/** A song, with its scraps and arrangements put back among the ideas first, so that nothing is lost if this stops half way. */
export async function forgetSong(song: Song): Promise<void> {
  for (const item of [...scrapsIn(song.id), ...arrangementsIn(song.id)]) {
    item.songId = null
    await save(item)
  }
  book.songs = book.songs.filter((s) => s.id !== song.id)
  await removeSong(song.id)
  changed()
}

/** The scraps glued into a song, oldest first. */
export const scrapsIn = (songId: Id): Scrap[] => inSongOrder(book.scraps.filter((s) => s.songId === songId), book.songs.find((s) => s.id === songId)?.order)

/** The arrangements kept with a song, latest first. */
export const arrangementsIn = (songId: Id): Arrangement[] => book.arrangements.filter((a) => a.songId === songId).sort((a, b) => b.createdAt - a.createdAt)

/** The song a scrap or arrangement is in, if that song is here. */
export const songOf = ({ songId }: Scrap | Arrangement): Song | undefined => (songId ? book.songs.find((s) => s.id === songId) : undefined)

/** What to call a scrap that has no name. */
export const title = (scrap: Scrap): string => scrap.name || `${KIND_NAMES[scrap.kind]}, ${when(bornAt(scrap))}`

/**
 * For sync: puts `next` in place of `expected`, where null is none. Returns false, and does nothing, if it is not as
 * expected because the user has changed it. The copy on display is checked and replaced in one go, as the next edit
 * will save that copy whole.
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

export async function swapScrap(id: Id, expected: Scrap | null, next: Scrap | null): Promise<boolean> {
  const at = book.scraps.findIndex((s) => s.id === id)
  // One made up for a loose recording is not stored, so sync does not know it.
  const now = at < 0 || book.scraps[at].loose ? null : ($state.snapshot(book.scraps[at]) as Scrap)
  if (!same(now, expected)) return false
  if (next) {
    if (at >= 0) book.scraps[at] = next
    else book.scraps.push(next)
    await saveScrap(next)
  } else if (now) {
    book.scraps.splice(at, 1)
    await removeScrap(id)
  }
  return true
}

export async function swapArrangement(id: Id, expected: Arrangement | null, next: Arrangement | null): Promise<boolean> {
  const at = book.arrangements.findIndex((a) => a.id === id)
  const now = at < 0 ? null : ($state.snapshot(book.arrangements[at]) as Arrangement)
  if (!same(now, expected)) return false
  if (next) {
    if (now) book.arrangements[at] = next
    else book.arrangements.unshift(next)
    await saveArrangement(next)
  } else if (now) {
    book.arrangements.splice(at, 1)
    await removeArrangement(id)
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

/** What is in an arrangement, in order, each with what it is there: "Verse: Tune, Chorus: Strum". */
export const contents = (a: Arrangement): string =>
  a.layout.pieces.map((p) => {
    const scrap = book.scraps.find((s) => s.id === p.scrapId)
    const name = scrap ? title(scrap) : 'something not here'
    return p.role ? `${p.role}: ${name}` : name
  }).join(', ')

/** What to call an arrangement that has no name. */
export const arrangementTitle = (a: Arrangement): string => a.name || `Arrangement, ${when(a.createdAt)}`

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export const when = (time: number) =>
  new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Which scrap or arrangement is playing from a list, if any. */
export const heard = $state({ id: '' as Id | '' })

/** Plays a scrap, or stops it if it is the one playing. */
export const hearScrap = (scrap: Scrap) =>
  attempt(async () => {
    const again = heard.id === scrap.id
    stop()
    heard.id = ''
    if (again) return
    const version = activeVersion(scrap)
    if (!book.recordings[version.recordingId]) throw new Error('That recording is not on this device. If it was made on another one, it may still be on its way.')
    heard.id = scrap.id
    attend(scrap.id)
    const layers = await layersOf(scrap.kind, version).catch((e) => {
      if (heard.id === scrap.id) heard.id = ''
      throw e
    })
    // Stopped, or another one started, while this one was being listened to.
    if (heard.id !== scrap.id) return
    await play(layers, () => {
      if (heard.id === scrap.id) heard.id = ''
    })
  })

/**
 * Plays an arrangement as the bench would, without putting it there, or stops it if it is the one playing. What is worked
 * out for it is not kept, so the bench's own is left alone.
 */
export const hearArrangement = (a: Arrangement) =>
  attempt(async () => {
    const again = heard.id === a.id
    stop()
    heard.id = ''
    if (again) return
    heard.id = a.id
    try {
      const { placed, sources, sampleRate } = await laidOut($state.snapshot(a.layout), book.scraps, book.recordings)
      if (heard.id !== a.id) return
      const mix = await mixTrial(placed, sources, sampleRate, false)
      if (heard.id !== a.id) return
      if (!mix.left.length) throw new Error('There is nothing to hear in it: every idea in it is silent.')
      await play([{ samples: mix.left, right: mix.right === mix.left ? undefined : mix.right, sampleRate }], () => {
        if (heard.id === a.id) heard.id = ''
      })
      const isHeard = audible(placed.map((p) => p.piece))
      attend(...placed.filter((p) => isHeard(p.piece)).map((p) => p.piece.scrapId))
    } catch (e) {
      if (heard.id === a.id) heard.id = ''
      throw e
    }
  })
