import { describe, expect, test } from 'vitest'
import { cutWarp, heardAt, momentAt, pull, speeds, warpBy } from '../src/core/music/grid'
import { traitsOf } from '../src/core/trial'
import { listen, write } from '../src/core/transcribe'
import { HUMAN, perform, TUNES } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

/** Four beats at 120, played unevenly. */
const uneven = [{ time: 1, tick: 0 }, { time: 1.6, tick: 480 }, { time: 1.9, tick: 960 }, { time: 2.5, tick: 1440 }]

describe('a warp', () => {
  const warp = warpBy([{ from: 1, to: 1 }, { from: 2, to: 2.5 }, { from: 3, to: 3 }])

  test('says when a moment is heard and which is heard when, at its own speed outside the pins', () => {
    expect([0, 1, 1.5, 2, 2.5, 3, 4].map((t) => heardAt(warp, t))).toEqual([0, 1, 1.75, 2.5, 2.75, 3, 4])
    for (const t of [0, 1, 1.3, 2, 2.9, 3, 7]) expect(momentAt(warp, heardAt(warp, t))).toBeCloseTo(t)
    expect(heardAt([], 5)).toBe(5)
  })

  test('comes to stretches of one speed, from anywhere in it', () => {
    expect(speeds(warp, 0)).toEqual([
      { at: 0, moment: 0, rate: 1 }, { at: 1, moment: 1, rate: expect.closeTo(2 / 3) }, { at: 2.5, moment: 2, rate: 2 }, { at: 3, moment: 3, rate: 1 },
    ])
    expect(speeds(warp, 2.75)).toEqual([{ at: 2.75, moment: 2.5, rate: 2 }, { at: 3, moment: 3, rate: 1 }])
    expect(speeds(warp, 9)).toEqual([{ at: 9, moment: 9, rate: 1 }])
    expect(speeds([], 2)).toEqual([{ at: 2, moment: 2, rate: 1 }])
  })

  test('holds for a recording with its start cut off', () => {
    const cut = cutWarp(warp, 1.5)
    for (const t of [0, 0.5, 1, 3]) expect(heardAt(cut, t)).toBeCloseTo(heardAt(warp, t + 1.5) - heardAt(warp, 1.5))
  })

  test('never goes backwards or stands still, and is nothing when nobody would hear it', () => {
    expect(warpBy([{ from: 1, to: 1 }, { from: 1.2, to: 0.9 }, { from: 1.21, to: 1.5 }, { from: 2, to: 2.1 }])).toEqual([{ from: 1, to: 1 }, { from: 1.21, to: 1.5 }, { from: 2, to: 2.1 }])
    expect(warpBy([{ from: 1, to: 1.001 }, { from: 2, to: 1.998 }])).toEqual([])
  })
})

describe('pulling to the beat', () => {
  test('all the way, part of the way, and not at all', () => {
    expect(pull(uneven, 120, 1).beats.map((b) => b.time)).toEqual([1, 1.5, 2, 2.5])
    const half = pull(uneven, 120, 0.5).beats.map((b) => b.time)
    ;[1, 1.55, 1.95, 2.5].forEach((t, i) => expect(half[i]).toBeCloseTo(t))
    expect(pull(uneven, 120)).toEqual({ beats: uneven, warp: [] })
    expect(pull(uneven.slice(0, 1), 120, 1).warp).toEqual([])
  })

  test('a hum keeps its length and its notes, and each note comes to its place', () => {
    const l = listen(perform(TUNES.odeToJoy.line, { ...HUMAN, seed: 3 }), 48000)
    const w = write(l)
    const t = traitsOf('tune', { grid: 1 }, l)
    const first = t.beats[0]
    for (const b of t.beats) expect(b.time - first.time).toBeCloseTo(((b.tick - first.tick) / 480) * (60 / w.tempo), 2)
    expect(t.to).toBeCloseTo(traitsOf('tune', {}, l).to)
    // The page, and how the take is read, are the same either way.
    expect(write(l, { grid: 1 })).toEqual(w)
  })

  test('a strum is pulled by its strokes, and one with no beat is left alone', () => {
    const l = listen(strum({ chords: [[0, 'major'], [7, 'major'], [0, 'major'], [7, 'major']], tempo: 100, pattern: CAMPFIRE, drift: 0.08 }), 48000)
    const t = traitsOf('chords', { grid: 1 }, l)
    expect(t.warp.length).toBeGreaterThan(10)
    const none = traitsOf('chords', { grid: 1 }, { heard: [], tuning: 0, rough: { from: 0, to: 1, attacks: [0], chroma: new Array(12).fill(0), tuning: 0, ringing: { from: 0, chroma: new Float32Array(0), bass: new Float32Array(0) } }, hits: [] })
    expect(none).toMatchObject({ warp: [], tempo: null })
  })
})
