/**
 * A song as one file: a zip holding `song.json` and each recording as an ordinary WAV, so the audio is usable
 * without this app. Files from before scraps stood on their own (schema 1) have the parts inside the song.
 */

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { Arrangement } from '../core/arrangement'
import { decodeWav, encodeWav } from '../core/dsp/wav'
import { convertSong, isOldSong, type SongV1 } from '../core/legacy'
import { mergeScraps, newerOf } from '../core/merge'
import { recordingsUsed, SCHEMA, type Recording, type RecordingInfo, type Scrap, type Song } from '../core/model'
import { loadArrangements, loadRecording, loadScraps, loadSongs, saveArrangement, saveRecording, saveScrap, saveSong } from './db'
import { isApp, shareFile } from './native'

interface Manifest {
  app: 'my-song-book'
  schema: number
  song: Song | SongV1
  /** Missing before schema 2. */
  scraps?: Scrap[]
  /** Missing before 0.7.0, which is also why the schema has not gone up: earlier versions pass over these and open the rest. */
  arrangements?: Arrangement[]
  recordings: RecordingInfo[]
}

/** `scraps` should have every scrap the arrangements use, whether it is in the song or not. */
export async function packSong(song: Song, scraps: Scrap[], arrangements: Arrangement[] = []): Promise<Uint8Array<ArrayBuffer>> {
  const files: Zippable = {}
  const recordings: RecordingInfo[] = []
  for (const id of recordingsUsed(scraps)) {
    const recording = await loadRecording(id)
    if (!recording) continue
    const { pcm, ...info } = recording
    recordings.push(info)
    files[`audio/${id}.wav`] = encodeWav(pcm, info.sampleRate)
  }
  const manifest: Manifest = { app: 'my-song-book', schema: SCHEMA, song, scraps: scraps.map(({ loose: _, ...s }) => s), arrangements, recordings }
  files['song.json'] = strToU8(JSON.stringify(manifest, null, 2))
  return zipSync(files, { level: 1 }) as Uint8Array<ArrayBuffer>
}

export function unpackSong(bytes: Uint8Array): { song: Song; scraps: Scrap[]; arrangements: Arrangement[]; recordings: Recording[] } {
  let manifest: Manifest
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
    manifest = JSON.parse(strFromU8(files['song.json']))
  } catch (e) {
    throw new Error('That is not a song file from this app.', { cause: e })
  }
  if (manifest.app !== 'my-song-book') throw new Error('That is not a song file from this app.')
  if (manifest.schema > SCHEMA) throw new Error('That song was saved by a newer version of the app. Update this one first.')
  const recordings = manifest.recordings.map((info) => ({ ...info, pcm: decodeWav(files[`audio/${info.id}.wav`]).pcm }))
  const { song, scraps } = isOldSong(manifest.song) ? convertSong(manifest.song) : { song: manifest.song as Song, scraps: manifest.scraps ?? [] }
  return { song, scraps, arrangements: manifest.arrangements ?? [], recordings }
}

/** Adds a song file to this device, merging with what is already here. Returns what was changed. */
export async function importSong(bytes: Uint8Array): Promise<{ song: Song; scraps: Scrap[]; arrangements: Arrangement[] }> {
  const { song, scraps, arrangements, recordings } = unpackSong(bytes)
  for (const r of recordings) await saveRecording(r)
  const existing = (await loadSongs()).find((s) => s.id === song.id)
  const result = existing ? newerOf(existing, song) : song
  await saveSong(result)
  const here = new Map((await loadScraps()).map((s) => [s.id, s]))
  const merged = scraps.map((s) => (here.has(s.id) ? mergeScraps(here.get(s.id)!, s) : s))
  for (const s of merged) await saveScrap(s)
  const kept = new Map((await loadArrangements()).map((a) => [a.id, a]))
  const arranged = arrangements.map((a) => (kept.has(a.id) ? newerOf(kept.get(a.id)!, a) : a))
  for (const a of arranged) await saveArrangement(a)
  return { song: result, scraps: merged, arrangements: arranged }
}

/** Hands the file to the user: Android's share menu in the app, an ordinary download in a browser. */
export async function giveSong(song: Song, scraps: Scrap[], arrangements: Arrangement[]): Promise<void> {
  const bytes = await packSong(song, scraps, arrangements)
  const name = `${song.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'song'}.songbook.zip`
  if (isApp) return shareFile(name, bytes)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
