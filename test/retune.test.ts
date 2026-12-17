import { describe, expect, test } from 'vitest'
import { correction, retune, type Aim, type Grip } from '../src/core/dsp/retune'
import { midiToHz, trackPitch } from '../src/core/dsp/pitch'
import { movePitch } from '../src/core/music/correct'
import { listen, retuneOf, write } from '../src/core/transcribe'
import { HUMAN, perform, TUNES, type Line } from './support/hum'

const RATE = 48000
/** Each note out by its own amount, up to 40 cents. */
const OUT = [0.3, -0.35, 0.1, 0.4, -0.25, -0.4, 0.2]
const sour = (line: Line): Line => line.map(([p, b], i) => [p === null ? null : p + OUT[i % OUT.length], b])
const aimsOf = (line: Line, tempo: number, lead: number): Aim[] => {
  let t = lead
  return line.flatMap(([pitch, beats]) => {
    const start = t
    t += (beats * 60) / tempo
    return pitch === null ? [] : [{ start, end: t, pitch }]
  })
}
const through = (x: Float32Array, aims: Aim[], amount: number, grip: Grip) => {
  const { midi } = trackPitch(x, RATE)
  return retune(x, RATE, midi, correction(midi, { aims, amount, grip }))
}
/**
 * Cents from where each note should be, on average over its middle, and how far it swings there. Notes too short for a whole
 * wobble in the middle are left out, as their average is only where the wobble happened to be.
 */
const read = (x: Float32Array, aims: Aim[]) => {
  const { midi } = trackPitch(x, RATE)
  return aims.filter((a) => a.end - a.start > 0.5).map(({ start, end, pitch }) => {
    const row = Array.from(midi.slice(Math.round((start + 0.15) * 100), Math.round((end - 0.12) * 100))).filter((v) => !Number.isNaN(v))
    const mean = row.reduce((a, b) => a + b, 0) / row.length
    return { off: 100 * (mean - pitch), swing: 100 * Math.sqrt(row.reduce((s, v) => s + (v - mean) ** 2, 0) / row.length) }
  })
}
const worst = (all: { off: number }[]) => Math.max(...all.map((n) => Math.abs(n.off)))
const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length

describe('pulling a voice into tune', () => {
  const how = { ...HUMAN, detune: 0, drift: 0, jitter: 0, lead: 0.4 }
  const line = TUNES.odeToJoy.line
  for (const [name, tempo, up] of [['low', 90, -5], ['middling', 100, 0], ['high', 90, 14]] as const) {
    const meant = line.map(([p, b]) => [p! + up, b] as [number, number])
    const x = perform(sour(meant), { ...how, tempo })
    const aims = aimsOf(meant, tempo, how.lead)
    test(`every note of a ${name} voice lands, with its vibrato when gentle and without when hard`, () => {
      const before = read(x, aims)
      expect(worst(before)).toBeGreaterThan(30)
      const [gentle, hard] = (['gentle', 'hard'] as const).map((grip) => read(through(x, aims, 1, grip), aims))
      expect(worst(gentle)).toBeLessThan(6)
      expect(worst(hard)).toBeLessThan(3)
      expect(mean(gentle.map((n) => n.swing)) / mean(before.map((n) => n.swing))).toBeGreaterThan(0.85)
      expect(mean(hard.map((n) => n.swing)) / mean(before.map((n) => n.swing))).toBeLessThan(0.25)
    })
  }

  const x = perform(sour(line), how)
  const aims = aimsOf(line, 100, how.lead)
  test('half way is half way', () => {
    const [before, after] = [read(x, aims), read(through(x, aims, 0.5, 'gentle'), aims)]
    after.forEach((n, i) => expect(Math.abs(n.off - before[i].off / 2)).toBeLessThan(4))
  })

  test('a voice that is in tune, and everything between the notes, is left exactly as it was', () => {
    expect(through(x, aims, 0, 'gentle')).toEqual(x)
    const y = through(x, aims, 1, 'hard')
    expect(y.length).toBe(x.length)
    expect(y.slice(0, 0.35 * RATE)).toEqual(x.slice(0, 0.35 * RATE))
    expect(y).not.toBe(x)
  })

  test('nothing moves in time, and it is as loud as it was', () => {
    const y = through(x, aims, 1, 'hard')
    const loud = (s: Float32Array) => Array.from({ length: Math.floor(s.length / 960) }, (_, i) => Math.sqrt(mean(Array.from(s.slice(i * 960, (i + 1) * 960), (v) => v * v))))
    const [a, b] = [loud(x), loud(y)]
    const top = Math.max(...a)
    a.forEach((v, i) => expect(Math.abs(v - b[i]) / top, `at ${i * 0.02} s`).toBeLessThan(0.2))
  })

  test('a note moved by hand is sung where it was moved to', () => {
    const moved = aims.map((a, i) => (i === 3 ? { ...a, pitch: a.pitch + 2 } : a))
    expect(worst(read(through(x, moved, 1, 'gentle'), moved))).toBeLessThan(6)
  })

  test('the vowel stays where it is when the pitch moves', () => {
    // A buzz at A through one resonance at 900 Hz. Moved up by three semitones, the resonance must not go to 1070.
    const n = 2 * RATE
    const buzz = new Float32Array(n)
    const f0 = midiToHz(45)
    for (let h = 1; h * f0 < 6000; h++) {
      const level = 1 / (1 + ((h * f0 - 900) / 120) ** 2) + 0.02
      for (let i = 0; i < n; i++) buzz[i] += 0.1 * level * Math.sin((2 * Math.PI * h * f0 * i) / RATE + h * h)
    }
    const centre = (s: Float32Array) => {
      let [top, all] = [0, 0]
      for (let hz = 500; hz < 1500; hz += 5) {
        let [re, im] = [0, 0]
        for (let i = 0.5 * RATE; i < 1.5 * RATE; i += 4) {
          re += s[i] * Math.cos((2 * Math.PI * hz * i) / RATE)
          im += s[i] * Math.sin((2 * Math.PI * hz * i) / RATE)
        }
        top += hz * (re * re + im * im)
        all += re * re + im * im
      }
      return top / all
    }
    const y = through(buzz, [{ start: 0, end: 2, pitch: 48 }], 1, 'gentle')
    expect(read(y, [{ start: 0, end: 2, pitch: 48 }])[0].off).toBeCloseTo(0, -1)
    expect(Math.abs(centre(y) - centre(buzz))).toBeLessThan(60)
  })
})

test('noise and silence come through', () => {
  const noise = Float32Array.from({ length: RATE }, (_, i) => 0.2 * Math.sin(i * i * 0.37))
  const aims = [{ start: 0, end: 1, pitch: 60 }]
  const y = through(noise, aims, 1, 'hard')
  expect(y.every(Number.isFinite)).toBe(true)
  expect(through(new Float32Array(RATE), aims, 1, 'hard')).toEqual(new Float32Array(RATE))
  expect(through(new Float32Array(0), aims, 1, 'hard').length).toBe(0)
})

describe('a take pulled to the notes on its page', () => {
  // Not so far out that a note is halfway to the next, as then it is a guess which of the two was meant.
  const x = perform(TUNES.odeToJoy.line.map(([p, b], i) => [p! + 0.6 * OUT[i % OUT.length], b]), { ...HUMAN, seed: 3 })
  const l = listen(x, RATE)
  const tuned = (edits: Parameters<typeof retuneOf>[1]) => listen(retune(x, RATE, l.pitch, correction(l.pitch, retuneOf('tune', edits, l)!)), RATE)

  test('only when it is asked for, and only a tune', () => {
    expect(retuneOf('tune', {}, l)).toBeNull()
    expect(retuneOf('chords', { inTune: 1 }, l)).toBeNull()
  })

  test('reads as the same tune, in the same tuning, and each note is where it should be', () => {
    const spread = (all: { cents: number }[]) => Math.sqrt(mean(all.map((n) => n.cents ** 2)))
    expect(spread(l.heard)).toBeGreaterThan(17)
    for (const grip of [undefined, 'quick', 'hard'] as const) {
      const after = tuned({ inTune: 1, grip })
      expect(after.heard.map((n) => n.pitch)).toEqual(l.heard.map((n) => n.pitch))
      expect(spread(after.heard)).toBeLessThan(8)
      expect(Math.abs(after.tuning - l.tuning)).toBeLessThan(8)
      after.heard.forEach((n, i) => expect(Math.abs(n.start - l.heard[i].start)).toBeLessThan(0.03))
    }
  })

  test('each note from where it was sung, whatever the page says about the rhythm', () => {
    const { notes, beats, tempo } = write(l)
    const asHeard = retuneOf('tune', { inTune: 1 }, l)!.aims
    const asCorrected = retuneOf('tune', { inTune: 1, tune: { notes, beats, tempo } }, l)!.aims
    expect(asCorrected.map((n) => [n.start, n.pitch])).toEqual(asHeard.map((n) => [n.start, n.pitch]))
    const without = retuneOf('tune', { inTune: 1, tune: { notes: notes.filter((_, i) => i !== 4), beats, tempo } }, l)!.aims
    expect(without.map((n) => n.start)).toEqual(asHeard.filter((_, i) => i !== 4).map((n) => n.start))
    expect(retuneOf('tune', { inTune: 1, tune: { notes: [], beats, tempo } }, l)).toBeNull()
  })

  test('a note corrected on the page is sung as corrected', () => {
    const { notes, beats, tempo } = write(l)
    const tune = movePitch({ notes, beats, tempo }, 3, -2)!
    expect(tuned({ inTune: 1, tune }).heard.map((n) => n.pitch)).toEqual(tune.notes.map((n) => n.pitch))
  })
})
