import { describe, expect, test } from 'vitest'
import type { Edits, ScrapKind } from '../src/core/model'
import { listen } from '../src/core/transcribe'
import { AS_NEEDED, carryOn, layOut, mixDown, nearestShift, nearestSpeed, newPiece, traitsOf, trim, whole, type Piece, type Traits } from '../src/core/trial'
import { heardAt, momentAt } from '../src/core/music/grid'
import { timeAt } from '../src/core/music/rhythm'
import { HUMAN, perform, TUNES } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const C = { tonic: 0, mode: 'major' } as const
/** Four bars of four at `tempo`, starting a second in, first note on the one. */
const plain = (tempo: number, more: Partial<Traits> = {}): Traits => ({
  warp: [], from: 1, to: 1 + (16 * 60) / tempo, done: 1 + (15.9 * 60) / tempo, key: C, tuning: 0, tuned: false, tempo, beats: [{ time: 1, tick: 0 }], beatsPerBar: 4, own: { semitones: 0, rate: 1 }, ...more,
})
const trial = (all: Record<string, Traits>, ...changes: Partial<Piece>[]) => {
  const ids = Object.keys(all)
  const pieces = ids.map((id, i) => ({ ...newPiece(id, id), ...changes[i] }))
  return { trial: { pieces, leadId: null as string | null }, traits: new Map(Object.entries(all)) }
}
const ON = { key: true, speed: true, start: true, beat: false }
const ALL = { ...ON, beat: true }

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

describe('going round', () => {
  /** Two bars of four, the last stroke on the last beat. */
  const riff = (tempo: number, more: Partial<Traits> = {}) => plain(tempo, { to: 1 + (8.5 * 60) / tempo, done: 1 + (7.5 * 60) / tempo, ...more })
  const gaps = (x: number[]) => x.slice(1).map((v, i) => v - x[i])

  test('a riff goes round under a tune for as long as the tune lasts, and the next waits for it', () => {
    const { trial: t, traits } = trial({ tune: plain(100), riff: riff(100), next: plain(100) }, {}, { over: true, fit: ON, times: AS_NEEDED }, { fit: ON })
    const [a, b, c] = layOut(t, traits)
    expect(b.round).toBe(8)
    expect(b.passes.map((z) => z - a.passes[0])).toEqual([0, expect.closeTo(8 * 0.6)])
    expect(b.end).toBeCloseTo(b.start + 16.5 * 0.6)
    expect(c.start).toBeCloseTo(16 * 0.6)
  })

  test('it does so in whichever order they are put, at its own speed, and when it starts late', () => {
    const first = trial({ riff: riff(100), tune: plain(100) }, { times: AS_NEEDED }, { over: true, fit: ON })
    expect(layOut(first.trial, first.traits).map((p) => p.passes.length)).toEqual([2, 1])
    const unfitted = trial({ tune: plain(100), riff: riff(150) }, {}, { over: true, times: AS_NEEDED })
    const [, b] = layOut(unfitted.trial, unfitted.traits)
    expect(b.passes.length).toBe(3)
    for (const g of gaps(b.passes)) expect(g).toBeCloseTo(8 * 0.4)
    const late = trial({ tune: plain(100), riff: riff(100) }, {}, { over: true, fit: ON, times: AS_NEEDED, beats: 8 })
    expect(layOut(late.trial, late.traits)[1].passes.length).toBe(1)
  })

  test('so many times by itself, then what comes next on the bar after the last', () => {
    const { trial: t, traits } = trial({ riff: riff(120), tune: plain(120) }, { times: 3 }, { fit: ON })
    const [a, b] = layOut(t, traits)
    expect(a.passes).toEqual([-1, 3, 7])
    expect(a.start).toBe(0)
    expect(b.start).toBeCloseTo(12)
  })

  test('a round that is not whole bars: what comes next is on a bar of the last time round', () => {
    // Nine beats each time: the second bar line of the last time round is a beat off those counted from the first.
    const { trial: t, traits } = trial({ riff: riff(120), tune: plain(120) }, { times: 3, roundBeats: 1 }, { fit: ON })
    const [a, b] = layOut(t, traits)
    expect(a.passes).toEqual([-1, 3.5, 8])
    // Its last time round has bar lines at 9, 11 and 13, and its music is over at 12.75.
    expect(b.start).toBeCloseTo(13)
  })

  test('nothing to go round under means once', () => {
    const { trial: t, traits } = trial({ a: riff(100), b: riff(100) }, { times: AS_NEEDED }, { over: true, times: AS_NEEDED })
    expect(layOut(t, traits).map((p) => p.passes.length)).toEqual([1, 1])
  })

  test('it keeps to the beat of a tune that speeds up', () => {
    // Sixteen beats, each a little shorter than the last.
    let time = 1
    const beats = Array.from({ length: 17 }, (_, i) => ({ time: (time += i ? 0.6 * 0.99 ** i : 0), tick: i * 480 }))
    const tune = plain(108, { beats, done: time, to: time })
    const { trial: t, traits } = trial({ tune, riff: riff(108) }, {}, { over: true, fit: ON, times: AS_NEEDED })
    const [a, b] = layOut(t, traits)
    expect(b.passes.length).toBe(2)
    expect(b.passes[1] + 1).toBeCloseTo(a.passes[0] + beats[8].time)
    // Counted at half the speed it still does, going round half as often.
    const slow = trial({ tune, riff: riff(54) }, {}, { over: true, fit: ON, times: 2 })
    const [, c] = layOut(slow.trial, slow.traits)
    expect(c.shift.rate).toBeCloseTo(1)
    expect(c.passes[1] - c.passes[0]).toBeGreaterThan(8)
  })

  test('how long a round is can be corrected, and one without a beat goes round too', () => {
    const { trial: t, traits } = trial({ riff: riff(120) }, { times: 2, roundBeats: -4 })
    expect(layOut(t, traits)[0]).toMatchObject({ round: 4, every: expect.closeTo(2) })
    const beatless = trial({ a: plain(100, { tempo: null, beats: [], from: 1, to: 3, done: 3 }) }, { times: 3 })
    const [a] = layOut(beatless.trial, beatless.traits)
    expect(a.round).toBeNull()
    expect(gaps(a.passes)).toEqual([expect.closeTo(2.25), expect.closeTo(2.25)])
  })

  test('a tune that comes in before the bar goes round in whole bars', () => {
    // Four bars in all: a beat before the first bar line, and three in the last.
    const { trial: t, traits } = trial({ a: plain(60, { beats: [{ time: 1, tick: -480 }] }) }, { times: 2 })
    expect(layOut(t, traits)[0]).toMatchObject({ round: 16, every: expect.closeTo(16) })
  })

  test('playing carries on in the same time round', () => {
    const { trial: t, traits } = trial({ a: riff(120) }, { times: 3 })
    const before = layOut(t, traits)
    const faster = layOut({ ...t, pieces: t.pieces.map((p) => ({ ...p, speed: 2 })) }, traits)
    expect(carryOn(before, faster, 5)).toBeCloseTo(2.5)
    const fewer = layOut({ ...t, pieces: t.pieces.map((p) => ({ ...p, times: 1 })) }, traits)
    expect(carryOn(before, fewer, 5)).toBeCloseTo(1)
  })

  test('one kept by an earlier version plays once, whichever take is in use', () => {
    const { times: _, roundBeats: __, role: ___, versionId: ____, ...old } = newPiece('a', 's', true)
    expect(whole({ pieces: [old as Piece], leadId: null }).pieces).toEqual([newPiece('a', 's', true)])
  })
})

describe('keeping to the beat of another', () => {
  /** Beats that each last `by` times as long as the one before, starting a second in. */
  const uneven = (tempo: number, by: number, more: Partial<Traits> = {}, count = 17) => {
    let time = 1
    const beats = Array.from({ length: count }, (_, i) => ({ time: (time += i ? (60 / tempo) * by ** (i - 1) : 0), tick: i * 480 }))
    return plain(((count - 1) * 60) / (time - 1), { beats, done: time, to: time + 0.2, ...more })
  }
  /** When each beat of a piece is heard, the nth time round. */
  const heard = (p: ReturnType<typeof layOut>[number], t: Traits, pass = 0) => t.beats.map((b) => p.passes[pass] + heardAt(p.warps[pass], momentAt(t.warp, b.time)) / p.shift.rate)
  const apart = (x: number[], y: number[]) => Math.max(...x.map((v, i) => Math.abs(v - y[i])))

  test('every beat of one that speeds up lands on the beats of one that slows down', () => {
    const all = { a: uneven(100, 1.01), b: uneven(120, 0.99) }
    const loose = trial(all, {}, { over: true, fit: ON })
    const before = layOut(loose.trial, loose.traits)
    expect(apart(heard(before[0], all.a), heard(before[1], all.b))).toBeGreaterThan(0.3)
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL })
    const [a, b] = layOut(t, traits)
    expect(a).toMatchObject({ follows: false, warps: [[]] })
    expect(b.follows).toBe(true)
    expect(apart(heard(a, all.a), heard(b, all.b))).toBeLessThan(1e-6)
    expect(b.start).toBeCloseTo(a.start)
    expect(Math.abs(b.end - a.end)).toBeLessThan(0.1)
  })

  test('it can still be nudged off it, and one that comes after keeps the same steady beat', () => {
    const all = { a: uneven(100, 1.01), b: uneven(120, 0.99) }
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL, seconds: 0.05 })
    const [a, b] = layOut(t, traits)
    for (const [i, x] of heard(b, all.b).entries()) expect(x - heard(a, all.a)[i]).toBeCloseTo(0.05)
    const after = trial({ a: plain(100), b: all.b }, {}, { fit: ALL })
    const [, c] = layOut(after.trial, after.traits)
    heard(c, all.b).forEach((x, i) => expect(x).toBeCloseTo((16 + i) * 0.6))
  })

  test('going round, each time is moved to fit where it falls', () => {
    const all = { a: uneven(100, 0.99), b: uneven(100, 1.01, {}, 8) }
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL, times: AS_NEEDED })
    const [a, b] = layOut(t, traits)
    expect([b.round, b.passes.length]).toEqual([8, 2])
    const tune = heard(a, all.a)
    expect(apart(heard(b, all.b, 0), tune.slice(0, 8))).toBeLessThan(1e-6)
    expect(apart(heard(b, all.b, 1), tune.slice(8, 16))).toBeLessThan(1e-6)
    expect(b.warps[0]).not.toEqual(b.warps[1])
  })

  test('one counted at half the speed goes to every other beat', () => {
    const all = { a: uneven(120, 0.99), b: uneven(60, 1.01, {}, 8) }
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL })
    const [a, b] = layOut(t, traits)
    expect(apart(heard(b, all.b), heard(a, all.a).filter((_, i) => i % 2 === 0))).toBeLessThan(1e-6)
  })

  test('not at another speed, nor off the bar, nor the one the others are fitted to', () => {
    const all = { a: uneven(100, 1.01), b: uneven(120, 0.99) }
    for (const b of [{ fit: { ...ALL, speed: false } }, { fit: { ...ALL, start: false } }, { fit: ALL, speed: 0.9 }]) {
      const { trial: t, traits } = trial(all, {}, { over: true, ...b })
      expect(layOut(t, traits)[1]).toMatchObject({ follows: false, warps: [[]] })
    }
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL })
    expect(layOut({ ...t, leadId: 'b' }, traits)[1]).toMatchObject({ follows: false, warps: [[]], shift: { rate: 1 } })
  })

  test('a take pulled to the beat by its own settings still goes to the other all the way', () => {
    const hum = listen(perform(TUNES.odeToJoy.line, { ...HUMAN, seed: 3 }), 48000)
    const all = { a: uneven(100, 0.99, {}, 33), b: traitsOf('tune', { grid: 0.5 }, hum) }
    expect(all.b.warp.length).toBeGreaterThan(5)
    const { trial: t, traits } = trial(all, {}, { over: true, fit: ALL })
    const [a, b] = layOut(t, traits)
    const places = all.b.beats.map((m) => a.passes[0] + timeAt(all.a.beats, all.a.tempo!, m.tick))
    // To the nearest bar, as the hum may start on any.
    expect(apart(heard(b, all.b), places)).toBeLessThan(0.006)
  })

  test('playing carries on at the same sound when it is turned on', () => {
    const all = { a: uneven(100, 1.01), b: uneven(120, 0.99) }
    const off = trial(all, {}, { over: true, fit: ON })
    const on = trial(all, {}, { over: true, fit: ALL })
    const [before, after] = [layOut(off.trial, off.traits), layOut(on.trial, on.traits)]
    const at = heard(before[1], all.b)[8]
    expect(carryOn([before[1]], [after[1]], at)).toBeCloseTo(heard(after[1], all.b)[8])
  })

  test('an arrangement kept before this plays as it did', () => {
    const { beat: _, ...fit } = ALL
    expect(whole({ pieces: [{ ...newPiece('a', 's'), fit: fit as Piece['fit'] }], leadId: null }).pieces[0].fit).toEqual(ON)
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
    expect(layOut({ pieces: [newPiece('a', 's', true)], leadId: null }, new Map([['a', t]]))).toHaveLength(1)
  })
})
