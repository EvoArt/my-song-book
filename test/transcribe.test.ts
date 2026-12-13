import { describe, expect, test } from 'vitest'
import { listen, sheetFor, write } from '../src/core/transcribe'
import { HUMAN, perform, TUNES, type Line } from './support/hum'

const startsOf = (line: Line) => line.map((_, i) => line.slice(0, i).reduce((s, [, b]) => s + b, 0))
const soundsOf = (line: Line) => line.flatMap(([p], i) => (p === null ? [] : [{ pitch: p, beat: startsOf(line)[i] }]))

function hear(line: Line, how = {}, beatsPerBar = 4, edits = {}) {
  const x = perform(line, { ...HUMAN, ...how })
  const t = write(listen(x, (how as { sampleRate?: number }).sampleRate ?? 48000), { beatsPerBar, ...edits })
  return { ...t, got: t.notes.map((n) => ({ pitch: n.pitch, beat: (n.tick - t.notes[0].tick) / 480 })) }
}

describe('a hummed tune comes back as written', () => {
  for (const [name, tune] of Object.entries(TUNES)) {
    test(name, () => {
      const t = hear(tune.line, {}, tune.beatsPerBar)
      expect(t.got).toEqual(soundsOf(tune.line))
      expect(t.keys[0].key).toEqual({ tonic: tune.tonic, mode: tune.mode })
      // Sung 30 cents sharp. Vibrato caught mid-swing costs a few cents on a short tune.
      expect(Math.abs(t.tuning - 30)).toBeLessThan(12)
    })
  }

  test('on a picked string', () => {
    const { line } = TUNES.frereJacques
    expect(hear(line, { voice: 'pluck', scoop: 0 }).got).toEqual(soundsOf(line))
  })

  test.each([44100, 48000, 16000])('at %i Hz', (sampleRate) => {
    expect(hear(TUNES.odeToJoy.line, { sampleRate }).got).toEqual(soundsOf(TUNES.odeToJoy.line))
  })

  test('with a rest in the middle kept as a rest', () => {
    const line: Line = [[55, 1], [57, 1], [59, 1], [null, 1], [59, 1], [57, 1], [55, 2]]
    const t = hear(line)
    expect(t.got).toEqual(soundsOf(line))
    expect(t.notes[2].length).toBe(480)
  })
})

describe('what was sung is kept', () => {
  test('a note outside the key is not moved into it', () => {
    const line: Line = [[60, 1], [64, 1], [66, 1], [67, 1], [64, 1], [62, 1], [60, 2]]
    expect(hear(line).got.map((n) => n.pitch)).toContain(66)
  })
})

describe('settings on a version', () => {
  const { line } = TUNES.twinkle

  test('a tempo hint of double writes every length double', () => {
    const plain = hear(line, { tempo: 90 })
    const doubled = hear(line, { tempo: 90 }, 4, { tempo: plain.tempo * 2 })
    expect(doubled.got.map((n) => n.beat)).toEqual(plain.got.map((n) => n.beat * 2))
  })

  test('moving the bar line moves every note by a beat', () => {
    const plain = hear(line)
    const moved = hear(line, {}, 4, { barShift: 1 })
    expect(moved.notes.map((n) => n.tick)).toEqual(plain.notes.map((n) => n.tick + 480))
    expect(hear(line, {}, 4, { barShift: 4 }).notes).toEqual(plain.notes)
  })

  test('transposing moves notes and key together', () => {
    const t = hear(line)
    const sheet = sheetFor({ transpose: 2 }, t)
    expect(sheet.notes.map((n) => n.pitch)).toEqual(t.notes.map((n) => n.pitch + 2))
    expect(sheet.key).toEqual({ tonic: 2, mode: 'major' })
  })
})

describe('takes with nothing in them', () => {
  test('silence, noise and an empty recording give no notes and do not throw', () => {
    for (const x of [new Float32Array(48000), new Float32Array(0), new Float32Array(100), perform([[null, 4]], { noise: 0.001 })]) {
      const t = write(listen(x, 48000))
      expect(t.notes).toEqual([])
      expect(Number.isFinite(t.tempo)).toBe(true)
      expect(sheetFor({}, t).notes).toEqual([])
    }
  })

  test('a single note', () => {
    const t = hear([[60, 2]])
    expect(t.notes.map((n) => n.pitch)).toEqual([60])
    expect(Number.isFinite(t.tempo)).toBe(true)
  })

  test('a voicing dropout inside a note does not spoil the tuning', () => {
    const x = perform(TUNES.twinkle.line, { detune: 0.3 })
    x.fill(0, 48000 * 0.7, 48000 * 0.715)
    expect(listen(x, 48000).tuning).toBeGreaterThan(22)
  })
})
