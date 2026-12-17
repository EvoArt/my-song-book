import { describe, expect, test } from 'vitest'
import { beforeTheOne, clickBacking, clickPulse, countIn, joinIn, lagBacking, measureLag, pulseUnder, renderClicks, roundsToJam, soundIn, trialBacking } from '../src/core/along'
import { firstEdits, looseScrap, PPQ, type Pulse } from '../src/core/model'
import { readStrum } from '../src/core/music/chart'
import { listen, write } from '../src/core/transcribe'
import { layOut, newPiece, traitsOf, type Piece, type Traits } from '../src/core/trial'
import { HUMAN, perform, TUNES, type Line } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const RATE = 48000
const beatsOf = (line: Line) => {
  let at = 0
  return line.map(([, b]) => (at += b) - b)
}
const ticks = (notes: { tick: number }[]) => notes.map((n) => n.tick / PPQ)
/** Played to a click without its speed wandering, as one does. */
const STEADY = { ...HUMAN, drift: 0 }

describe('reading a take that was played to a beat', () => {
  test.each([70, 100, 140, 170])('every note is on its beat at %i, where a free hum may be read at half speed', (tempo) => {
    for (const name of ['odeToJoy', 'twinkle', 'frereJacques']) {
      const { line } = TUNES[name]
      const l = listen(perform(line, { ...STEADY, tempo, lead: 1 }), RATE)
      // Forty milliseconds late all the way, as from a device whose delay is not quite known.
      for (const late of [0, 0.04, -0.03]) {
        const w = write(l, { pulse: clickPulse(tempo, 4, late - 1) })
        expect(ticks(w.notes), `${name} at ${tempo}, ${late} late`).toEqual(beatsOf(line))
        expect(w.tempo).toBe(tempo)
      }
    }
  })

  test('an upbeat stays one, and bars waited out are not written', () => {
    const line: Line = [[55, 1], [60, 1], [60, 1], [64, 2], [60, 2]]
    const beat = 0.6
    const l = listen(perform(line, { ...STEADY, lead: 1 }), RATE)
    // The first note is on the four, two bars and three beats after the click began.
    const w = write(l, { pulse: clickPulse(100, 4, 11 * beat - 1) })
    expect(ticks(w.notes)).toEqual([3, 4, 5, 6, 8])
  })

  test('half, double and the bar line still work, and the beat can be put aside', () => {
    const { line } = TUNES.odeToJoy
    const l = listen(perform(line, { ...STEADY, tempo: 140, lead: 1 }), RATE)
    const pulse = clickPulse(140, 4, -1)
    expect(ticks(write(l, { pulse, tempo: 70 }).notes)).toEqual(beatsOf(line).map((b) => b / 2))
    expect(write(l, { pulse, tempo: 70 }).tempo).toBe(70)
    expect(ticks(write(l, { pulse, barShift: -1 }).notes)[0]).toBe(3)
    expect(write(l, { pulse: { ...pulse, off: true } }).notes).toEqual(write(l, {}).notes)
  })

  test('notes faster than sixteenths stay in order', () => {
    const heard = [0, 0.03, 0.06, 0.09, 0.6].map((start) => ({ start, end: start + 0.02, pitch: 60, cents: 0, level: 1 }))
    const { notes } = write({ heard, tuning: 0 }, { pulse: clickPulse(100, 4, 0) })
    expect(notes.every((n, i) => !i || n.tick > notes[i - 1].tick)).toBe(true)
  })

  test('a strum that starts off the one has its bars where the click had them', () => {
    const chords: [number, 'major' | 'minor'][] = [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']]
    const { rough } = listen(strum({ chords, tempo: 100, pattern: [1, 1.5, 2, 3, 3.5], drift: 0, lead: 1 }), RATE)
    const reading = readStrum(rough, { pulse: clickPulse(100, 4, -1) })!
    expect(reading.beats[0].tick).toBe(PPQ)
    // On the bar line or on the first stroke after it.
    expect(reading.chords.map((c) => [Math.floor(c.tick / PPQ / 4), c.root])).toEqual([[0, 7], [1, 4], [2, 0], [3, 2]])
  })

  test('a take keeps its beat and its metre until it is filed', () => {
    const pulse = clickPulse(90, 3, -2)
    const info = { id: 'r', createdAt: 1, sampleRate: RATE, length: 1, peak: 1, pulse }
    expect(looseScrap(info).versions[0].edits).toEqual({ pulse, beatsPerBar: 3 })
    expect(firstEdits({})).toEqual({})
  })
})

const C = { tonic: 0, mode: 'major' } as const
const four = (tempo: number, more: Partial<Traits> = {}): Traits => ({
  warp: [], from: 1, to: 1 + (16 * 60) / tempo, done: 1 + (15.9 * 60) / tempo, key: C, tuning: 0, tuned: false, tempo, beats: [{ time: 1, tick: 0 }], beatsPerBar: 4, own: { semitones: 0, rate: 1 }, ...more,
})
const trial = (...pieces: Piece[]) => ({ pieces, leadId: null as string | null })
const D = { tonic: 2, mode: 'major' } as const

describe('putting a take where it was played', () => {
  const take = four(100, { from: 2.5, to: 9, done: 9, beats: [{ time: 2.5, tick: 0 }] })
  const sound = { from: 2.5, to: 9 }

  test('it is heard just then, wherever that is', () => {
    const before = trial(newPiece('a', 'a'))
    for (const zero of [-2.4, -2.9, 0.123, 5]) {
      const after = joinIn(before, layOut(before, new Map([['a', four(100)]])), newPiece('b', 'b'), zero, sound)
      const [a, b] = layOut(after, new Map([['a', four(100)], ['b', take]]))
      expect(b.passes[0] - a.passes[0]).toBeCloseTo(zero + 1)
      expect(b.shift).toEqual({ semitones: 0, rate: 1 })
    }
  })

  test('when the other is moved, it goes along in key, speed and time', () => {
    const before = trial(newPiece('a', 'a'))
    // Sung over it while it was two semitones up and at 80%.
    const own = { semitones: 2, rate: 0.8 }
    const traits = new Map([['a', four(100, { own })], ['b', { ...take, key: D }], ['c', four(100, { key: { tonic: 4, mode: 'major' }, tuning: 20 })]])
    const after = joinIn(before, layOut(before, traits), newPiece('b', 'b'), 3.2, sound)
    expect(layOut(after, traits)[1].shift).toEqual({ semitones: 0, rate: 1 })
    const [a, b] = layOut(after, new Map(traits).set('a', four(100, { own: { semitones: -1, rate: 1 } })))
    expect(b.shift).toEqual({ semitones: -3, rate: 1.25 })
    expect(b.start - a.start).toBeCloseTo((3.2 + 2.5) / 1.25)
    // Fitted to a third, both move by the same, a few cents and all.
    const fitted = { pieces: [{ ...after.pieces[0], fit: { key: true, speed: false, start: false, beat: false } }, after.pieces[1], newPiece('c', 'c')], leadId: 'c' }
    const [x, y] = layOut(fitted, traits)
    expect(x.shift.semitones).toBeCloseTo(6.2)
    expect(y.shift.semitones).toBeCloseTo(4.2)
  })

  test('pulled into tune with itself, it is tuned to the other as well, by the shortest way', () => {
    const before = trial(newPiece('a', 'a'))
    for (const [under, over, moved] of [[10, -15, 0.25], [-45, 45, 0.1], [0, 3, 0]]) {
      const traits = new Map([['a', four(100, { tuning: under })], ['b', { ...take, tuning: over, tuned: true }]])
      const after = joinIn(before, layOut(before, traits), newPiece('b', 'b'), 1, sound)
      expect(layOut(after, traits)[1].shift.semitones).toBeCloseTo(moved)
      expect(layOut(after, new Map(traits).set('b', take))[1].shift.semitones, 'not unless it is').toBe(0)
    }
  })

  test('without the one it was played over it starts with whatever it is on top of', () => {
    const before = trial(newPiece('a', 'a'))
    const traits = new Map([['a', four(100)], ['b', take], ['c', four(100)]])
    const { pieces } = joinIn(before, layOut(before, traits), newPiece('b', 'b'), 3, sound)
    const [c, b] = layOut(trial(newPiece('c', 'c'), pieces[1]), traits)
    expect(b.start).toBeCloseTo(c.start)
  })

  test('with several one after another it goes with the one it was played over, or last if it went on into the next', () => {
    const before = trial(newPiece('a', 'a'), newPiece('b', 'b'))
    const traits = new Map([['a', four(100)], ['b', four(100)], ['t', take]])
    const placed = layOut(before, traits)
    const ids = (zero: number) => joinIn(before, placed, newPiece('t', 't'), zero, sound).pieces.map((p) => p.id).join('')
    expect(ids(-2)).toBe('atb')
    expect(ids(0.5)).toBe('atb')
    expect(ids(1)).toBe('abt')
    for (const zero of [-2, 0.5, 1, 9]) {
      const [x, y, z] = layOut(joinIn(before, placed, newPiece('t', 't'), zero, sound), traits)
      const all = Object.fromEntries([x, y, z].map((p) => [p.piece.id, p]))
      expect(all.t.start - all.a.start, `at ${zero}`).toBeCloseTo(zero + 2.5)
      expect(all.b.start - all.a.start, 'nothing else moves').toBeCloseTo(placed[1].start)
    }
    expect(pulseUnder(placed, traits, 3, sound), 'two beats in one take').toBeNull()
  })

  test('over one that goes round until the player stops, empty rounds are left out', () => {
    const riff = four(100, { to: 1 + 4.8, done: 1 + 4.7 })
    const traits = new Map([['a', riff], ['b', take]])
    const before = trial(newPiece('a', 'a'))
    const times = roundsToJam(layOut(before, traits))
    expect(times).toBeGreaterThan(30)
    const placed = layOut(trial({ ...before.pieces[0], times }), traits)
    // In the third round, a beat in, for 6.5 s.
    const zero = 2 * 4.8 + 0.6 - 2.5
    const after = layOut(joinIn(before, placed, newPiece('b', 'b'), zero, sound, true), traits)
    expect(after[0].passes.length).toBe(2)
    expect(after[1].start).toBeCloseTo(0.6)
    const pulse = pulseUnder(placed, traits, zero, sound)!
    expect(pulse.tempo).toBeCloseTo(100)
    // Its first note is on the two of the first bar of a round.
    const { notes } = write({ heard: [{ start: 2.5, end: 3, pitch: 60, cents: 0, level: 1 }], tuning: 0 }, { pulse })
    expect(notes[0].tick).toBe(PPQ)
  })

  test('a hum over a strum is read by the beat of the strum, which wanders', () => {
    const chords: [number, 'major' | 'minor'][] = [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']]
    const under = traitsOf('chords', {}, listen(strum({ chords, tempo: 140, pattern: CAMPFIRE, lead: 1, drift: 0.06 }), RATE))
    const traits = new Map([['a', under]])
    const placed = layOut(trial(newPiece('a', 'a')), traits)
    const { line } = TUNES.twinkle
    // The same wandering, from the same place, 0.3 s later in its recording.
    const hum = listen(perform(line, { ...HUMAN, tempo: 140, lead: 1.3, drift: 0.06 }), RATE)
    const zero = placed[0].passes[0] - 0.3
    const pulse = pulseUnder(placed, traits, zero, { from: 1.3, to: 8 }) as Pulse
    expect(ticks(write(hum, { pulse }).notes)).toEqual(beatsOf(line))
  })
})

describe('the count', () => {
  const count = (t: Traits) => {
    const traits = new Map([['a', t]])
    return countIn(layOut(trial(newPiece('a', 'a')), traits), traits).map((c) => [Number(c.at.toFixed(3)), c.accent])
  }
  test('is a bar before the one, and longer before an upbeat', () => {
    expect(count(four(100))).toEqual([[-2.4, true], [-1.8, false], [-1.2, false], [-0.6, false]])
    expect(count(four(100, { beatsPerBar: 3 })).length).toBe(3)
    // It begins on the four.
    expect(count(four(100, { beats: [{ time: 1.6, tick: 0 }] })).map(([at]) => at)).toEqual([-4.2, -3.6, -3, -2.4, -1.8, -1.2, -0.6])
    expect(count(four(100, { tempo: null, beats: [] })).length).toBe(4)
  })

  test('goes before the mix, which starts when it is said to', () => {
    const mix = Float32Array.from([0.5, 0.25])
    const b = trialBacking(mix, RATE, [{ at: -1.00001, accent: true }])
    expect(b.samples.length).toBe(Math.round(b.one * RATE) + 2)
    expect(Array.from(b.samples.slice(-2))).toEqual([0.5, 0.25])
    expect(b.clicks[0].at).toBeGreaterThanOrEqual(0)
  })

  test('is left out of the take if nothing was played in it, and kept with an upbeat', () => {
    const { clicks, one } = clickBacking(100, 4, false, RATE)
    const take = perform(TUNES.odeToJoy.line, { ...STEADY, lead: one, noise: 0.002 })
    const bled = renderClicks(clicks, one, RATE)
    for (let i = 0; i < bled.length; i++) take[i] += 0.5 * bled[i]
    const cut = beforeTheOne(take, RATE, clicks, one)
    expect(cut / RATE).toBeCloseTo(one - 0.18)
    expect(soundIn(take.slice(cut), RATE).from).toBeCloseTo(0.18, 1)
    const eager = perform([[50, 1], ...TUNES.odeToJoy.line], { ...STEADY, lead: one - 0.6 })
    expect(beforeTheOne(eager, RATE, clicks, one)).toBe(0)
    expect(beforeTheOne(take.slice(0, RATE), RATE, clicks, one)).toBe(0)
    expect(beforeTheOne(new Float32Array(5 * RATE), RATE, clicks, one)).toBe(0)
  })
})

describe('how late sound comes back', () => {
  const { samples, clicks } = lagBacking(RATE)
  const through = (late: number, gain: number, noise: number, rate = RATE) => {
    const out = new Float32Array(samples.length + rate)
    const from = Math.round(late * rate)
    // Upside down and dulled, with an echo, as a small speaker and a table might do it.
    for (let i = 1; i < samples.length; i++) {
      out[i + from] -= gain * 0.5 * (samples[i] + samples[i - 1])
      if (i + from + 480 < out.length) out[i + from + 480] += gain * 0.3 * samples[i]
    }
    let seed = 1
    for (let i = 0; i < out.length; i++) out[i] += noise * (((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1)
    return out
  }
  test('is found to a millisecond, quiet and in a noisy room', () => {
    for (const late of [0.012, 0.087, 0.2415, 0.5]) {
      expect(Math.abs(measureLag(through(late, 0.05, 0.005), RATE, clicks.map((c) => c.at))! - late), `${late}`).toBeLessThan(0.001)
    }
  })
  test('even if it slips by ten milliseconds on the way', () => {
    const whole = through(0.08, 0.05, 0.005)
    const half = Math.round(3.1 * RATE)
    const slipped = new Float32Array(whole.length)
    slipped.set(whole.subarray(0, half))
    slipped.set(whole.subarray(half, whole.length - 480), half + 480)
    expect(Math.abs(measureLag(slipped, RATE, clicks.map((c) => c.at))! - 0.085)).toBeLessThan(0.007)
  })
  test('and is not made up when there is nothing to hear', () => {
    expect(measureLag(through(0.1, 0, 0.01), RATE, clicks.map((c) => c.at))).toBeNull()
    expect(measureLag(new Float32Array(6 * RATE), RATE, clicks.map((c) => c.at))).toBeNull()
  })
})
