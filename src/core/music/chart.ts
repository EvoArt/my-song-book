/**
 * The chords of a strum, written out from how it sounded.
 *
 * Its beat comes from when it was struck. Then Viterbi picks a chord for each beat by how well it accounts for what rings
 * there, and for the lowest note, and by how readily players change on that beat. That is done once for every key, as a key
 * says which chords to expect, and the key under which it all makes the most sense is the guess.
 */

import { CHROMA_HOP, type Ringing, type Rough } from '../dsp/strum'
import { PPQ, type BeatMark, type Edits, type HeardNote, type Key, type Quality, type WrittenChord } from '../model'
import { sameChord, TONES, type Chord } from './chords'
import { pc, rankChroma } from './key'
import { findRhythm, rhythmOptions, tickAt, timeAt } from './rhythm'

/** A strum on the page, as it was played, before any transposing. */
export interface StrumReading {
  beats: BeatMark[]
  tempo: number
  /** Best first. */
  keys: { key: Key; score: number }[]
  /** What was heard. The user's own chart, if there is one, is in `edits.chords`. */
  chords: WrittenChord[]
  /** Where the music is over: a whole number of beats. */
  end: number
}

/** Fewer than this many strokes have no beat to speak of. */
const FEWEST = 3

/** The beat of a strum, found as a tune's is, from when it is struck. Null when there is none. */
export function strumRhythm({ attacks, to }: Pick<Rough, 'attacks' | 'to'>, edits: Edits): { beats: BeatMark[]; tempo: number } | null {
  if (attacks.length < FEWEST) return null
  const heard: HeardNote[] = attacks.map((start, i) => ({ start, end: attacks[i + 1] ?? to, pitch: 0, cents: 0, level: 1 }))
  const options = rhythmOptions(edits)
  if (options.pulse) return findRhythm(heard, options)
  const { beatsPerBar, barShift = 0 } = options
  const rhythm = findRhythm(heard, { ...options, barShift: 0 })
  // Strums leave out beats that tunes do not, which makes the bar line a poor guess. People start strumming on the one.
  const first = rhythm.beats[0].tick - (((barShift % beatsPerBar) + beatsPerBar) % beatsPerBar) * PPQ
  return { tempo: rhythm.tempo, beats: rhythm.beats.map((b) => ({ ...b, tick: b.tick - first })) }
}

/** The chords there are to choose from. A half-diminished one is too like a minor one to be told from it by ear. */
const HEARABLE: Quality[] = ['major', 'minor', '7', 'm7', 'maj7', 'dim']
const ALL: Chord[] = HEARABLE.flatMap((quality) => Array.from({ length: 12 }, (_, root) => ({ root, quality })))

/**
 * Opinions, checked against one real guitar and a lot of synthetic strums by `npm run measure:strum`. Any of them can be half
 * as much again, or half, without making much difference.
 */
/** How much the lowest note counts against everything that rings. */
const BASS = 0.3
/** A seventh holds every note of the plain chord, and so must earn its place. */
const SEVENTH = 0.05
/** One of these is in every seventh chord, and hardly anybody strums it by itself. */
const DIM = 0.15
/** What it costs to change on the one, on the three, and on any other beat. */
const CHANGE = [0.3, 0.4, 0.7]
/** For each beat, for a chord from outside the key: one that songs borrow, and any other. */
const BORROWED = 0.08
const FOREIGN = 0.16
/** How much the pitch classes of the whole take count towards the key, against the chords. */
const COLOUR = 0.25

/** Chords of each key, as semitones above the tonic and whether the third is minor. Those after the bar are borrowed. */
const HOME: Record<Key['mode'], { own: string[]; borrowed: string[] }> = {
  major: { own: ['0', '2m', '4m', '5', '7', '9m'], borrowed: ['2', '4', '5m', '9', '10', '8', '11d'] },
  minor: { own: ['0m', '3', '5m', '7', '7m', '8', '10'], borrowed: ['0', '5', '1', '2d', '2'] },
}
const third = (q: Quality) => (q === 'minor' || q === 'm7' ? 'm' : q === 'dim' || q === 'm7b5' ? 'd' : '')

function strange(chord: Chord, key: Key): number {
  const name = `${pc(chord.root - key.tonic)}${third(chord.quality)}`
  const { own, borrowed } = HOME[key.mode]
  return own.includes(name) ? 0 : borrowed.includes(name) ? BORROWED : FOREIGN
}

/** What rings between two moments, leaving out what still has the chord before in it. */
function between({ from, chroma, bass }: Ringing, start: number, end: number): { chroma: number[]; bass: number[] } {
  const frames = chroma.length / 12
  const frame = (t: number) => (t - from) / CHROMA_HOP
  let a = Math.ceil(frame(start + 0.12))
  let b = Math.floor(frame(end - 0.05))
  if (b < a) a = b = Math.round(frame((start + end) / 2 + 0.05))
  const sum = (x: Float32Array) => {
    const out = new Array<number>(12).fill(0)
    for (let f = Math.max(0, a); f <= Math.min(frames - 1, b); f++) for (let i = 0; i < 12; i++) out[i] += x[12 * f + i]
    return out
  }
  return { chroma: sum(chroma), bass: sum(bass) }
}

/** How well a chord accounts for what rings, about 0 to 1, and a little more when the lowest note is its root. */
function accounts({ chroma, bass }: { chroma: number[]; bass: number[] }, { root, quality }: Chord): number {
  const tones = TONES[quality].map((t) => pc(root + t))
  const size = Math.hypot(...chroma)
  const low = bass.reduce((x, y) => x + y, 0)
  if (!size) return 0
  const held = tones.reduce((sum, t) => sum + chroma[t], 0) / (size * Math.sqrt(tones.length))
  const under = low ? (bass[root] + 0.3 * bass[tones[2]]) / low : 0
  return held + BASS * under - (quality === 'dim' ? DIM : tones.length > 3 ? SEVENTH : 0)
}

const placeInBar = (beat: number, beatsPerBar: number) => {
  const at = beat % beatsPerBar
  return at === 0 ? 0 : beatsPerBar === 4 && at === 2 ? 1 : 2
}

/** The chord for each beat, and how good that is for each beat on average. */
function follow(fits: number[][], odd: number[], place: (beat: number) => number): { path: number[]; score: number } {
  let acc = fits[0].map((f, c) => f - odd[c])
  const back: number[][] = []
  for (let b = 1; b < fits.length; b++) {
    const best = acc.indexOf(Math.max(...acc))
    const change = acc[best] - CHANGE[place(b)]
    back.push(acc.map((a, c) => (a >= change ? c : best)))
    acc = acc.map((a, c) => Math.max(a, change) + fits[b][c] - odd[c])
  }
  let at = acc.indexOf(Math.max(...acc))
  const score = acc[at] / fits.length
  const path = [at]
  for (let b = back.length - 1; b >= 0; b--) path.unshift((at = back[b][at]))
  return { path, score }
}

export function readStrum(rough: Rough, edits: Edits = {}): StrumReading | null {
  const rhythm = strumRhythm(rough, edits)
  if (!rhythm) return null
  const { beats, tempo } = rhythm
  const { beatsPerBar = 4 } = edits
  const { ringing, attacks, to, chroma } = rough
  const colour = rankChroma(chroma)
  const first = Math.floor(beats[0].tick / PPQ)
  // A last strum lasts half a beat at least, and rings on for longer than it counts.
  const done = Math.min(to, attacks[attacks.length - 1] + 30 / tempo)
  const end = Math.max(first + 1, Math.ceil(tickAt(beats, tempo, done) / PPQ - 0.1))
  if (!chroma.some((v) => v > 0)) return { beats, tempo, keys: colour, chords: [], end: end * PPQ }

  const time = (beat: number) => timeAt(beats, tempo, beat * PPQ)
  const fits = Array.from({ length: end - first }, (_, i) => {
    const heard = between(ringing, time(first + i), time(first + i + 1))
    return ALL.map((c) => accounts(heard, c))
  })
  const readings = colour.map(({ key, score }) => {
    const { path, score: sense } = follow(fits, ALL.map((c) => strange(c, key)), (i) => placeInBar(first + i, beatsPerBar))
    return { key, path, score: sense + COLOUR * score }
  }).sort((a, b) => b.score - a.score)

  // The user may know better what key it is in.
  const { key } = edits
  const { path } = (key && readings.find((r) => r.key.tonic === key.tonic && r.key.mode === key.mode)) || readings[0]
  const chords = path.map((c, i) => ({ tick: (first + i) * PPQ, ...ALL[c] })).filter((c, i, all) => !i || !sameChord(c, all[i - 1]))
  return { beats, tempo, keys: readings.map(({ key, score }) => ({ key, score })), chords, end: end * PPQ }
}

/** What else could be chord `i` of a strum, best first, judged only by what rings while it lasts. */
export function likely(rough: Rough, { beats, tempo, end }: Pick<StrumReading, 'beats' | 'tempo' | 'end'>, chords: WrittenChord[], i: number, key: Key): Chord[] {
  const { tick } = chords[i]
  const until = chords[i + 1]?.tick ?? Math.max(tick + PPQ, end)
  const heard = between(rough.ringing, timeAt(beats, tempo, tick), timeAt(beats, tempo, until))
  return ALL.map((chord) => ({ chord, score: accounts(heard, chord) - strange(chord, key) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.chord)
}
