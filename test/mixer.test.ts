import { describe, expect, test } from 'vitest'
import { evenOut, panOf, TAIL, toneOf } from '../src/core/dsp/effects'
import { decodeSides, encodeWav, toInt16 } from '../src/core/dsp/wav'
import { audible, decibels, interleave, levelAt, meterOf, mixTracks, monoOf, type Track } from '../src/core/mixer'
import { mixDown, newPiece, type Piece } from '../src/core/trial'

const RATE = 48000

const sine = (hz: number, seconds: number, amplitude = 0.5, rate = RATE) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / rate))

/** Loudness in dB, leaving out the start, where a filter is still settling. */
const db = (x: Float32Array, from = 0.1, to = 1) => {
  let sum = 0
  const [a, b] = [Math.round(from * x.length), Math.round(to * x.length)]
  for (let i = a; i < b; i++) sum += x[i] * x[i]
  return 10 * Math.log10(sum / (b - a))
}

/** Random, but the same every time. */
function noise(seconds: number, amplitude = 0.3): Float32Array {
  let seed = 7
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return amplitude * ((seed / 0x7fffffff) * 2 - 1)
  })
}

/** With little left above about a kilohertz. */
function dull(x: Float32Array): Float32Array {
  let y = 0
  return x.map((v) => (y += 0.12 * (v - y)) * 3)
}

const plain = (): Track['mix'] => newPiece('a', 'a')
const track = (samples: Float32Array, mix: Partial<Piece> = {}, at = 0, drums: Float32Array | null = null): Track => ({
  parts: [{ samples, at, gain: 1 }], drums: drums ? [{ samples: drums, at, gain: 1 }] : [], mix: { ...plain(), ...mix },
})

describe('tone', () => {
  const changed = (hz: number, tone: Partial<Record<'low' | 'mid' | 'high', number>>) => {
    const x = sine(hz, 0.5)
    const before = db(x)
    toneOf(x, RATE, { low: 0, mid: 0, high: 0, ...tone })
    return db(x) - before
  }

  test('bass, middle and treble move their own part of the sound, and leave the rest', () => {
    expect(changed(60, { low: 6 })).toBeCloseTo(6, 0)
    expect(changed(8000, { low: 6 })).toBeCloseTo(0, 0)
    expect(changed(1000, { mid: -9 })).toBeCloseTo(-9, 0)
    expect(Math.abs(changed(100, { mid: -9 }))).toBeLessThan(1.5)
    expect(changed(12000, { high: 6 })).toBeCloseTo(6, 0)
    expect(changed(100, { high: 6 })).toBeCloseTo(0, 0)
  })

  test('a flat tone changes nothing at all', () => {
    const x = sine(440, 0.1)
    const y = new Float32Array(x)
    toneOf(y, RATE, { low: 0, mid: 0, high: 0 })
    expect(y).toEqual(x)
  })
})

describe('evening out', () => {
  /** A loud second and a quiet one. */
  const loudThenQuiet = () => {
    const x = sine(220, 2)
    for (let i = RATE; i < x.length; i++) x[i] *= 0.1
    return x
  }

  test('brings the quiet part up towards the loud one, and keeps the peak where it was', () => {
    const x = loudThenQuiet()
    const gap = db(x, 0.1, 0.45) - db(x, 0.6, 0.95)
    evenOut(x, RATE, 1)
    const after = db(x, 0.1, 0.45) - db(x, 0.6, 0.95)
    expect(gap).toBeCloseTo(20, 0)
    expect(after).toBeLessThan(8)
    expect(Math.max(...x.map(Math.abs))).toBeCloseTo(0.5, 2)
    // Half as much does about half as much.
    const y = loudThenQuiet()
    evenOut(y, RATE, 0.5)
    const half = db(y, 0.1, 0.45) - db(y, 0.6, 0.95)
    expect(half).toBeGreaterThan(after + 2)
    expect(half).toBeLessThan(gap - 4)
  })

  test('none leaves it alone, and so does silence', () => {
    const x = loudThenQuiet()
    const y = new Float32Array(x)
    evenOut(y, RATE, 0)
    expect(y).toEqual(x)
    const quiet = new Float32Array(100)
    evenOut(quiet, RATE, 1)
    expect(quiet.every((v) => v === 0)).toBe(true)
  })

  test('catches an attack, as it sees it coming', () => {
    // A hit on top of a quiet hum: without seeing ahead, the hit would get through and keep the hum down.
    const x = sine(220, 1, 0.05)
    for (let i = RATE / 2; i < RATE / 2 + 480; i++) x[i] += 0.5 * Math.sin((2 * Math.PI * 1000 * i) / RATE)
    const quiet = db(x, 0.1, 0.4)
    evenOut(x, RATE, 1)
    expect(db(x, 0.1, 0.4) - quiet).toBeGreaterThan(10)
  })
})

test('where it is heard: as loud in all, and in the middle as loud on each side as by itself', () => {
  expect(panOf(0)[0]).toBeCloseTo(1)
  expect(panOf(0)[1]).toBeCloseTo(1)
  expect(panOf(-1)[1]).toBeCloseTo(0)
  expect(panOf(1)[0]).toBeCloseTo(0)
  for (const pan of [-1, -0.5, 0, 0.25, 1]) {
    const [l, r] = panOf(pan)
    expect(l * l + r * r).toBeCloseTo(2)
  }
  expect(panOf(-0.5)[0]).toBeGreaterThan(panOf(-0.5)[1])
})

describe('the mix', () => {
  test('with nothing moved or in the room, it is the plain sum, on one side for both', () => {
    const [a, b] = [sine(220, 0.5), sine(330, 0.3)]
    const mix = mixTracks([track(a), track(b, {}, 0.1)], RATE)
    expect(mix.left).toBe(mix.right)
    expect(mix.left).toEqual(mixDown([{ samples: a, at: 0, gain: 1 }, { samples: b, at: 0.1, gain: 1 }], RATE))
    expect(monoOf(mix)).toBe(mix.left)
  })

  test('a piece moved to one side is heard there, and only there if it goes all the way', () => {
    const mix = mixTracks([track(sine(220, 0.5), { pan: -1 }), track(sine(330, 0.5), { pan: 0.5 })], RATE)
    expect(mix.left).not.toBe(mix.right)
    const left = mixTracks([track(sine(220, 0.5), { pan: -1 })], RATE)
    expect(Math.max(...left.right.map(Math.abs))).toBe(0)
    expect(db(left.left)).toBeCloseTo(db(sine(220, 0.5)) + 3, 1)
    // Folded back to one, it is as loud as it was in the middle.
    expect(db(monoOf(left))).toBeCloseTo(db(sine(220, 0.5)) - 3, 1)
  })

  test('the room rings on after the sound, differently on each side, and dies away', () => {
    const hit = noise(0.2)
    const dry = mixTracks([track(hit)], RATE)
    const wet = mixTracks([track(hit, { room: 1 })], RATE)
    expect(wet.left).not.toBe(wet.right)
    expect(wet.left.length).toBeGreaterThan(dry.left.length + 0.5 * RATE)
    expect(wet.left.length).toBeLessThanOrEqual(dry.left.length + TAIL * RATE)
    const after = (x: Float32Array, from: number, to: number) => db(x.subarray(Math.round(from * RATE), Math.round(to * RATE)), 0, 1)
    const [soon, late] = [after(wet.left, 0.3, 0.5), after(wet.left, 1.2, 1.4)]
    expect(soon).toBeGreaterThan(db(hit, 0, 1) - 25)
    expect(late).toBeLessThan(soon - 20)
    expect(after(wet.left, 0.3, 0.5)).not.toBeCloseTo(after(wet.right, 0.3, 0.5), 3)
    // About as loud in the room as by itself, all the way in: a matter of taste, but not a whisper or a roar. Of a sound with
    // most of its strength low down, as music has.
    const steady = dull(noise(3))
    const room = mixTracks([track(steady, { room: 1 })], RATE)
    const only = Float32Array.from(room.left.subarray(RATE, 3 * RATE), (v, i) => v - steady[RATE + i])
    console.log(`the room is ${(db(only, 0, 1) - db(steady, 0.33, 1)).toFixed(1)} dB against the sound`)
    expect(db(only, 0, 1) - db(steady, 0.33, 1)).toBeGreaterThan(-10)
    expect(db(only, 0, 1) - db(steady, 0.33, 1)).toBeLessThan(3)
  })

  test('a short sound in the room does not cut off a long one that is not', () => {
    const mix = mixTracks([track(noise(0.2), { room: 1 }), track(sine(220, 5))], RATE)
    expect(mix.left.length).toBe(5 * RATE)
  })

  test('its drums are as loud as asked, and keep their own tone', () => {
    const [voice, drums] = [sine(300, 0.5), sine(60, 0.5)]
    const both = mixTracks([track(voice, { low: -12, drumLevel: 0.5 }, 0, drums)], RATE)
    const alone = new Float32Array(voice)
    toneOf(alone, RATE, { low: -12, mid: 0, high: 0 })
    const expected = Float32Array.from(alone, (v, i) => v + 0.5 * drums[i])
    for (const i of [1000, 9000, 20000]) expect(both.left[i]).toBeCloseTo(expected[i], 5)
    expect(mixTracks([track(voice, { drumLevel: 0 }, 0, drums)], RATE).left).toEqual(voice)
  })

  test('the whole is turned down, both sides alike, if anything is too loud', () => {
    const mix = mixTracks([track(sine(220, 0.5, 0.9), { pan: -1 }), track(sine(220, 0.5, 0.2), { pan: 1 })], RATE)
    const [l, r] = [Math.max(...mix.left.map(Math.abs)), Math.max(...mix.right.map(Math.abs))]
    expect(l).toBeCloseTo(0.95, 3)
    expect(r / l).toBeCloseTo(0.2 / 0.9, 2)
  })

  test('a silent track is left out, and so is nothing at all', () => {
    expect(mixTracks([track(sine(220, 0.5), { volume: 0, pan: 1, room: 1 })], RATE).left.length).toBe(0)
    expect(mixTracks([], RATE).left.length).toBe(0)
  })

  test('three minutes of four pieces, every effect on, in a few seconds at most', () => {
    const long = noise(180)
    const started = performance.now()
    mixTracks([0, 1, 2, 3].map((i) => track(long, { pan: i / 2 - 0.75, low: 3, mid: -3, high: 6, even: 0.5, room: 0.5 })), RATE)
    const seconds = (performance.now() - started) / 1000
    console.log(`three minutes of four pieces mixed in ${seconds.toFixed(1)} s`)
    expect(seconds).toBeLessThan(10)
  })
})

test('only those soloed are heard, if any are, and never a silent one', () => {
  const piece = (id: string, change: Partial<Piece> = {}) => ({ ...newPiece(id, id), ...change })
  const pieces = [piece('a'), piece('b', { solo: true }), piece('c', { volume: 0 }), piece('d', { solo: true, volume: 0 })]
  expect(pieces.filter(audible(pieces)).map((p) => p.id)).toEqual(['b'])
  expect(pieces.slice(0, 1).concat(pieces[2]).filter(audible([pieces[0], pieces[2]])).map((p) => p.id)).toEqual(['a'])
})

test('a stereo sound file comes back with its two sides', () => {
  const mix = mixTracks([track(sine(220, 0.1), { pan: -1 }), track(sine(330, 0.1, 0.25), { pan: 1 })], RATE)
  const { sides, sampleRate } = decodeSides(encodeWav(toInt16(interleave(mix)), RATE, 2))
  expect(sampleRate).toBe(RATE)
  expect(sides.length).toBe(2)
  expect(sides[0][100] / 32767).toBeCloseTo(mix.left[100], 3)
  expect(sides[1][100] / 32767).toBeCloseTo(mix.right[100], 3)
})

describe('the meter', () => {
  test('follows each side as loud as it is, moment by moment', () => {
    // Quiet on the left for a second, then loud; the right the other way round.
    const quiet = sine(440, 1, 0.1)
    const loud = sine(440, 1, 0.8)
    const left = new Float32Array([...quiet, ...loud])
    const right = new Float32Array([...loud, ...quiet])
    const m = meterOf({ left, right }, RATE)
    expect(m.step).toBeCloseTo(0.025, 6)
    expect(m.peak).toBeCloseTo(0.8, 3)
    const [l1, r1] = levelAt(m, 0.5)
    const [l2, r2] = levelAt(m, 1.5)
    expect(l1).toBeCloseTo(0.1, 2)
    expect(r1).toBeCloseTo(0.8, 2)
    expect(l2).toBeCloseTo(0.8, 2)
    expect(r2).toBeCloseTo(0.1, 2)
    expect(levelAt(m, 5)).toEqual([0, 0])
  })

  test('one sound for both sides gives one reading for both', () => {
    const mix = mixTracks([track(sine(220, 0.5))], RATE)
    const m = meterOf(mix, RATE)
    expect(m.right).toBe(m.left)
    const [l, r] = levelAt(m, 0.2)
    expect(l).toBe(r)
    expect(decibels(l)).toBeCloseTo(-6, 0)
  })

  test('a hit shorter than a frame of the screen is still seen in the next one', () => {
    const x = new Float32Array(RATE)
    x[Math.round(0.51 * RATE)] = 0.9
    const m = meterOf({ left: x, right: x }, RATE)
    // A screen at 60 frames a second may next look 16 ms later, in the stretch after the one with the hit.
    expect(levelAt(m, 0.51)[0]).toBeCloseTo(0.9, 6)
    expect(levelAt(m, 0.53)[0]).toBeCloseTo(0.9, 6)
    expect(levelAt(m, 0.6)[0]).toBe(0)
  })

  test('decibels below full scale, with a floor for silence', () => {
    expect(decibels(1)).toBe(0)
    expect(decibels(0.5)).toBeCloseTo(-6.02, 2)
    expect(decibels(0)).toBe(-60)
    expect(decibels(1e-9, -48)).toBe(-48)
  })

  test('says how far the whole was turned down when something would have been too loud', () => {
    expect(mixTracks([track(sine(220, 0.5, 0.5))], RATE).turnedDown).toBeUndefined()
    const loud = mixTracks([track(sine(220, 0.5, 0.5), { volume: 2 }), track(sine(220, 0.5, 0.5), { volume: 2 })], RATE)
    // Two in step at four times 0.5 each would reach 2. It is brought to 0.95.
    expect(loud.turnedDown).toBeCloseTo(0.95 / 2, 2)
    expect(meterOf(loud, RATE).peak).toBeCloseTo(0.95, 3)
  })
})
