import * as alphaTab from '@coderline/alphatab'
import { describe, expect, test } from 'vitest'
import { PPQ, type Key, type Quality, type WrittenChord, type WrittenNote } from '../src/core/model'
import { TONES, type Chord } from '../src/core/music/chords'
import { pc } from '../src/core/music/key'
import { toAlphaTex } from '../src/core/music/score'
import { distinct, easiestCapo, HIGHEST_CAPO, shapeFor, strummed } from '../src/core/music/shapes'
import { fingerTune, octaveToFit, OPEN_STRINGS, TOP_FRET } from '../src/core/music/tab'
import { sheetFor } from '../src/core/transcribe'

const C: Key = { tonic: 0, mode: 'major' }
const QUALITIES = Object.keys(TONES) as Quality[]
const ALL: Chord[] = QUALITIES.flatMap((quality) => Array.from({ length: 12 }, (_, root) => ({ root, quality })))
const draw = (root: number, quality: Quality, capo = 0) => shapeFor({ root, quality }, capo).frets.map((f) => f ?? 'x').join(' ')

describe('chord shapes', () => {
  test('are right: the root in the bass, and nothing missing but perhaps the fifth of a seventh', () => {
    for (const chord of ALL) for (let capo = 0; capo <= HIGHEST_CAPO; capo++) {
      const label = `${chord.root} ${chord.quality}, capo ${capo}`
      const sounds = strummed(chord, capo)
      const tones = TONES[chord.quality].map((t) => pc(chord.root + t))
      expect(pc(sounds[0]), label).toBe(chord.root)
      expect(sounds.every((p) => tones.includes(pc(p))), label).toBe(true)
      const missing = tones.filter((t) => !sounds.some((p) => pc(p) === t))
      expect(missing.every((t) => tones.length === 4 && t === tones[2]), label).toBe(true)
      expect(sounds.length, label).toBeGreaterThanOrEqual(4)
    }
  })

  test('can be held: four fingers, four frets, and on the neck', () => {
    for (const chord of ALL) for (let capo = 0; capo <= HIGHEST_CAPO; capo++) {
      const { frets, barre } = shapeFor(chord, capo)
      const pressed = frets.filter((f): f is number => !!f)
      const label = `${chord.root} ${chord.quality}, capo ${capo}: ${frets}`
      expect(Math.max(...pressed) - Math.min(...pressed), label).toBeLessThanOrEqual(3)
      expect(Math.max(...pressed) + capo, label).toBeLessThanOrEqual(TOP_FRET + 1)
      const fingers = barre === null ? pressed.length : 1 + pressed.filter((f) => f > barre).length
      expect(fingers, label).toBeLessThanOrEqual(4)
      // A finger across the neck would stop any open string under it.
      if (barre !== null) expect(frets, label).not.toContain(0)
    }
  })

  test('are the ones everybody learns first', () => {
    expect(draw(0, 'major')).toBe('x 3 2 0 1 0')
    expect(draw(7, 'major')).toBe('3 2 0 0 0 3')
    expect(draw(9, 'minor')).toBe('x 0 2 2 1 0')
    expect(draw(2, '7')).toBe('x x 0 2 1 2')
    expect(draw(5, 'major')).toBe('1 3 3 2 1 1')
    expect(draw(5, 'maj7')).toBe('x x 3 2 1 0')
    expect(draw(11, 'minor')).toBe('x 2 4 4 3 2')
    expect(draw(11, '7')).toBe('x 2 1 2 0 2')
    expect(draw(8, 'major')).toBe('4 6 6 5 4 4')
    expect(draw(6, 'minor')).toBe('2 4 4 2 2 2')
  })
})

describe('a capo', () => {
  test('lets one chord be held as another, and sounds as many frets higher', () => {
    expect(draw(4, 'major', 2)).toBe('x x 0 2 3 2')
    expect(strummed({ root: 4, quality: 'major' }, 2)).toEqual(strummed({ root: 2, quality: 'major' }).map((p) => p + 2))
  })

  test('is offered where it saves a hard shape, and not otherwise', () => {
    const major = (...roots: number[]): Chord[] => roots.map((root) => ({ root, quality: 'major' }))
    expect(easiestCapo(major(7, 0, 2))).toBe(0)
    expect(easiestCapo([])).toBe(0)
    // E♭, A♭ and B♭: one fret up, they are D, G and A.
    expect(easiestCapo(major(3, 8, 10))).toBe(1)
    expect(distinct([...major(0, 5, 0), { root: 0, quality: 'minor' }])).toHaveLength(3)
  })

  test('moves the tab, which stays on the neck above it, and not the notes', () => {
    const pitches = [64, 66, 68, 71]
    const plain = fingerTune(pitches)
    const above = fingerTune(pitches, 4)
    above.forEach((f, i) => expect(OPEN_STRINGS[f!.string - 1] + f!.fret + 4).toBe(pitches[i]))
    expect(above).not.toEqual(plain)
    expect(above[0]).toEqual({ string: 2, fret: 1 })
    expect(fingerTune([40], 2)[0]).toBeNull()
    expect(fingerTune([64 + TOP_FRET], 2)[0]).toEqual({ string: 1, fret: TOP_FRET - 2 })
    expect(octaveToFit([41, 50], 2)).toBe(1)
    expect(octaveToFit([42, 50], 2)).toBe(0)
  })

  test('changes neither the key, the chords nor the notes of a sheet', () => {
    const tune = { notes: [{ tick: 0, length: PPQ, pitch: 63 }], beats: [{ time: 0, tick: 0 }], tempo: 100 }
    const t = { ...tune, heard: [], tuning: 0, keys: [{ key: { tonic: 3, mode: 'major' as const }, score: 1 }] }
    const chords = { chords: [{ tick: 0, root: 3, quality: 'major' as const }], beats: tune.beats, tempo: 100 }
    expect(sheetFor({ chords, capo: 1 }, t)).toEqual(sheetFor({ chords }, t))
  })

  test('alphaTab reads the same notes from tab counted above it, and both names', () => {
    const notes: WrittenNote[] = [64, 66, 68, 71].map((pitch, i) => ({ pitch, tick: i * PPQ, length: PPQ }))
    const chords: WrittenChord[] = [{ tick: 0, root: 4, quality: 'major' }]
    const tex = toAlphaTex(notes, { title: 'x', key: { ...C, tonic: 4 }, tempo: 100, beatsPerBar: 4, chords, capo: 2 })
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, new alphaTab.Settings())
    const staff = score.tracks[0].staves[0]
    const beats = staff.bars[0].voices[0].beats
    expect(staff.capo).toBe(2)
    expect(beats.map((b) => b.notes[0].realValue)).toEqual(notes.map((n) => n.pitch))
    expect(beats[0].chord!.name).toBe('E (D)')
  })
})
