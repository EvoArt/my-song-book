import * as alphaTab from '@coderline/alphatab'
import { describe, expect, test } from 'vitest'
import { PPQ, SIXTEENTH, type BeatMark, type Key, type Quality, type Tune, type WrittenChord, type WrittenNote } from '../src/core/model'
import { accompany, chartLines, chordName, TONES, voicing } from '../src/core/music/chords'
import { scaleTempo, shiftBar } from '../src/core/music/correct'
import { alternatives, placeChords, suggestChords, transposeChords } from '../src/core/music/harmony'
import { pc } from '../src/core/music/key'
import { toAlphaTex } from '../src/core/music/score'
import { OPEN_STRINGS } from '../src/core/music/tab'
import { sheetFor } from '../src/core/transcribe'
import { TUNES, type Line } from './support/hum'

const C: Key = { tonic: 0, mode: 'major' }
const written = (line: Line, from = 0): WrittenNote[] => {
  let tick = from * PPQ
  return line.flatMap(([pitch, beats]) => {
    const n = { pitch: pitch!, tick, length: beats * PPQ }
    tick += n.length
    return pitch === null ? [] : [n]
  })
}
const endOf = (notes: WrittenNote[]) => Math.max(...notes.map((n) => n.tick + n.length))
const suggest = (name: string) => {
  const t = TUNES[name]
  const notes = written(t.line)
  const key = { tonic: t.tonic, mode: t.mode }
  return { notes, key, t, ideas: suggestChords(notes, key, t.beatsPerBar) }
}
const QUALITIES = Object.keys(TONES) as Quality[]

describe('chords', () => {
  test('are spelt as a player would write them', () => {
    const name = (root: number, quality: Quality, tonic: number, mode: Key['mode'] = 'major') => chordName({ root, quality }, { tonic, mode })
    expect(name(10, 'major', 0)).toBe('B♭')
    expect(name(6, 'minor', 2)).toBe('F♯m')
    expect(name(8, 'major', 9, 'minor')).toBe('G♯')
    expect(name(4, '7', 9, 'minor')).toBe('E7')
    expect(name(3, 'maj7', 10)).toBe('E♭maj7')
    expect(name(0, 'major', 2)).toBe('C')
  })
  test('every strum has the root in the bass, every note of the chord, and reachable frets', () => {
    const open = [...OPEN_STRINGS].reverse()
    for (let root = 0; root < 12; root++) for (const quality of QUALITIES) {
      const v = voicing({ root, quality })
      expect(pc(v[0])).toBe(root)
      expect(new Set(v.map(pc)), `${root} ${quality}`).toEqual(new Set(TONES[quality].map((t) => pc(root + t))))
      expect(v.length).toBeLessThanOrEqual(6)
      expect([...v].sort((a, b) => a - b)).toEqual(v)
      expect(v.every((p) => open.some((o) => p - o >= 0 && p - o <= 4))).toBe(true)
    }
  })
  test('strums start with the chord, carry on every half bar, and stop with the tune', () => {
    const chords: WrittenChord[] = [{ tick: 0, root: 0, quality: 'major' }, { tick: 3 * PPQ, root: 7, quality: 'major' }]
    const notes = accompany(chords, 6 * PPQ, 4, (t) => t / PPQ - 0.5)
    const starts = [...new Set(notes.map((n) => Math.floor(n.start * 2) / 2))]
    // The first is half a second before the recording starts, so it is played as the recording starts.
    expect(starts).toEqual([0, 1.5, 2.5, 3.5])
    expect(Math.max(...notes.map((n) => n.end))).toBe(5.5)
  })
})

describe('suggestions', () => {
  test('a tune everybody knows gets the chords everybody plays', () => {
    const { ideas, key, notes } = suggest('twinkle')
    expect(chartLines(ideas.find((i) => i.name === 'Fuller')!.chords, key, 4, endOf(notes))).toEqual(['C', 'F C', 'F C', 'G C'])
  })

  test('plain means the usual chords, the adventurous one leaves the key, and no two are alike', () => {
    for (const name of Object.keys(TUNES)) {
      const { ideas, key } = suggest(name)
      expect(ideas.length).toBeGreaterThanOrEqual(3)
      expect(new Set(ideas.map((i) => JSON.stringify(i.chords))).size).toBe(ideas.length)
      for (const c of ideas[0].chords) expect([0, 5, 7, 10]).toContain(pc(c.root - key.tonic))
      for (const { chords } of ideas) {
        expect(chords[0].tick).toBe(0)
        expect(pc(chords[0].root - key.tonic)).toBe(0)
        expect(chords.every((c, i) => c.tick % PPQ === 0 && (!i || c.tick > chords[i - 1].tick))).toBe(true)
      }
    }
  })

  test('do not depend on the key the tune happens to be in', () => {
    const { notes, key, ideas } = suggest('odeToJoy')
    const up = suggestChords(notes.map((n) => ({ ...n, pitch: n.pitch + 5 })), { ...key, tonic: pc(key.tonic + 5) }, 4)
    expect(up.map((s) => s.chords)).toEqual(ideas.map((s) => transposeChords(s.chords, 5)))
  })

  test('notes leading up to the first full bar are left bare', () => {
    const notes = written([[55, 1], [60, 2], [64, 2], [67, 2], [60, 2]], 3)
    for (const { chords } of suggestChords(notes, C, 4)) expect(chords[0].tick).toBe(4 * PPQ)
  })

  test('cope with nothing, one note, and silence in the middle', () => {
    expect(suggestChords([], C, 4)).toEqual([])
    expect(suggestChords(written([[60, 1]]), C, 4).length).toBeGreaterThan(0)
    expect(suggestChords(written([[60, 4], [null, 8], [60, 4]]), C, 3).length).toBeGreaterThan(0)
  })

  test('the other choices for a chord start with one that holds the note, and none is there twice', () => {
    const notes = written([[60, 4], [68, 4]])
    const chords: WrittenChord[] = [{ tick: 0, root: 0, quality: 'major' }, { tick: 4 * PPQ, root: 0, quality: 'major' }]
    for (const mode of ['major', 'minor'] as const) {
      const list = alternatives(notes, chords, 1, { tonic: 0, mode })
      expect(TONES[list[0].quality].map((t) => pc(list[0].root + t))).toContain(8)
      expect(new Set(list.map((c) => chordName(c, { tonic: 0, mode }))).size).toBe(list.length)
    }
  })
})

describe('a chart on the page', () => {
  const beats: BeatMark[] = [{ time: 1, tick: 0 }, { time: 3.1, tick: 4 * PPQ }, { time: 5, tick: 8 * PPQ }]
  const tune: Tune = { notes: written([[60, 4], [67, 4]]), beats, tempo: 120 }
  const chords: WrittenChord[] = [{ tick: 0, root: 0, quality: 'major' }, { tick: 4 * PPQ, root: 7, quality: '7' }]
  const chart = { chords, beats: tune.beats, tempo: tune.tempo }
  const ticks = (t: Tune) => placeChords(chart, t).map((c) => c.tick / PPQ)

  test('stays put until the tune is read another way, and then goes with the music', () => {
    expect(placeChords(chart, tune)).toEqual(chords)
    expect(ticks(scaleTempo(tune, 2)!)).toEqual([0, 8])
    expect(ticks(scaleTempo(tune, 0.5)!)).toEqual([0, 2])
    expect(ticks(shiftBar(tune, 1, 4))).toEqual([1, 5])
  })

  test('is transposed with the tune', () => {
    const sheet = sheetFor({ chords: chart, transpose: 2, key: C }, { ...tune, heard: [], tuning: 0, keys: [{ key: C, score: 1 }] })
    expect(sheet.chords.map((c) => chordName(c, sheet.key))).toEqual(['D', 'A7'])
  })

  test('alphaTab shows each name where its chord starts, and the tune is unchanged', () => {
    const notes = written([[60, 1.5], [62, 0.5], [64, 4], [65, 2]], 1)
    const names: WrittenChord[] = [
      { tick: 0, root: 0, quality: 'major' },
      { tick: 4 * PPQ, root: 10, quality: 'major' },
      { tick: 6 * PPQ, root: 7, quality: 'm7b5' },
    ]
    const tex = toAlphaTex(notes, { title: 'x', key: C, tempo: 100, beatsPerBar: 4, chords: names })
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings())
    const shown: [number, string][] = []
    const read: WrittenNote[] = []
    for (const bar of score.tracks[0].staves[0].bars) for (const beat of bar.voices[0].beats) {
      const tick = (bar.masterBar.start + beat.playbackStart) / 2
      if (beat.chord) shown.push([tick / PPQ, beat.chord.name])
      for (const n of beat.notes) {
        if (n.isTieDestination) read[read.length - 1].length += beat.playbackDuration / 2
        else read.push({ pitch: n.realValue, tick, length: beat.playbackDuration / 2 })
      }
    }
    expect(shown).toEqual([[0, 'C'], [4, 'B♭'], [6, 'Gm7♭5']])
    expect(read.map((n) => n.length % SIXTEENTH)).toEqual(read.map(() => 0))
    expect(read).toEqual(notes)
  })
})
