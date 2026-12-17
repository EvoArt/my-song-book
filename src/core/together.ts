/**
 * The chords of scraps that play together: each as it sounds in a trial, and those of a strum written out under a tune.
 *
 * Nothing here needs the two to agree. A chord goes under the beat of the tune it was heard nearest to, whatever was done to
 * either of them to get it there, so what is written is what the trial sounds like.
 */

import type { BeatMark, Edits, Id, Key, ScrapKind, WrittenChord } from './model'
import { PPQ } from './model'
import { readStrum } from './music/chart'
import { chartLines, endOf, sameChord } from './music/chords'
import { heardAt, momentAt } from './music/grid'
import { placeChords, transposeChords } from './music/harmony'
import { pc } from './music/key'
import { tickAt, timeAt } from './music/rhythm'
import { write, type Listening } from './transcribe'
import type { Piece, Placed } from './trial'

/** A scrap on paper, before any shift: places in the recording are as recorded, and pitches as sung or played. */
export interface Paper {
  beats: BeatMark[]
  tempo: number
  beatsPerBar: number
  key: Key
  /** Cents from A = 440. */
  tuning: number
  /** Those the user chose, or for a strum without any, the ones that were heard. */
  chords: WrittenChord[]
  /** Where the music is over, whatever its chords do. */
  end: number
}

/** Null for a scrap that nothing is written out for. */
export function paperOf(kind: ScrapKind, edits: Edits, { heard, tuning, rough }: Omit<Listening, 'pitch'>): Paper | null {
  const { beatsPerBar = 4, chords } = edits
  if (kind === 'tune' && heard.length) {
    const { notes, beats, tempo, keys } = write({ heard, tuning }, edits)
    if (!notes.length) return null
    return { beats, tempo, beatsPerBar, key: edits.key ?? keys[0].key, tuning, chords: chords ? placeChords(chords, { beats, tempo }) : [], end: endOf(notes) }
  }
  const strum = kind === 'chords' ? readStrum(rough, edits) : null
  if (!strum) return null
  const { beats, tempo, end } = strum
  return { beats, tempo, beatsPerBar, key: edits.key ?? strum.keys[0].key, tuning: rough.tuning, chords: chords ? placeChords(chords, strum) : strum.chords, end }
}

/** When a moment of a piece's recording is heard in the trial, the nth time round, and back. */
const heardIn = (p: Placed, moment: number, pass: number) => p.passes[pass] + heardAt(p.warps[pass], moment) / p.shift.rate
const momentIn = (p: Placed, at: number, pass: number) => momentAt(p.warps[pass], (at - p.passes[pass]) * p.shift.rate)

/** The chords of a piece bar by bar, named as they sound in the trial. Empty when it has none. */
export function linesOf(placed: Placed, paper: Paper): string[] {
  const { chords, key, beatsPerBar, end } = paper
  if (!chords.length || !placed.key) return []
  return chartLines(transposeChords(chords, placed.key.tonic - key.tonic), placed.key, beatsPerBar, endOf([], chords) > end ? endOf([], chords) : end)
}

/** Which bar of a piece is sounding at a time of the trial, counted from 0. Null when it is not playing. */
export function barAt(placed: Placed, { beats, tempo, beatsPerBar }: Paper, at: number): number | null {
  if (at < placed.start || at > placed.end) return null
  const lead = placed.start - placed.passes[0]
  const pass = Math.max(0, placed.passes.findLastIndex((zero) => zero + lead <= at))
  const tick = tickAt(beats, tempo, momentIn(placed, at, pass))
  return tick < 0 ? null : Math.floor(tick / (beatsPerBar * PPQ))
}

/**
 * The chords of a strum as they are heard against a tune, written as the tune is: on its beats, and at the pitch it was sung.
 * When the strum goes round they do too. One that sounds already when the tune's first bar begins is written at its start.
 */
export function chordsUnder(tune: Placed, page: Paper, strum: Placed, chart: Paper): WrittenChord[] {
  if (strum.end <= tune.start || strum.start >= tune.end) return []
  const up = Math.round(strum.shift.semitones + chart.tuning / 100 - tune.shift.semitones - page.tuning / 100)
  const heard: { at: number; chord: WrittenChord }[] = []
  strum.passes.forEach((_, pass) => {
    const round = chart.chords.map((chord) => ({ at: heardIn(strum, timeAt(chart.beats, chart.tempo, chord.tick), pass), chord }))
    // The last bars of one time round may lie under the next, which has the last word.
    while (round.length && heard.length && heard[heard.length - 1].at >= round[0].at - 1e-6) heard.pop()
    heard.push(...round)
  })
  const bar = page.beatsPerBar * PPQ
  const last = Math.ceil(page.end / bar) * bar
  const out: WrittenChord[] = []
  for (const { at, chord } of heard) {
    const tick = Math.max(0, Math.round(tickAt(page.beats, page.tempo, momentIn(tune, at, 0)) / PPQ) * PPQ)
    if (tick >= last) break
    // Two on one beat: the later is what the rest of the beat belongs to.
    if (out.at(-1)?.tick === tick) out.pop()
    out.push({ ...chord, tick, root: pc(chord.root + up) })
  }
  return out.filter((c, i) => !i || !sameChord(c, out[i - 1]))
}

/** Those that play on top of each other with this one, itself left out. */
export function besides(pieces: Piece[], id: Id): Piece[] {
  const at = pieces.findIndex((p) => p.id === id)
  if (at < 0) return []
  let from = at
  while (from > 0 && pieces[from].over) from--
  let to = at + 1
  while (pieces[to]?.over) to++
  return pieces.slice(from, to).filter((p) => p.id !== id)
}
