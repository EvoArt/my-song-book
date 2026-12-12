/**
 * Corrections to a written tune.
 *
 * Every function returns a new tune and leaves the old one alone, because versions and the undo list share them.
 * One that cannot be done returns null, which is how the buttons know to be disabled.
 *
 * `beats` ties the recording to the page, so a note that is written somewhere else takes its mark with it: it was
 * still sung when it was sung. Pitches are as sung, before any transposing.
 */

import { PPQ, SIXTEENTH, type BeatMark, type Tune, type WrittenNote } from '../model'

const LOWEST_PITCH = 24
const HIGHEST_PITCH = 100

const endOf = (n: WrittenNote) => n.tick + n.length

function withNotes(tune: Tune, at: number, remove: number, ...put: WrittenNote[]): Tune {
  return { ...tune, notes: tune.notes.toSpliced(at, remove, ...put) }
}

export function movePitch(tune: Tune, i: number, semitones: number): Tune | null {
  const n = tune.notes[i]
  const pitch = n.pitch + semitones
  return pitch < LOWEST_PITCH || pitch > HIGHEST_PITCH ? null : withNotes(tune, i, 1, { ...n, pitch })
}

/** Leaves a rest where the note was. To give its time to a neighbour, join them instead. */
export function removeNote(tune: Tune, i: number): Tune {
  return withNotes(tune, i, 1)
}

/** One note twice: "da da" that was heard as "daa". */
export function splitNote(tune: Tune, i: number): Tune | null {
  const n = tune.notes[i]
  if (n.length < 2 * SIXTEENTH) return null
  const first = Math.ceil(n.length / SIXTEENTH / 2) * SIXTEENTH
  return withNotes(tune, i, 1, { ...n, length: first }, { ...n, tick: n.tick + first, length: n.length - first })
}

/** Makes this note and the next into one. The longer keeps its pitch: the short one is usually a slip. */
export function joinNext(tune: Tune, i: number): Tune | null {
  const [a, b] = [tune.notes[i], tune.notes[i + 1]]
  if (!b) return null
  return withNotes(tune, i, 2, { tick: a.tick, length: endOf(b) - a.tick, pitch: b.length > a.length ? b.pitch : a.pitch })
}

/** Puts a note in the rest after this one, or on the end of the tune. */
export function addAfter(tune: Tune, i: number): Tune | null {
  const n = tune.notes[i]
  const room = (tune.notes[i + 1]?.tick ?? Infinity) - endOf(n)
  return room <= 0 ? null : withNotes(tune, i + 1, 0, { tick: endOf(n), length: Math.min(room, PPQ), pitch: n.pitch })
}

export function setLength(tune: Tune, i: number, by: number): Tune | null {
  const n = tune.notes[i]
  const length = n.length + by
  const next = tune.notes[i + 1]
  return length < SIXTEENTH || (next && n.tick + length > next.tick) ? null : withNotes(tune, i, 1, { ...n, length })
}

/** Moves where a note starts. It still ends in the same place, and a note that ran up to it still does. */
export function moveStart(tune: Tune, i: number, by: number): Tune | null {
  const n = tune.notes[i]
  const prev = tune.notes[i - 1]
  const tick = n.tick + by
  if (n.length - by < SIXTEENTH || tick < (prev ? prev.tick + SIXTEENTH : 0)) return null
  const moved = withNotes(tune, i, 1, { ...n, tick, length: n.length - by })
  return { ...fitBefore(moved, i, n.tick), beats: moveMarks(tune.beats, n.tick, n.tick, by) }
}

/** Moves this note and everything after it, for when one misjudged gap has pushed the rest off the beat. */
export function moveRest(tune: Tune, i: number, by: number): Tune | null {
  const from = tune.notes[i].tick
  const prev = tune.notes[i - 1]
  if (from + by < (prev ? prev.tick + SIXTEENTH : 0)) return null
  const notes = tune.notes.map((n, k) => (k < i ? n : { ...n, tick: n.tick + by }))
  return { ...fitBefore({ ...tune, notes }, i, from), beats: moveMarks(tune.beats, from, Infinity, by) }
}

/** After note `i` has moved from `was`: the one before follows if they touched, and is never overlapped. */
function fitBefore(tune: Tune, i: number, was: number): Tune {
  const prev = tune.notes[i - 1]
  const { tick } = tune.notes[i]
  if (!prev || (endOf(prev) !== was && endOf(prev) <= tick)) return tune
  return withNotes(tune, i - 1, 1, { ...prev, length: tick - prev.tick })
}

/** Moves the marks written between `from` and `to`, dropping others that would now be out of order. */
function moveMarks(beats: BeatMark[], from: number, to: number, by: number): BeatMark[] {
  const moving = beats.filter((b) => b.tick >= from && b.tick <= to)
  const moved = moving.map((b) => ({ ...b, tick: b.tick + by }))
  if (!moved.length) return beats
  const before = beats.filter((b) => b.tick < from && b.tick < moved[0].tick)
  const after = beats.filter((b) => b.tick > to && b.tick > moved[moved.length - 1].tick)
  return [...before, ...moved, ...after]
}

/** Writes everything twice as long or half as long. Null if that would need notes shorter than a sixteenth. */
export function scaleTempo(tune: Tune, by: 2 | 0.5): Tune | null {
  const onGrid = (n: WrittenNote) => (n.tick * by) % SIXTEENTH === 0 && (n.length * by) % SIXTEENTH === 0
  if (!tune.notes.every(onGrid)) return null
  return {
    notes: tune.notes.map((n) => ({ ...n, tick: n.tick * by, length: n.length * by })),
    beats: tune.beats.map((b) => ({ ...b, tick: b.tick * by })),
    tempo: tune.tempo * by,
  }
}

/** Moves the bar lines by whole beats, keeping the first note in the first bar. */
export function shiftBar(tune: Tune, beats: number, beatsPerBar: number): Tune {
  const first = tune.notes[0]?.tick ?? 0
  const bar = beatsPerBar * PPQ
  const by = ((((first + beats * PPQ) % bar) + bar) % bar) - first
  return {
    ...tune,
    notes: tune.notes.map((n) => ({ ...n, tick: n.tick + by })),
    beats: tune.beats.map((b) => ({ ...b, tick: b.tick + by })),
  }
}
