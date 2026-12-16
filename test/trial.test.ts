import { describe, expect, test } from 'vitest'
import type { Edits, ScrapKind } from '../src/core/model'
import { listen } from '../src/core/transcribe'
import { carryOn, layOut, mixDown, nearestShift, nearestSpeed, newPiece, traitsOf, trim, type Piece, type Traits } from '../src/core/trial'
import { HUMAN, perform, TUNES } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const C = { tonic: 0, mode: 'major' } as const
/** Four bars of four at `tempo`, starting a second in, first note on the one. */
const plain = (tempo: number, more: Partial<Traits> = {}): Traits => ({
  from: 1, to: 1 + (16 * 60) / tempo, done: 1 + (15.9 * 60) / tempo, key: C, tuning: 0, tempo, beats: [{ time: 1, tick: 0 }], beatsPerBar: 4, own: { semitones: 0, rate: 1 }, ...more,
})
const trial = (all: Record<string, Traits>, ...changes: Partial<Piece>[]) => {
  const ids = Object.keys(all)
  const pieces = ids.map((id, i) => ({ ...newPiece(id, id), ...changes[i] }))
  return { trial: { pieces, leadId: null as string | null }, traits: new Map(Object.entries(all)) }
}
const ON = { key: true, speed: true, start: true }

describe('fitting', () => {
  test('keys meet on the same notes, by the shortest way', () => {
    expect(nearestShift({ tonic: 2, mode: 'major' }, C)).toBe(-2)
    expect(nearestShift({ tonic: 7, mode: 'major' }, C)).toBe(5)
    expect(nearestShift({ tonic: 6, mode: 'major' }, C)).toBe(-6)
    expect(nearestShift({ tonic: 9, mode: 'minor' }, C)).toBe(0)
    expect(nearestShift({ tonic: 11, mode: 'minor' }, C)).toBe(-2)
  })

  test('speeds meet by the smallest change, at half or double if need be', () => {
    expect(nearestSpeed(100, 110)).toBeCloseTo(1.1)
    expect(nearestSpeed(60, 110)).toBeCloseTo(110 / 120)
    expect(nearestSpeed(170, 90)).toBeCloseTo(180 / 170)
  })
})

describe('laying out a trial', () => {
  test('without a fit nothing is shifted, and one follows the other', () => {
    const { trial: t, traits } = trial({ a: plain(100), b: plain(120, { key: { tonic: 4, mode: 'major' }, tuning: 30 }) })
    const [a, b] = layOut(t, traits)
    expect(a.start).toBe(0)
    expect(b.shift).toEqual({ semitones: 0, rate: 1 })
    expect(b.start).toBeCloseTo(15.9 * 0.6 + 0.25)
  })

  test('with a fit the second takes the key, tuning and speed of the first, and comes in on the bar', () => {
    const { trial: t, traits } = trial({ a: plain(100, { tuning: 20 }), b: plain(120, { key: { tonic: 4, mode: 'major' }, tuning: -10 }) }, {}, { fit: ON })
    const [, b] = layOut(t, traits)
    expect(b.shift.semitones).toBeCloseTo(-4 + 0.3)
    expect(b.shift.rate).toBeCloseTo(100 / 120)
    expect(b.key).toEqual(C)
    expect(b.tempo).toBeCloseTo(100)
    expect(b.start).toBeCloseTo(16 * 0.6)
  })

  test('each part of the fit can be off by itself, and nudged', () => {
    const all = { a: plain(100), b: plain(120, { key: { tonic: 4, mode: 'major' } }) }
    const only = (b: Partial<Piece>) => {
      const { trial: t, traits } = trial(all, {}, b)
      return layOut(t, traits)[1]
    }
    expect(only({ fit: { ...ON, key: false } }).shift.semitones).toBe(0)
    expect(only({ fit: { ...ON, speed: false } }).shift.rate).toBe(1)
    expect(only({ fit: ON, semitones: 5 }).shift.semitones).toBe(1)
    expect(only({ fit: ON, speed: 0.9 }).shift.rate).toBeCloseTo(0.9 * (100 / 120))
    expect(only({ fit: ON, beats: -1, seconds: 0.05 }).start).toBeCloseTo(15 * 0.6 + 0.05)
  })

  test('one on top of another starts on the same bar, and the next waits for both', () => {
    const long = plain(100, { to: 1 + 32 * 0.6, done: 1 + 31.9 * 0.6 })
    const { trial: t, traits } = trial({ a: plain(100), b: long, c: plain(100) }, {}, { over: true, fit: ON }, { fit: ON })
    const [a, b, c] = layOut(t, traits)
    expect(b.start).toBeCloseTo(a.start)
    expect(c.start).toBeCloseTo(32 * 0.6)
  })

  test('a tune that starts before the bar comes in before the bar', () => {
    // First note on the fourth beat, so its first whole bar is three quarters of a second later.
    const pickup = plain(80, { beats: [{ time: 1, tick: 3 * 480 }] })
    const { trial: t, traits } = trial({ a: plain(80), b: pickup }, {}, { over: true, fit: ON })
    const [a, b] = layOut(t, traits)
    expect(b.start).toBe(0)
    expect(a.start).toBeCloseTo(0.75)
    const after = trial({ a: plain(80, { done: 1 + 14.5 * 0.75 }), b: pickup }, {}, { fit: ON })
    expect(layOut(after.trial, after.traits)[1].start).toBeCloseTo(15 * 0.75)
  })

  test('the others can be fitted to any of them, and it stays as it is', () => {
    const { trial: t, traits } = trial({ a: plain(100), b: plain(120, { key: { tonic: 4, mode: 'major' } }) }, { fit: ON }, { fit: ON })
    t.leadId = 'b'
    const [a, b] = layOut(t, traits)
    expect(b.shift).toEqual({ semitones: 0, rate: 1 })
    expect(a.shift.semitones).toBe(4)
    expect(a.shift.rate).toBeCloseTo(1.2)
  })

  test("a scrap's own key and speed are where the fit starts from", () => {
    const { trial: t, traits } = trial({ a: plain(100), b: plain(100, { own: { semitones: 2, rate: 0.5 }, key: { tonic: 2, mode: 'major' } }) }, {}, { fit: ON })
    const [, b] = layOut(t, traits)
    expect(b.shift).toEqual({ semitones: 0, rate: 0.5 })
  })

  test('one without a beat or a key is left as it is, and one whose recording is missing is left out', () => {
    const { trial: t, traits } = trial({ a: plain(100), b: plain(100, { key: null, tempo: null, beats: [] }), c: plain(100) }, {}, { fit: ON }, { fit: ON })
    traits.delete('c')
    const all = layOut(t, traits)
    expect(all.map((p) => p.piece.id)).toEqual(['a', 'b'])
    expect(all[1].shift).toEqual({ semitones: 0, rate: 1 })
    expect(all[1].start).toBeCloseTo(15.9 * 0.6 + 0.25)
    expect(layOut({ pieces: [], leadId: null }, traits)).toEqual([])
  })

  test('playing carries on from the same place in the music', () => {
    const { trial: t, traits } = trial({ a: plain(100), b: plain(120) })
    const before = layOut(t, traits)
    const faster = { ...t, pieces: t.pieces.map((p) => ({ ...p, fit: ON })) }
    const after = layOut(faster, traits)
    const at = before[1].start + 2
    expect(carryOn(before, after, at)).toBeCloseTo(after[1].start + 2 * 1.2)
    expect(carryOn(before, after.slice(0, 1), 99)).toBeCloseTo(after[0].end)
  })
})

describe('mixing', () => {
  test('parts land where they should, and a loud mix is turned down', () => {
    const one = new Float32Array(4).fill(0.5)
    expect([...mixDown([{ samples: one, at: 0, gain: 1 }, { samples: one, at: 2, gain: 0.5 }], 1)]).toEqual([0.5, 0.5, 0.75, 0.75, 0.25, 0.25])
    expect(Math.max(...mixDown([{ samples: one, at: 0, gain: 2 }, { samples: one, at: 0, gain: 2 }], 1))).toBeCloseTo(0.95)
    expect([...mixDown([{ samples: one, at: -1, gain: 1 }], 1)]).toEqual([0.5, 0.5, 0.5])
  })

  test('trimming copies, so the recording is left alone', () => {
    const x = new Float32Array(1000).fill(0.5)
    const { samples, from } = trim(x, 100, 2, 4)
    expect(from).toBeCloseTo(1.95)
    expect(samples.length).toBe(215)
    expect(samples[0]).toBe(0)
    expect(x.every((v) => v === 0.5)).toBe(true)
  })
})

describe('from sound', () => {
  const traits = (x: Float32Array, kind: ScrapKind, edits: Edits = {}) => traitsOf(kind, edits, listen(x, 48000))

  test('a hum over a strum in another key and at another speed: both end up together', () => {
    // G, Em, C, D at 88; Ode to Joy in D at 100.
    const chords = traits(strum({ chords: [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major'], [7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']], tempo: 88, pattern: CAMPFIRE }), 'chords')
    const tune = traits(perform(TUNES.odeToJoy.line, HUMAN), 'tune')
    expect(chords.key).toEqual({ tonic: 7, mode: 'major' })
    expect(tune.key).toEqual({ tonic: 2, mode: 'major' })
    const { trial: t, traits: all } = trial({ chords, tune }, {}, { over: true, fit: ON })
    const [a, b] = layOut(t, all)
    expect(b.shift.semitones).toBeCloseTo(5 + (chords.tuning - tune.tuning) / 100)
    expect(Math.abs(b.tempo! / a.tempo! - 1)).toBeLessThan(0.001)
    expect(Math.abs(b.start - a.start)).toBeLessThan(0.08)
  })

  test('tapping has a beat and no key', () => {
    const t = traits(strum({ chords: [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']], tempo: 110, pattern: [0, 1, 2, 3] }), 'beat')
    expect(t.key).toBeNull()
    expect(Math.abs(t.tempo! / 110 - 1)).toBeLessThan(0.05)
  })

  test('silence is no trouble', () => {
    const t = traits(new Float32Array(48000), 'chords')
    expect(t).toMatchObject({ key: null, tempo: null })
    expect(layOut({ pieces: [newPiece('a', 's', true)], leadId: null }, new Map([['s', t]]))).toHaveLength(1)
  })
})
