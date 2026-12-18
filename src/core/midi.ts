/**
 * Standard MIDI files, written. Format 1: the first track has the tempo, metre and key, and each of the others one line of
 * music. Times are in ticks, at this app's own `PPQ`.
 */

import { PPQ } from './model'

export interface MidiNote {
  tick: number
  /** In ticks, at least one. */
  length: number
  /** 0 to 127. */
  pitch: number
  /** 1 to 127. */
  velocity: number
}

export interface MidiTrack {
  name: string
  /** 0 to 15. Drums are on 9, as General MIDI has them. */
  channel: number
  /** General MIDI instrument, 0 to 127. Left out for drums. */
  program?: number
  /** From −1 for the left to 1 for the right. Left out for the middle, and for drums, which share a channel. */
  pan?: number
  notes: MidiNote[]
}

export interface MidiSong {
  name: string
  /** In order, the first at tick 0. */
  tempos: { tick: number; bpm: number }[]
  /** In order, the first at tick 0. `beats` of `unit`, as in 3/4 or 7/16. */
  metres: { tick: number; beats: number; unit: number }[]
  /** Sharps above zero, flats below. Left out when nothing has a key. */
  key?: { sharps: number; minor: boolean }
  tracks: MidiTrack[]
}

export const DRUM_CHANNEL = 9

/** A track's events, before their times are turned into gaps. Ties at one tick are in the order given. */
type Event = { tick: number; order: number; bytes: number[] }

const text = (s: string) => [...new TextEncoder().encode(s)]

function varLength(n: number): number[] {
  const out = [n & 0x7f]
  for (n >>>= 7; n; n >>>= 7) out.unshift((n & 0x7f) | 0x80)
  return out
}

const meta = (type: number, data: number[]) => [0xff, type, ...varLength(data.length), ...data]

function chunk(type: string, data: number[]): number[] {
  const n = data.length
  return [...text(type), (n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff, ...data]
}

function trackBytes(events: Event[]): number[] {
  const sorted = events.map((e, i) => ({ ...e, i })).sort((a, b) => a.tick - b.tick || a.order - b.order || a.i - b.i)
  const out: number[] = []
  let now = 0
  for (const { tick, bytes } of sorted) {
    out.push(...varLength(tick - now), ...bytes)
    now = tick
  }
  const end = Math.max(now, ...sorted.map((e) => e.tick))
  out.push(...varLength(end - now), ...meta(0x2f, []))
  return chunk('MTrk', out)
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)))

export function encodeMidi(song: MidiSong): Uint8Array<ArrayBuffer> {
  const first: Event[] = [{ tick: 0, order: 0, bytes: meta(0x03, text(song.name)) }]
  for (const { tick, bpm } of song.tempos) {
    const micro = clamp(60e6 / bpm, 1, 0xffffff)
    first.push({ tick, order: 1, bytes: meta(0x51, [(micro >> 16) & 0xff, (micro >> 8) & 0xff, micro & 0xff]) })
  }
  for (const { tick, beats, unit } of song.metres) {
    first.push({ tick, order: 1, bytes: meta(0x58, [beats, Math.round(Math.log2(unit)), 24, 8]) })
  }
  if (song.key) first.push({ tick: 0, order: 1, bytes: meta(0x59, [song.key.sharps & 0xff, song.key.minor ? 1 : 0]) })

  const tracks = song.tracks.map(({ name, channel, program, pan, notes }) => {
    const events: Event[] = [{ tick: 0, order: 0, bytes: meta(0x03, text(name)) }]
    if (program !== undefined) events.push({ tick: 0, order: 1, bytes: [0xc0 | channel, clamp(program, 0, 127)] })
    if (pan) events.push({ tick: 0, order: 1, bytes: [0xb0 | channel, 10, clamp(64 + 64 * pan, 0, 127)] })
    for (const n of notes) {
      const tick = Math.max(0, Math.round(n.tick))
      const pitch = clamp(n.pitch, 0, 127)
      // A note that ends where another of the same pitch starts is let go first, or the second would be cut off.
      events.push({ tick, order: 3, bytes: [0x90 | channel, pitch, clamp(n.velocity, 1, 127)] })
      events.push({ tick: tick + Math.max(1, Math.round(n.length)), order: 2, bytes: [0x80 | channel, pitch, 0] })
    }
    return trackBytes(events)
  })

  const header = chunk('MThd', [0, 1, 0, tracks.length + 1, (PPQ >> 8) & 0xff, PPQ & 0xff])
  return new Uint8Array([...header, ...trackBytes(first), ...tracks.flat()])
}
