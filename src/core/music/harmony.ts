/**
 * Chords to go under a tune.
 *
 * The tune is cut into bars or half bars, and Viterbi picks a chord for each by how well it holds the notes sounding
 * there and how usual it is after the chord before. The odds of each change are written by hand from common practice,
 * not learned from anybody's data. They are opinions to start from, and the user has the last word.
 */

import { PPQ, type Chart, type Key, type Mode, type Quality, type Tune, type WrittenChord, type WrittenNote } from '../model'
import { sameChord, TONES, type Chord } from './chords'
import { pc } from './key'
import { tickAt, timeAt } from './rhythm'

export interface Suggestion {
  name: string
  about: string
  chords: WrittenChord[]
}

interface Option {
  /** Semitones above the tonic. */
  at: number
  quality: Quality
  /** The degree of the scale (0-6) whose habits it has. */
  like: number
  /** How out of the ordinary it is, as a cost. */
  odd?: number
  /** Where it wants to go next, in semitones above the tonic. It does little else. */
  goes?: number[]
}

/** How often each degree is followed by each other, roughly, out of ten. Staying put is dealt with separately. */
const CHANGES: Record<Mode, number[][]> = {
  //      I  ii iii IV  V  vi vii
  major: [
    [0, 3, 1.5, 8, 8, 5, 0.5],
    [2, 0, 1, 2, 9, 1.5, 1],
    [1, 2, 0, 5, 1, 7, 0.2],
    [8, 3, 1, 0, 8, 2, 0.5],
    [10, 1, 1, 3, 0, 5, 0.3],
    [2, 5, 2, 8, 5, 0, 0.3],
    [9, 0.2, 2, 0.3, 1, 2, 0],
  ],
  //      i  ii III iv  V  VI VII
  minor: [
    [0, 1, 3, 6, 7, 5, 7],
    [1, 0, 0.5, 1, 9, 0.5, 1],
    [3, 0.5, 0, 4, 1.5, 5, 6],
    [7, 1, 1.5, 0, 7, 1.5, 4],
    [10, 0.3, 1, 2, 0, 4, 1.5],
    [3, 1.5, 4, 3, 5, 0, 7],
    [8, 0.3, 6, 2, 1.5, 4, 0],
  ],
}

const THREE: Record<Mode, Option[]> = {
  major: [
    { at: 0, quality: 'major', like: 0 },
    { at: 5, quality: 'major', like: 3 },
    { at: 7, quality: 'major', like: 4 },
  ],
  minor: [
    { at: 0, quality: 'minor', like: 0 },
    { at: 5, quality: 'minor', like: 3 },
    { at: 7, quality: 'major', like: 4 },
    { at: 7, quality: 'minor', like: 4, odd: 0.3 },
    { at: 10, quality: 'major', like: 6 },
  ],
}
const WHOLE_KEY: Record<Mode, Option[]> = {
  major: [
    ...THREE.major,
    { at: 2, quality: 'minor', like: 1 },
    { at: 4, quality: 'minor', like: 2 },
    { at: 9, quality: 'minor', like: 5 },
    { at: 11, quality: 'dim', like: 6, odd: 0.8 },
  ],
  minor: [
    ...THREE.minor,
    { at: 3, quality: 'major', like: 2 },
    { at: 8, quality: 'major', like: 5 },
    { at: 2, quality: 'dim', like: 1, odd: 0.8 },
  ],
}
const SEVENTHS: Record<Mode, Option[]> = {
  major: [
    { at: 0, quality: 'maj7', like: 0 },
    { at: 2, quality: 'm7', like: 1 },
    { at: 4, quality: 'm7', like: 2 },
    { at: 5, quality: 'maj7', like: 3 },
    { at: 7, quality: '7', like: 4 },
    { at: 9, quality: 'm7', like: 5 },
    { at: 11, quality: 'm7b5', like: 6, odd: 0.5 },
  ],
  minor: [
    { at: 0, quality: 'm7', like: 0 },
    { at: 2, quality: 'm7b5', like: 1 },
    { at: 3, quality: 'maj7', like: 2 },
    { at: 5, quality: 'm7', like: 3 },
    { at: 7, quality: '7', like: 4 },
    { at: 7, quality: 'm7', like: 4, odd: 0.3 },
    { at: 8, quality: 'maj7', like: 5 },
    { at: 10, quality: '7', like: 6 },
  ],
}
/** Borrowed from the other mode, or leaning on a chord that is not home. */
const VISITORS: Record<Mode, Option[]> = {
  major: [
    { at: 2, quality: '7', like: 1, goes: [7] },
    { at: 4, quality: '7', like: 2, goes: [9, 5] },
    { at: 9, quality: '7', like: 5, goes: [2] },
    { at: 0, quality: '7', like: 0, goes: [5] },
    { at: 5, quality: 'minor', like: 3, goes: [0, 7] },
    { at: 10, quality: 'major', like: 4, goes: [5, 0] },
    { at: 8, quality: 'major', like: 5, goes: [10, 7] },
  ],
  minor: [
    { at: 5, quality: 'major', like: 3, goes: [0, 10] },
    { at: 1, quality: 'major', like: 1, goes: [7, 0] },
    { at: 2, quality: '7', like: 1, goes: [7] },
    { at: 0, quality: '7', like: 0, goes: [5] },
    { at: 10, quality: '7', like: 6, goes: [3] },
  ],
}

interface Style {
  name: string
  about: string
  palette: (mode: Mode) => Option[]
  /** Chords may change in the middle of a bar. */
  halves: boolean
  /** Added to the cost of every ordinary chord, so that the visitors get heard. */
  restless?: number
}

const STYLES: Style[] = [
  { name: 'Plain', about: 'Few chords, one to a bar', palette: (m) => THREE[m], halves: false },
  { name: 'Fuller', about: 'Every chord of the key, moving more', palette: (m) => WHOLE_KEY[m], halves: true },
  { name: 'Sevenths', about: 'The same family with a softer, jazzier edge', palette: (m) => SEVENTHS[m], halves: false },
  {
    name: 'Adventurous', about: 'Chords from outside the key', halves: true, restless: 0.5,
    palette: (m) => [...WHOLE_KEY[m], ...VISITORS[m]],
  },
]

/** How much the notes count against habit. */
const FIT = 5
/** Chance of keeping the same chord into the next bar, and through the middle of one. */
const STAY_BAR = 0.22
const STAY_HALF = 0.6
/** A little off a chord an earlier suggestion has already put in the same place: four of the same are no choice. */
const SEEN = 0.35

/** How a note sits over a chord, from 1 for part of it down to -1.2 for a semitone above one of its notes. */
function sits(pitch: number, chord: Chord): number {
  const above = pc(pitch - chord.root)
  const tones = TONES[chord.quality]
  const i = tones.indexOf(above)
  if (i >= 0) return i === 3 ? 0.6 : 1
  if (tones.includes(pc(above - 1))) return -1.2
  return above === 2 ? -0.3 : -0.6
}

/** How long each pitch class counts for between two places: a note that starts there, and on a beat, counts for more. */
function weigh(notes: WrittenNote[], from: number, to: number): { weight: number[]; heard: number } {
  const weight = new Array<number>(12).fill(0)
  let heard = 0
  for (const n of notes) {
    const length = Math.min(to, n.tick + n.length) - Math.max(from, n.tick)
    if (length <= 0) continue
    const stress = n.tick === from ? 1.5 : n.tick < from || n.tick % PPQ === 0 ? 1 : 0.6
    weight[pc(n.pitch)] += (stress * length) / PPQ
    heard += length
  }
  return { weight, heard }
}

/** From -1.2 to 1, and nearer nothing where the tune is mostly silent. */
function fit({ weight, heard }: ReturnType<typeof weigh>, room: number, chord: Chord): number {
  const total = weight.reduce((a, b) => a + b, 0)
  if (!total) return 0
  const score = weight.reduce((sum, w, p) => sum + (w ? w * sits(p, chord) : 0), 0) / total
  return score * Math.min(1, (2 * heard) / room)
}

const asChord = (o: Option, key: Key): Chord => ({ root: pc(key.tonic + o.at), quality: o.quality })

function changeCost(from: Option, to: Option, mode: Mode, stay: number): number {
  if (from === to) return -Math.log(stay)
  const row = CHANGES[mode][from.like]
  // The same root again with another quality, such as C to C7, has no entry of its own.
  let share = Math.max(row[to.like], 0.5) / row.reduce((a, b) => a + b, 0)
  if (from.goes) share = from.goes.includes(to.at) ? 0.6 : 0.02
  return -Math.log((1 - stay) * share) + (to.odd ?? 0)
}

/** Songs mostly start at home and nearly always end there. */
const startCost = (o: Option) => (o.goes ? 3 : [0, 2, 2.5, 1, 1.8, 1.2, 4][o.like])
const endCost = (o: Option) => (o.goes ? 5 : [0, 4, 4, 2.5, 2, 2.5, 5][o.like])

/** The stretches that each get a chord. Notes leading up to the first full bar are left bare, as players leave them. */
function stretches(notes: WrittenNote[], beatsPerBar: number, halves: boolean): number[] {
  const bar = beatsPerBar * PPQ
  const end = Math.ceil(Math.max(...notes.map((n) => n.tick + n.length)) / bar) * bar
  const firstBar = Math.floor(notes[0].tick / bar) * bar
  const pickup = notes[0].tick - firstBar >= bar / 2 && firstBar + bar < end
  const step = halves && beatsPerBar === 4 ? bar / 2 : bar
  const out: number[] = []
  for (let t = pickup ? firstBar + bar : firstBar; t <= end; t += step) out.push(t)
  return out
}

/** Several ways to harmonise a tune, plainest first. No two are the same. */
export function suggestChords(notes: WrittenNote[], key: Key, beatsPerBar: number): Suggestion[] {
  if (!notes.length) return []
  const out: Suggestion[] = []
  for (const style of STYLES) {
    const chords = harmonise(notes, key, beatsPerBar, style, out)
    const same = (s: Suggestion) => s.chords.length === chords.length && s.chords.every((c, i) => c.tick === chords[i].tick && sameChord(c, chords[i]))
    if (!out.some(same)) out.push({ name: style.name, about: style.about, chords })
  }
  return out
}

function harmonise(notes: WrittenNote[], key: Key, beatsPerBar: number, style: Style, earlier: Suggestion[]): WrittenChord[] {
  const bar = beatsPerBar * PPQ
  const edges = stretches(notes, beatsPerBar, style.halves)
  const options = style.palette(key.mode)
  const chords = options.map((o) => asChord(o, key))

  let cost: number[] = []
  const back: number[][] = []
  for (let s = 0; s + 1 < edges.length; s++) {
    const [from, to] = [edges[s], edges[s + 1]]
    const heard = weigh(notes, from, to)
    const seen = earlier.map((e) => chordAt(e.chords, from))
    const stay = from % bar ? STAY_HALF : STAY_BAR
    const came: number[] = []
    const next = options.map((o, j) => {
      let best = s ? Infinity : startCost(o)
      let prev = -1
      for (let i = 0; i < cost.length; i++) {
        const total = cost[i] + changeCost(options[i], o, key.mode, stay)
        if (total < best) [best, prev] = [total, i]
      }
      came.push(prev)
      const again = seen.some((c) => c && sameChord(c, chords[j])) ? SEEN : 0
      return best - FIT * fit(heard, to - from, chords[j]) * Math.sqrt((to - from) / bar) + again + (o.goes ? 0 : (style.restless ?? 0))
    })
    cost = next
    back.push(came)
  }

  const total = cost.map((c, j) => c + endCost(options[j]))
  let j = total.indexOf(Math.min(...total))
  const path: WrittenChord[] = []
  for (let s = back.length - 1; s >= 0; s--) {
    path.unshift({ tick: edges[s], ...chords[j] })
    j = back[s][j]
  }
  return path.filter((c, i) => !i || !sameChord(c, path[i - 1]))
}

/** The chord sounding at a place in the tune. */
export function chordAt(chords: WrittenChord[], tick: number): WrittenChord | null {
  return chords.findLast((c) => c.tick <= tick) ?? null
}

/** What else could go where chord `i` is, best first, judged only by the notes over it. */
export function alternatives(notes: WrittenNote[], chords: WrittenChord[], i: number, key: Key): Chord[] {
  const from = chords[i].tick
  const to = chords[i + 1]?.tick ?? Math.max(from + PPQ, ...notes.map((n) => n.tick + n.length))
  const heard = weigh(notes, from, to)
  const options = [...WHOLE_KEY[key.mode], ...SEVENTHS[key.mode], ...VISITORS[key.mode]]
  return options
    .filter((o, k) => options.findIndex((p) => p.at === o.at && p.quality === o.quality) === k)
    .map((o) => ({ chord: asChord(o, key), score: fit(heard, to - from, asChord(o, key)) - (o.goes ? 0.3 : 0) }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.chord)
}

/** Every chord there is, from the key's own note up. */
export const everyChord = (key: Key): Chord[] =>
  Array.from({ length: 12 }, (_, at) => (Object.keys(TONES) as Quality[]).map((quality) => ({ root: pc(key.tonic + at), quality }))).flat()

/**
 * Puts a chord where there is none: the one that fits best there and is neither the one before nor the one after. `options`
 * gives what could be chord `i` of a chart, best first.
 */
export function addChord(chords: WrittenChord[], tick: number, options: (chords: WrittenChord[], i: number) => Chord[]): WrittenChord[] {
  const i = chords.filter((c) => c.tick < tick).length
  const put = (chord: Chord) => chords.toSpliced(i, 0, { tick, root: chord.root, quality: chord.quality })
  const beside = [chords[i - 1], chords[i]].filter((c) => c)
  const choices = options(put({ root: 0, quality: 'major' }), i)
  return put(choices.find((c) => !beside.some((b) => sameChord(b, c)))!)
}

/** Moves where a chord starts. Null if it would reach one of its neighbours, or leave the page, which ends at `end`. */
export function moveChord(chords: WrittenChord[], i: number, by: number, end: number): WrittenChord[] | null {
  const tick = chords[i].tick + by
  if (tick <= (chords[i - 1]?.tick ?? -1) || tick >= (chords[i + 1]?.tick ?? end)) return null
  return chords.with(i, { ...chords[i], tick })
}

/**
 * Where the chords of a chart fall on a tune as it is written now. If the tune is still on the beat map the chart was
 * made for, that is where they were. If it has been read again, each goes to the beat where its moment in the recording
 * is now.
 */
export function placeChords(chart: Chart, tune: Pick<Tune, 'beats' | 'tempo'>): WrittenChord[] {
  const out: WrittenChord[] = []
  for (const c of chart.chords) {
    const moved = tickAt(tune.beats, tune.tempo, timeAt(chart.beats, chart.tempo, c.tick))
    const tick = Math.max(0, Math.round(moved / PPQ) * PPQ)
    // Read slower, two chords can land on one beat. The later one is what the rest of the beat belongs to.
    if (out.at(-1)?.tick === tick) out.pop()
    out.push({ ...c, tick })
  }
  return out
}

export const transposeChords = (chords: WrittenChord[], semitones: number): WrittenChord[] =>
  chords.map((c) => ({ ...c, root: pc(c.root + semitones) }))
