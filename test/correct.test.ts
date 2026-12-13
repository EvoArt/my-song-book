import { describe, expect, test } from 'vitest'
import { copyVersion, newScrap, SIXTEENTH as S, type Tune } from '../src/core/model'
import {
  addAfter, joinNext, movePitch, moveRest, moveStart, removeNote, scaleTempo, setLength, shiftBar, splitNote,
} from '../src/core/music/correct'
import { tickAt, timeAt } from '../src/core/music/rhythm'
import { listen, write } from '../src/core/transcribe'
import { HUMAN, perform, TUNES } from './support/hum'

/** Crotchet, two quavers, a crotchet rest, crotchet. Sung at 60 bpm, so one second to a beat. */
const tune: Tune = {
  notes: [
    { tick: 0, length: 4 * S, pitch: 60 },
    { tick: 4 * S, length: 2 * S, pitch: 62 },
    { tick: 6 * S, length: 2 * S, pitch: 64 },
    { tick: 12 * S, length: 4 * S, pitch: 65 },
  ],
  beats: [{ time: 1, tick: 0 }, { time: 2, tick: 4 * S }, { time: 2.5, tick: 6 * S }, { time: 4, tick: 12 * S }],
  tempo: 60,
}
/** Each note as [start, length, pitch], in sixteenths. */
const show = (t: Tune | null) => t?.notes.map((n) => [n.tick / S, n.length / S, n.pitch])

describe('correcting notes', () => {
  test('pitch', () => {
    expect(show(movePitch(tune, 1, -1))![1]).toEqual([4, 2, 61])
    expect(movePitch(tune, 1, 60)).toBeNull()
  })
  test('deleting leaves a rest; joining does not, and the longer note wins', () => {
    expect(show(removeNote(tune, 1))).toEqual([[0, 4, 60], [6, 2, 64], [12, 4, 65]])
    expect(show(joinNext(tune, 0))![0]).toEqual([0, 6, 60])
    expect(show(joinNext(tune, 2))![2]).toEqual([6, 10, 65])
    expect(joinNext(tune, 3)).toBeNull()
  })
  test('splitting stays on the grid', () => {
    expect(show(splitNote(tune, 0))!.slice(0, 2)).toEqual([[0, 2, 60], [2, 2, 60]])
    const dotted = setLength(tune, 1, -S)!
    expect(splitNote(dotted, 1)).toBeNull()
    expect(show(splitNote(setLength(tune, 0, -S)!, 0))!.slice(0, 2)).toEqual([[0, 2, 60], [2, 1, 60]])
  })
  test('adding fills a rest, or carries on at the end, but never overlaps', () => {
    expect(show(addAfter(tune, 2))![3]).toEqual([8, 4, 64])
    expect(show(addAfter(tune, 3))![4]).toEqual([16, 4, 65])
    expect(addAfter(tune, 0)).toBeNull()
  })
  test('length stops at the next note and at a sixteenth', () => {
    expect(setLength(tune, 0, S)).toBeNull()
    expect(setLength(tune, 0, -4 * S)).toBeNull()
    expect(show(setLength(tune, 3, 8 * S))![3]).toEqual([12, 12, 65])
  })
})

describe('correcting the rhythm', () => {
  test('moving a start moves the join between two notes and nothing else', () => {
    expect(show(moveStart(tune, 1, -S))).toEqual([[0, 3, 60], [3, 3, 62], [6, 2, 64], [12, 4, 65]])
    expect(show(moveStart(tune, 2, S))).toEqual([[0, 4, 60], [4, 3, 62], [7, 1, 64], [12, 4, 65]])
    expect(show(moveStart(tune, 3, -S))![2]).toEqual([6, 2, 64])
    expect(moveStart(tune, 0, -S)).toBeNull()
    expect(moveStart(tune, 2, 2 * S)).toBeNull()
  })
  test('moving from a note onwards keeps the rest of the tune in shape', () => {
    expect(show(moveRest(tune, 2, 2 * S))).toEqual([[0, 4, 60], [4, 4, 62], [8, 2, 64], [14, 4, 65]])
    expect(show(moveRest(tune, 3, -5 * S))).toEqual([[0, 4, 60], [4, 2, 62], [6, 1, 64], [7, 4, 65]])
    expect(moveRest(tune, 1, -4 * S)).toBeNull()
  })
  test('a moved note still lines up with when it was sung', () => {
    for (const t of [moveStart(tune, 2, S)!, moveRest(tune, 2, 2 * S)!, scaleTempo(tune, 2)!, shiftBar(tune, 1, 4)]) {
      expect(timeAt(t.beats, t.tempo, t.notes[2].tick)).toBe(2.5)
      expect(tickAt(t.beats, t.tempo, 2.5)).toBe(t.notes[2].tick)
      expect(t.beats.every((b, i) => !i || (b.tick > t.beats[i - 1].tick && b.time > t.beats[i - 1].time))).toBe(true)
    }
  })
  test('tempo doubles and halves, unless halving needs notes too short to write', () => {
    expect(show(scaleTempo(tune, 2))![2]).toEqual([12, 4, 64])
    expect(scaleTempo(scaleTempo(tune, 2)!, 0.5)).toEqual(tune)
    expect(scaleTempo(scaleTempo(tune, 0.5)!, 0.5)).toBeNull()
  })
  test('bar lines move round and come back', () => {
    expect(shiftBar(tune, 1, 4).notes[0].tick).toBe(4 * S)
    expect(shiftBar(tune, -1, 3).notes[0].tick).toBe(8 * S)
    expect(shiftBar(shiftBar(tune, 3, 4), 1, 4)).toEqual(tune)
  })
})

test('nothing is ever changed in place, or allowed to overlap or leave the grid', () => {
  const before = structuredClone(tune)
  let t = tune
  // A long random walk through every correction, checking the tune is still one that can be written.
  let seed = 7
  const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let k = 0; k < 4000; k++) {
    const i = pick(t.notes.length)
    const by = pick(2) ? S : -S
    const next = [
      () => movePitch(t, i, pick(2) ? 1 : -1), () => (t.notes.length > 2 ? removeNote(t, i) : null), () => splitNote(t, i),
      () => (t.notes.length > 2 ? joinNext(t, i) : null), () => addAfter(t, i), () => setLength(t, i, by),
      () => moveStart(t, i, by), () => moveRest(t, i, by), () => shiftBar(t, 1, 4),
    ][pick(9)]()
    if (!next) continue
    t = next
    t.notes.forEach((n, j) => {
      expect(n.tick % S + n.length % S).toBe(0)
      expect(n.length).toBeGreaterThan(0)
      expect(n.tick).toBeGreaterThanOrEqual(j ? t.notes[j - 1].tick + t.notes[j - 1].length : 0)
    })
    t.beats.forEach((b, j) => j && expect(b.tick).toBeGreaterThan(t.beats[j - 1].tick))
  }
  expect(tune).toEqual(before)
})

test('a corrected version keeps its notes whatever the analysis is told, and its twin is untouched', () => {
  const heard = listen(perform(TUNES.twinkle.line, HUMAN), 48000)
  const scrap = newScrap('tune', 'r', null)
  const { notes, beats, tempo } = write(heard)
  scrap.versions[0].edits.tune = movePitch({ notes, beats, tempo }, 0, 3)!
  const twin = copyVersion(scrap, scrap.versions[0])
  twin.edits.tune = removeNote(twin.edits.tune!, 0)
  expect(write(heard, { ...scrap.versions[0].edits, tempo: 50, barShift: 2, beatsPerBar: 3 }).notes).toEqual([{ ...notes[0], pitch: notes[0].pitch + 3 }, ...notes.slice(1)])
  expect(write(heard, twin.edits).notes).toEqual(notes.slice(1))
  expect(write(heard, {}).notes).toEqual(notes)
})
