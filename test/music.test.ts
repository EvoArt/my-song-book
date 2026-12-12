import * as alphaTab from '@coderline/alphatab'
import { describe, expect, test } from 'vitest'
import { PPQ, type Key, type WrittenNote } from '../src/core/model'
import { keyName, noteName, rankKeys, signatureOf, transposeKey } from '../src/core/music/key'
import { tickAt, timeAt } from '../src/core/music/rhythm'
import { splitLength, toAlphaTex } from '../src/core/music/score'
import { fingerTune, octaveToFit, OPEN_STRINGS } from '../src/core/music/tab'

const C: Key = { tonic: 0, mode: 'major' }
const notes = (list: [pitch: number, beats: number][], from = 0): WrittenNote[] => {
  let tick = from * PPQ
  return list.map(([pitch, beats]) => {
    const n = { pitch, tick, length: beats * PPQ }
    tick += n.length
    return n
  })
}
const parse = (tex: string) => alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings())

describe('keys', () => {
  test('names are spelt the usual way', () => {
    expect(keyName({ tonic: 10, mode: 'major' })).toBe('B♭ major')
    expect(keyName({ tonic: 1, mode: 'minor' })).toBe('C♯ minor')
    expect(keyName({ tonic: 3, mode: 'minor' })).toBe('D♯ minor')
    expect(noteName(6, { tonic: 7, mode: 'major' })).toBe('F♯')
    expect(signatureOf({ tonic: 9, mode: 'minor' })).toBe(0)
  })
  test('a scale is heard in its own key wherever it is moved', () => {
    for (let t = 0; t < 12; t++) {
      const scale = [0, 2, 4, 5, 7, 9, 11, 12].map((s) => [48 + t + s, 1] as [number, number])
      expect(rankKeys(notes(scale))[0].key).toEqual(transposeKey(C, t))
    }
  })
})

describe('tab', () => {
  test('every fingering sounds the note it stands for', () => {
    const pitches = Array.from({ length: 40 }, (_, i) => 40 + i)
    fingerTune(pitches).forEach((f, i) => expect(OPEN_STRINGS[f!.string - 1] + f!.fret).toBe(pitches[i]))
  })
  test('an open-position tune stays in open position', () => {
    for (const f of fingerTune([48, 50, 52, 53, 55, 57, 59, 60])) expect(f!.fret).toBeLessThanOrEqual(4)
  })
  test('a high run stays under one hand rather than jumping between ends of the neck', () => {
    const frets = fingerTune([72, 74, 76, 77, 76, 74, 72]).map((f) => f!.fret)
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(5)
  })
  test('off the neck is null, and octaveToFit brings tunes back onto it', () => {
    expect(fingerTune([30, 60])[0]).toBeNull()
    expect(octaveToFit([45, 60])).toBe(0)
    expect(octaveToFit([36, 48])).toBe(1)
    expect(octaveToFit([76, 88])).toBe(-1)
    expect(octaveToFit([])).toBe(0)
  })
})

describe('score', () => {
  test('lengths always add up, and never hide the beat', () => {
    for (let a = 0; a < 16; a++) for (let b = a + 1; b <= 16; b++) for (const rest of [true, false]) {
      const parts = splitLength(a, b, rest)
      expect(parts.reduce((x, y) => x + y, 0)).toBe(b - a)
      if (a % 2) expect(a % 4 + parts[0]).toBeLessThanOrEqual(4)
    }
  })

  test('alphaTab reads it back as the same notes, with ties over the bar line', () => {
    const tune = notes([[60, 1.5], [62, 0.5], [64, 1], [65, 2], [67, 0.25], [69, 0.75], [60, 2]], 1)
    const score = parse(toAlphaTex(tune, { title: 'A "quoted" \\ title', key: C, tempo: 99.6, beatsPerBar: 4 }))
    expect(score.title).toBe('A "quoted" \\ title')
    expect(score.tempo).toBe(100)
    const read: { pitch: number; tick: number; length: number }[] = []
    for (const bar of score.tracks[0].staves[0].bars) for (const beat of bar.voices[0].beats) for (const n of beat.notes) {
      if (n.isTieDestination) read[read.length - 1].length += beat.playbackDuration / 2
      else read.push({ pitch: n.realValue, tick: (bar.masterBar.start + beat.playbackStart) / 2, length: beat.playbackDuration / 2 })
    }
    // alphaTab counts 960 ticks to a quarter note, twice ours.
    expect(read).toEqual(tune)
  })

  test('every key and both metres are accepted, with the right signature', () => {
    for (const mode of ['major', 'minor'] as const) for (let tonic = 0; tonic < 12; tonic++) for (const beatsPerBar of [3, 4]) {
      const key = { tonic, mode }
      const score = parse(toAlphaTex(notes([[60, 1], [62, 4], [64, 1]]), { title: '', key, tempo: 100, beatsPerBar }))
      expect(Number(score.tracks[0].staves[0].bars[0].keySignature)).toBe(signatureOf(key))
      expect(score.masterBars[0].timeSignatureNumerator).toBe(beatsPerBar)
    }
  })

  test('an empty tune is still a page', () => {
    expect(parse(toAlphaTex([], { title: 'x', key: C, tempo: 100, beatsPerBar: 4 })).masterBars.length).toBe(1)
  })
})

test('time and place convert both ways, and carry on past the ends', () => {
  const beats = [{ time: 1, tick: 0 }, { time: 2, tick: 960 }, { time: 4, tick: 1920 }]
  for (const time of [0, 1, 1.5, 3, 4, 6]) expect(timeAt(beats, 60, tickAt(beats, 60, time))).toBeCloseTo(time)
  expect(tickAt(beats, 60, 3)).toBe(1440)
  expect(tickAt([], 60, 2)).toBe(960)
})
