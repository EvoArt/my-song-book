/**
 * Trying scraps together: one after another, or on top of each other.
 *
 * Scraps do not have to agree, so a trial plays them as they are unless the user asks for a fit. A fit moves key, speed
 * and start, each of which can be switched off or nudged for every piece. None of it is written into a scrap.
 */

import { PPQ, shiftOf, type BeatMark, type Edits, type HeardNote, type Id, type Key, type ScrapKind, type Shift } from './model'
import { pc, rankChroma, transposeKey } from './music/key'
import { findRhythm, tickAt, timeAt } from './music/rhythm'
import { write, type Listening } from './transcribe'

/** Which parts of a fit are on. */
export interface Fit {
  key: boolean
  speed: boolean
  start: boolean
}

/** A scrap in a trial. The same scrap may be in it more than once. */
export interface Piece {
  id: Id
  scrapId: Id
  /** Plays on top of the one before, rather than after it. */
  over: boolean
  fit: Fit
  /** Nudges by hand, on top of the fit and of the scrap's own settings. */
  semitones: number
  speed: number
  /** Later by this many beats, and this many seconds. */
  beats: number
  seconds: number
  /** 0 is silent, 1 is as loud as the rest. */
  volume: number
}

export interface Trial {
  pieces: Piece[]
  /** The piece the others are fitted to. Null means the first. */
  leadId: Id | null
}

export const newPiece = (id: Id, scrapId: Id, fitted = false): Piece => ({
  id, scrapId, over: false, fit: { key: fitted, speed: fitted, start: fitted }, semitones: 0, speed: 1, beats: 0, seconds: 0, volume: 1,
})

/** What a fit needs to know of a scrap, as it plays with its own settings. Guesses, apart from what the user has set. */
export interface Traits {
  /** Seconds into the recording, at its own speed, where the sound starts and stops. */
  from: number
  to: number
  /** Where the music is over. A last strum rings on for longer. */
  done: number
  /** After its own transposing. Null when it has no pitch, or none could be told. */
  key: Key | null
  /** Cents from A = 440. */
  tuning: number
  /** Beats per minute in the recording, before its own speed. Null when there is no beat to speak of. */
  tempo: number | null
  beats: BeatMark[]
  beatsPerBar: number
  own: Shift
}

export function traitsOf(kind: ScrapKind, edits: Edits, { heard, tuning, rough }: Listening): Traits {
  const beatsPerBar = edits.beatsPerBar ?? 4
  const own = shiftOf(edits)
  const written = kind === 'tune' && heard.length ? write({ heard, tuning, rough }, edits) : null
  if (written?.notes.length) {
    return {
      from: heard[0].start, to: Math.max(heard[heard.length - 1].end, rough.to), done: heard[heard.length - 1].end,
      key: transposeKey(edits.key ?? written.keys[0].key, own.semitones), tuning,
      tempo: heard.length > 1 ? written.tempo : null, beats: written.beats, beatsPerBar, own,
    }
  }
  const { from, to, attacks, chroma } = rough
  const pitched = kind !== 'beat' && chroma.some((v) => v > 0)
  const rhythm = attacks.length > 2 ? strumRhythm(attacks, to, edits) : null
  return {
    from, to,
    // A last strum lasts half a beat at least. If it is on the one, the bar it starts is part of the scrap.
    done: rhythm ? Math.min(to, attacks[attacks.length - 1] + 30 / rhythm.tempo) : to,
    key: pitched ? transposeKey(edits.key ?? rankChroma(chroma)[0].key, own.semitones) : null,
    tuning: rough.tuning, tempo: rhythm?.tempo ?? null, beats: rhythm?.beats ?? [], beatsPerBar, own,
  }
}

/** The beat of a strum, found as a tune's is, from when it is struck. */
function strumRhythm(attacks: number[], to: number, { beatsPerBar = 4, tempo, barShift = 0 }: Edits) {
  const heard: HeardNote[] = attacks.map((start, i) => ({ start, end: attacks[i + 1] ?? to, pitch: 0, cents: 0, level: 1 }))
  const rhythm = findRhythm(heard, { beatsPerBar, tempo })
  // Strums leave out beats that tunes do not, which makes the bar line a poor guess. People start strumming on the one.
  const first = rhythm.beats[0].tick - barShift * PPQ
  return { ...rhythm, beats: rhythm.beats.map((b) => ({ ...b, tick: b.tick - first })) }
}

/** A piece with everything decided. Times are in seconds of the trial. */
export interface Placed {
  piece: Piece
  /** Where its sound begins and ends. */
  start: number
  end: number
  /** Where the start of its recording falls, which may be before the trial begins. */
  zero: number
  /** How its recording is to be played: its own settings, the fit and the nudges together. */
  shift: Shift
  /** What it sounds like then. */
  key: Key | null
  tempo: number | null
}

const SLOWEST = 0.4
const FASTEST = 2.5
/** Between pieces that are not lined up, so that they do not run into each other. */
const BREATH = 0.25
/** For nudging by beats when nothing has a beat. */
const PLAIN_BEAT = 0.5

/** Pieces whose scrap has no traits, because its recording is not here, are left out. */
export function layOut(trial: Trial, traits: ReadonlyMap<Id, Traits>): Placed[] {
  const pieces = trial.pieces.filter((p) => traits.has(p.scrapId))
  if (!pieces.length) return []
  const of = (p: Piece) => traits.get(p.scrapId)!
  const lead = pieces.find((p) => p.id === trial.leadId) ?? pieces[0]
  const leader = settle(lead, of(lead), null)

  const out: Placed[] = []
  /** Those playing on top of each other now, and when the ones before them were over. */
  let stack: Placed[] = []
  let over = 0
  for (const piece of pieces) {
    const t = of(piece)
    const s = piece === lead ? leader : settle(piece, t, leader)
    const follows = !piece.over || !stack.length
    const before = stack
    if (follows) {
      over = Math.max(0, ...stack.map((p) => p.zero + of(p.piece).done / p.shift.rate))
      stack = []
    }
    // What it lines up with: the first of the stack it joins or comes after that has a beat.
    const grid = before.find((p) => p.tempo !== null)
    const beat = 60 / (grid?.tempo ?? s.tempo ?? 60 / PLAIN_BEAT)
    const head = t.from / s.shift.rate
    const aligned = piece.fit.start && grid && s.tempo !== null ? onTheBar(grid, of(grid.piece), s, t, follows ? { after: over - beat / 2 } : { near: before[0].start }) : null
    const plain = follows ? over + (before.length ? BREATH : 0) - head : before[0].start - head
    const zero = (aligned ?? plain) + piece.beats * beat + piece.seconds
    const placed = { piece, ...s, zero, start: zero + head, end: zero + t.to / s.shift.rate }
    stack.push(placed)
    out.push(placed)
  }
  const first = Math.min(...out.map((p) => p.start))
  return out.map((p) => ({ ...p, zero: p.zero - first, start: p.start - first, end: p.end - first }))
}

type Settled = Pick<Placed, 'shift' | 'key' | 'tempo'> & { tuning: number }

/** Key and speed. `lead` is null for the piece the others follow. */
function settle(piece: Piece, t: Traits, lead: Settled | null): Settled {
  let semitones = 0
  let retune = 0
  if (lead?.key && t.key && piece.fit.key) {
    semitones = nearestShift(t.key, lead.key)
    // Two people, or one on two days, are rarely in tune with each other.
    retune = (lead.tuning - t.tuning) / 100
    // Nobody hears a few cents, and a recording that is not shifted at all sounds better than one that is.
    if (Math.abs(retune) < 0.05) retune = 0
  }
  let rate = 1
  if (lead?.tempo && t.tempo && piece.fit.speed) rate = nearestSpeed(t.tempo * t.own.rate, lead.tempo)
  semitones += piece.semitones
  rate = Math.min(FASTEST, Math.max(SLOWEST, t.own.rate * rate * piece.speed))
  return {
    shift: { semitones: t.own.semitones + semitones + retune, rate },
    key: t.key && transposeKey(t.key, semitones),
    tempo: t.tempo && t.tempo * rate,
    tuning: t.tuning + retune * 100,
  }
}

/** The major key with the same notes, which for a minor one is its relative. */
const notesOf = ({ tonic, mode }: Key) => (mode === 'major' ? tonic : tonic + 3)

/**
 * The fewest semitones that give one key the notes of another. A minor key fits a major one when they share their notes,
 * so A minor over C major stays where it is. That also makes mistaking a key for its relative harmless.
 */
export const nearestShift = (from: Key, to: Key): number => pc(notesOf(to) - notesOf(from) + 6) - 6

/** How much faster to play so that the beats agree, counting at half or double speed if that is less of a change. */
export function nearestSpeed(from: number, to: number): number {
  const ratio = to / from
  return ratio * 2 ** -Math.round(Math.log2(ratio))
}

/**
 * Where a piece's recording starts if its bars are to fall on those of `grid`: the first bar line that lets its sound
 * begin no earlier than `after`, or the one that brings it closest to `near`.
 */
function onTheBar(grid: Placed, g: Traits, s: Settled, t: Traits, when: { after: number } | { near: number }): number {
  const bar = g.beatsPerBar * PPQ
  const line = (n: number) => grid.zero + timeAt(g.beats, g.tempo!, n * bar) / grid.shift.rate
  // Its own bar line, and how long after that it first sounds. It may come in before the bar or well into it.
  const own = timeAt(t.beats, t.tempo!, 0) / s.shift.rate
  const lag = t.from / s.shift.rate - own
  const want = 'after' in when ? when.after : when.near
  let n = Math.floor(tickAt(g.beats, g.tempo!, (want - lag - grid.zero) * grid.shift.rate) / bar) - 1
  if ('after' in when) while (line(n) + lag < want) n++
  else while (Math.abs(line(n + 1) + lag - want) < Math.abs(line(n) + lag - want)) n++
  return line(n) - own
}

export const lengthOf = (placed: Placed[]): number => Math.max(0, ...placed.map((p) => p.end))

/** The same moment of the music after a change, so that playing can go on from there. */
export function carryOn(before: Placed[], after: Placed[], at: number): number {
  for (const p of before) {
    if (at < p.start || at > p.end) continue
    const q = after.find((x) => x.piece.id === p.piece.id)
    if (q) return Math.max(0, q.zero + ((at - p.zero) * p.shift.rate) / q.shift.rate)
  }
  return Math.min(at, lengthOf(after))
}

const FADE = 0.02

/** The stretch of a recording that is worth playing, faded at the ends. A copy: the recording is not touched. */
export function trim(samples: Float32Array, sampleRate: number, from: number, to: number): { samples: Float32Array<ArrayBuffer>; from: number } {
  const a = Math.max(0, Math.round((from - 0.05) * sampleRate))
  const out = new Float32Array(samples.subarray(a, Math.min(samples.length, Math.round((to + 0.1) * sampleRate))))
  const fade = Math.min(out.length >> 1, Math.round(FADE * sampleRate))
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade
    out[out.length - 1 - i] *= i / fade
  }
  return { samples: out, from: a / sampleRate }
}

/** Adds parts together, and turns the whole down if it would be too loud. `at` is in seconds and may be before the start. */
export function mixDown(parts: { samples: Float32Array; at: number; gain: number }[], sampleRate: number): Float32Array<ArrayBuffer> {
  const starts = parts.map((p) => Math.round(p.at * sampleRate))
  const out = new Float32Array(Math.max(0, ...parts.map((p, i) => starts[i] + p.samples.length)))
  parts.forEach(({ samples, gain }, i) => {
    if (!gain) return
    for (let k = Math.max(0, -starts[i]); k < samples.length; k++) out[starts[i] + k] += gain * samples[k]
  })
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak
  return out
}
