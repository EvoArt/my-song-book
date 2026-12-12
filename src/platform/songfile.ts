/**
 * A song as one file: a zip holding `song.json` and each recording as an ordinary WAV, so the audio is usable
 * without this app.
 */

import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { decodeWav, encodeWav } from '../core/dsp/wav'
import { mergeSongs } from '../core/merge'
import { recordingsUsed, SCHEMA, type Recording, type RecordingInfo, type Song } from '../core/model'
import { loadRecording, loadSongs, saveRecording, saveSong } from './db'
import { isApp, shareFile } from './native'

interface Manifest {
  app: 'my-song-book'
  schema: number
  song: Song
  recordings: RecordingInfo[]
}

export async function packSong(song: Song): Promise<Uint8Array<ArrayBuffer>> {
  const files: Zippable = {}
  const recordings: RecordingInfo[] = []
  for (const id of recordingsUsed([song])) {
    const recording = await loadRecording(id)
    if (!recording) continue
    const { pcm, ...info } = recording
    recordings.push(info)
    files[`audio/${id}.wav`] = encodeWav(pcm, info.sampleRate)
  }
  const manifest: Manifest = { app: 'my-song-book', schema: SCHEMA, song, recordings }
  files['song.json'] = strToU8(JSON.stringify(manifest, null, 2))
  return zipSync(files, { level: 1 }) as Uint8Array<ArrayBuffer>
}

export function unpackSong(bytes: Uint8Array): { song: Song; recordings: Recording[] } {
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
  return { song: manifest.song, recordings }
}

/** Adds a song file to this device, merging with the copy already here if there is one. */
export async function importSong(bytes: Uint8Array): Promise<Song> {
  const { song, recordings } = unpackSong(bytes)
  for (const r of recordings) await saveRecording(r)
  const existing = (await loadSongs()).find((s) => s.id === song.id)
  const result = existing ? mergeSongs(existing, song) : song
  await saveSong(result)
  return result
}

/** Hands the file to the user: Android's share menu in the app, an ordinary download in a browser. */
export async function giveSong(song: Song): Promise<void> {
  const bytes = await packSong(song)
  const name = `${song.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'song'}.songbook.zip`
  if (isApp) return shareFile(name, bytes)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
