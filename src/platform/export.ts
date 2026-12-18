/**
 * Saving a trial, or one scrap, as a sound file (WAV or MP3) and a MIDI file. A scrap by itself is saved as a trial of one piece, so that
 * both come out of the same arithmetic and its two files are in time with each other, as a trial's are. A scrap's page can
 * also be saved as a score, bar by bar as its card shows it.
 */

import { fileName, midiOf, writtenOf, type Written } from '../core/export'
import { encodeMidi } from '../core/midi'
import { musicXml, scoreOf } from '../core/musicxml'
import { interleave } from '../core/mixer'
import { toInt16, toPeak, encodeWav } from '../core/dsp/wav'
import type { Id, RecordingInfo, ScrapKind, Version } from '../core/model'
import { layOut, newPiece, type Placed } from '../core/trial'
import { listenTo } from './listener'
import { mixTrial, sourceOf, type Source } from './mix'
import type { Mp3Ask, Mp3Reply } from './mp3.worker'
import { giveFile } from './native'

/** A trial as it is to be saved. Everything but `placed` goes by piece. */
export interface Outgoing {
  name: string
  placed: Placed[]
  sources: ReadonlyMap<Id, Source>
  written: ReadonlyMap<Id, Written>
  /** What each piece is called in the MIDI file. */
  names: ReadonlyMap<Id, string>
  leadId: Id | null
  sampleRate: number
}

/**
 * The sound, as loud as it will go without clipping, at the sample rate of the first recording in it. In stereo if anything
 * in it is moved to one side or put in the room.
 */
export async function giveSound(out: Outgoing): Promise<void> {
  const mix = await mixTrial(out.placed, out.sources, out.sampleRate, false)
  if (!mix.left.length) throw new Error('There is nothing to hear in it.')
  const stereo = mix.left !== mix.right
  await giveFile(fileName(out.name, 'wav'), encodeWav(toInt16(toPeak(stereo ? interleave(mix) : mix.left)), out.sampleRate, stereo ? 2 : 1), 'audio/wav')
}

/**
 * The same sound as MP3, much smaller, for sending and listening to. It starts 1057 samples later than the WAV, as nothing in it
 * tells a player to leave them out, so the WAV is the one to line up with the MIDI file.
 */
export async function giveMp3(out: Outgoing): Promise<void> {
  const mix = await mixTrial(out.placed, out.sources, out.sampleRate, false)
  if (!mix.left.length) throw new Error('There is nothing to hear in it.')
  const sides = mix.left === mix.right ? [mix.left] : [mix.left, mix.right]
  const most = sides.reduce((m, side) => side.reduce((n, v) => Math.max(n, Math.abs(v)), m), 0)
  const loud = sides.map((side) => Float32Array.from(side, (v) => (most ? (v * 0.89) / most : 0)))
  await giveFile(fileName(out.name, 'mp3'), await encodeOff(loud, out.sampleRate), 'audio/mpeg')
}

/** Encodes in a worker of its own, which goes when it is done. */
function encodeOff(sides: Float32Array<ArrayBuffer>[], sampleRate: number): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./mp3.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Mp3Reply>) => {
      worker.terminate()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.bytes)
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message || 'The MP3 could not be made'))
    }
    worker.postMessage({ sides, sampleRate } satisfies Mp3Ask, sides.map((s) => s.buffer))
  })
}

/** The tunes, chords and drums, each piece where it is heard. */
export async function giveMidi(out: Outgoing): Promise<void> {
  const song = midiOf(out.name, out.placed, out.written, out.names, out.leadId)
  if (!song.tracks.length) throw new Error('Nothing in it is written out yet: no tune, chords or beat.')
  await giveFile(fileName(out.name, 'mid'), encodeMidi(song), 'audio/midi')
}

/** One take of a scrap, played by itself with every setting it has. */
export async function alone(name: string, kind: ScrapKind, version: Version, info: RecordingInfo): Promise<Outgoing> {
  const listening = await listenTo(version.recordingId)
  const piece = { ...newPiece(version.id, version.id), versionId: version.id }
  const source = sourceOf(kind, version.edits, listening, info)
  const written = writtenOf(kind, version.edits, listening)
  return {
    name, placed: layOut({ pieces: [piece], leadId: null }, new Map([[piece.id, source.traits]])), sources: new Map([[piece.id, source]]),
    written: new Map(written ? [[piece.id, written]] : []), names: new Map([[piece.id, name]]), leadId: piece.id, sampleRate: info.sampleRate,
  }
}

/** The page of one take, as its card shows it, for a score program. */
export async function giveScore(name: string, kind: ScrapKind, version: Version): Promise<void> {
  const score = scoreOf(name, kind, version.edits, await listenTo(version.recordingId))
  if (!score) throw new Error('Nothing is written out for it yet: no tune, chords or beat.')
  await giveFile(fileName(name, 'musicxml'), new TextEncoder().encode(musicXml(score)), 'application/vnd.recordare.musicxml+xml')
}
