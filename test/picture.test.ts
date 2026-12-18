import { describe, expect, test } from 'vitest'
import { roughly } from '../src/core/dsp/strum'
import { findHits } from '../src/core/dsp/hits'
import { PPQ, type Edits } from '../src/core/model'
import { readStrum } from '../src/core/music/chart'
import { shiftBar } from '../src/core/music/correct'
import { readBeat } from '../src/core/music/drums'
import { tickAt } from '../src/core/music/rhythm'
import { beatLines, columnsOf, oneAt, PEAK_HOP, peaksOf, placeAt } from '../src/core/picture'
import { listen, write } from '../src/core/transcribe'
import { beatbox } from './support/beat'
import { HUMAN, perform, TUNES } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const RATE = 48000

describe('how loud a take is from moment to moment', () => {
  test('the loudest sample of each hundredth of a second', () => {
    const x = new Float32Array(2 * RATE)
    for (let i = RATE; i < 1.2 * RATE; i++) x[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / RATE)
    const peaks = peaksOf(x, RATE)
    expect(peaks.length).toBe(200)
    expect(peaks[110]).toBeCloseTo(0.5, 2)
    expect(peaks[50]).toBe(0)
    expect(peaks[130]).toBe(0)
    // As stored, in 16 bits.
    const pcm = Int16Array.from(x, (v) => Math.round(v * 32767))
    expect(peaksOf(pcm, RATE)[110]).toBeCloseTo(0.5, 2)
  })

  test('drawn against the loudest moment, so that a quiet take is as tall as a loud one', () => {
    const peaks = new Float32Array(100)
    peaks.fill(0.1, 0, 50)
    peaks.fill(0.03, 50, 75)
    for (const scale of [1, 0.01]) {
      const columns = columnsOf(peaks.map((p) => p * scale), 0, 100 * PEAK_HOP, 4)
      expect(columns[0]).toBeCloseTo(1, 5)
      expect(columns[2]).toBeCloseTo(0.3, 5)
      expect(columns[3]).toBe(0)
    }
  })

  test('a column takes the loudest peak in it, however far out or in', () => {
    const peaks = new Float32Array(1000)
    peaks[503] = 1
    const out = columnsOf(peaks, 0, 10, 100)
    expect([...out].indexOf(1)).toBe(50)
    expect(out.reduce((s, v) => s + v, 0)).toBe(1)
    // Closer in than one peak to a column, it is drawn as wide as it lasts.
    const close = columnsOf(peaks, 5, 5.1, 100)
    expect(close.slice(30, 40).every((v) => v === 1)).toBe(true)
    expect(close[0] + close[99]).toBe(0)
    expect(columnsOf(new Float32Array(10), 0, 0.1, 5).every((v) => v === 0)).toBe(true)
  })
})

describe('the beats drawn over it', () => {
  test('every beat, with the bars numbered as on the page', () => {
    const beats = [{ time: 1, tick: 0 }, { time: 3, tick: 4 * PPQ }]
    const lines = beatLines(beats, 120, 4, 0, 5)
    expect(lines.map((l) => l.at)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((t) => expect.closeTo(t, 6)))
    // Beats before the first bar have no number.
    expect(lines.map((l) => l.bar)).toEqual([null, null, 1, null, null, null, 2, null, null, null, 3])
    expect(beatLines(beats, 120, 3, 1, 3).map((l) => l.bar)).toEqual([1, null, null, 2, null])
    expect(beatLines([], 120, 4, 0, 5)).toEqual([])
  })
})

describe('putting the one where the user says', () => {
  const ways = (edits: Edits, bpb: number) => Array.from({ length: bpb }, (_, k) => ({ ...edits, barShift: (edits.barShift ?? 0) + k }))

  test('a strum: whichever beat is chosen becomes the first of a bar', () => {
    const rough = roughly(strum({ chords: [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']], tempo: 100, pattern: CAMPFIRE }), RATE)
    for (const bpb of [3, 4]) {
      const base = readStrum(rough, { beatsPerBar: bpb })!
      for (let n = 1; n <= 8; n++) {
        const moment = base.beats.find((b) => b.tick === n * PPQ)?.time ?? 0
        const way = oneAt(ways({ beatsPerBar: bpb }, bpb), (e) => readStrum(rough, e), bpb, moment)!
        expect(way, `${bpb}: beat ${n}`).toBeDefined()
        const after = readStrum(rough, way)!
        expect(placeAt(after, bpb, moment)).toBe(0)
        // The beats themselves stay where they were heard.
        expect(after.tempo).toBeCloseTo(base.tempo, 6)
        expect(Math.round(tickAt(after.beats, after.tempo, moment) / PPQ) % bpb).toBe(0)
      }
    }
  })

  test('a hum, a beat, and a tune corrected by hand', () => {
    const listening = listen(perform(TUNES.twinkle.line, { ...HUMAN, tempo: 100 }), RATE)
    const tune = write(listening)
    const hits = findHits(beatbox({ bar: 'k.h.s.h.k.h.s.h.', bars: 4, tempo: 95 }).samples, RATE)
    const beat = readBeat(hits)!
    for (let n = 1; n <= 6; n++) {
      const sung = tune.beats.find((b) => b.tick >= n * PPQ)!.time
      expect(placeAt(write(listening, oneAt(ways({}, 4), (e) => write(listening, e), 4, sung)!), 4, sung)).toBe(0)
      const hit = beat.beats.find((b) => b.tick >= n * PPQ)!.time
      expect(placeAt(readBeat(hits, oneAt(ways({}, 4), (e) => readBeat(hits, e), 4, hit)!)!, 4, hit)).toBe(0)
      const corrected = { notes: tune.notes, beats: tune.beats, tempo: tune.tempo }
      const by = oneAt([0, 1, 2, 3], (k) => shiftBar(corrected, k, 4), 4, sung)!
      expect(placeAt(shiftBar(corrected, by, 4), 4, sung)).toBe(0)
    }
  })

  test('nothing, when nothing puts it there', () => {
    expect(oneAt([1, 2], () => null, 4, 1)).toBeUndefined()
  })
})
