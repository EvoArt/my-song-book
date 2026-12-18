/**
 * A take drawn out: how loud it is from moment to moment, and where its beats, bar lines, chords and drums fall, so that the
 * user can see what the ear says is off. Everything is at moments of the recording, as recorded, whatever its speed or warp.
 */

import { PPQ, type BeatMark } from './model'
import { tickAt, timeAt } from './music/rhythm'

/** One peak for each this many seconds. */
export const PEAK_HOP = 0.01
/** The loudest sample in each `PEAK_HOP`, 0..1. */
export function peaksOf(pcm: Int16Array | Float32Array, sampleRate: number): Float32Array {
  const hop = Math.max(1, Math.round(PEAK_HOP * sampleRate))
  const out = new Float32Array(Math.ceil(pcm.length / hop))
  const scale = pcm instanceof Int16Array ? 1 / 32768 : 1
  for (let i = 0; i < out.length; i++) {
    let most = 0
    for (let j = i * hop, end = Math.min(pcm.length, j + hop); j < end; j++) {
      const v = pcm[j] < 0 ? -pcm[j] : pcm[j]
      if (v > most) most = v
    }
    out[i] = most * scale
  }
  return out
}

/**
 * How tall to draw each of `columns` from `from` to `to` seconds, 0..1: the loudest peak in it against the loudest of the whole take,
 * so that a quiet take is drawn as tall as a loud one. Not in dB, which would draw a ringing strum as flat as a held note.
 */
export function columnsOf(peaks: Float32Array, from: number, to: number, columns: number): Float32Array {
  const out = new Float32Array(Math.max(0, columns))
  let top = 0
  for (const p of peaks) if (p > top) top = p
  if (!top || to <= from) return out
  const per = (to - from) / columns / PEAK_HOP
  for (let c = 0; c < out.length; c++) {
    const a = Math.max(0, Math.floor(from / PEAK_HOP + c * per))
    const b = Math.min(peaks.length, Math.max(a + 1, Math.floor(from / PEAK_HOP + (c + 1) * per)))
    let most = 0
    for (let i = a; i < b; i++) if (peaks[i] > most) most = peaks[i]
    out[c] = most / top
  }
  return out
}

export interface BeatLine {
  /** Seconds into the recording. */
  at: number
  /** On the first beat of a bar: which, counting from 1 as the page does. */
  bar: number | null
}

/** Every beat between two moments, on a beat map. */
export function beatLines(beats: BeatMark[], tempo: number, beatsPerBar: number, from: number, to: number): BeatLine[] {
  if (!beats.length || !(tempo > 0)) return []
  const first = Math.ceil(tickAt(beats, tempo, from) / PPQ - 1e-6)
  const last = Math.floor(tickAt(beats, tempo, to) / PPQ + 1e-6)
  const out: BeatLine[] = []
  for (let n = first; n <= last && out.length < 10000; n++) {
    const bar = n % beatsPerBar === 0 && n >= 0 ? n / beatsPerBar + 1 : null
    out.push({ at: timeAt(beats, tempo, n * PPQ), bar })
  }
  return out
}

/** Which beat of the bar the beat nearest a moment is, from 0 for the one. */
export function placeAt({ beats, tempo }: { beats: BeatMark[]; tempo: number }, beatsPerBar: number, moment: number): number {
  const n = Math.round(tickAt(beats, tempo, moment) / PPQ)
  return ((n % beatsPerBar) + beatsPerBar) % beatsPerBar
}

/**
 * Of several ways of reading a take, the first that puts the one on the beat nearest a moment. Each reader puts the bar line in
 * its own way, so they are tried rather than worked out.
 */
export function oneAt<T>(ways: T[], read: (way: T) => { beats: BeatMark[]; tempo: number } | null, beatsPerBar: number, moment: number): T | undefined {
  return ways.find((way) => {
    const timing = read(way)
    return !!timing?.beats.length && placeAt(timing, beatsPerBar, moment) === 0
  })
}
