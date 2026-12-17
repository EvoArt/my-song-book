import { describe, expect, test } from 'vitest'
import { roughly } from '../src/core/dsp/strum'
import { PPQ, type Quality } from '../src/core/model'
import { likely, readStrum, type StrumReading } from '../src/core/music/chart'
import { chordName } from '../src/core/music/chords'
import { addChord, placeChords } from '../src/core/music/harmony'
import { keyName } from '../src/core/music/key'
import { strummed } from '../src/core/music/shapes'
import { CAMPFIRE, strum, type Strumming } from './support/strum'

const RATE = 48000
const SONGS: Record<string, Strumming['chords']> = {
  'G major': [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']],
  'A minor': [[9, 'minor'], [5, 'major'], [0, 'major'], [4, 'major']],
  'E major': [[4, 'major'], [9, 'major'], [11, 'major'], [4, 'major']],
}
const hear = (chords: Strumming['chords'], how: Partial<Strumming> = {}) => roughly(strum({ chords, tempo: 100, pattern: CAMPFIRE, ...how }), RATE)
const names = (r: StrumReading) => r.chords.map((c) => `${c.tick / PPQ}:${chordName(c, r.keys[0].key)}`)

describe('the chords of a strum', () => {
  for (const [key, chords] of Object.entries(SONGS)) {
    test(`${key}: each on its bar, and the key with them`, () => {
      const r = readStrum(hear([...chords, ...chords]))!
      expect(keyName(r.keys[0].key)).toBe(key)
      // Where one bar has the chord of the bar before, there is no change to write.
      const bars = [...chords, ...chords].map(([root, quality], bar) => ({ tick: bar * 4 * PPQ, root, quality }))
      expect(r.chords).toEqual(bars.filter((c, i) => c.root !== bars[i - 1]?.root || c.quality !== bars[i - 1].quality))
    })
  }

  test('barred, and above a capo, six strings at a time', () => {
    const chords = SONGS['G major']
    for (const capo of [0, 3]) {
      const held = (root: number, quality: Quality) => strummed({ root: (root + 1) % 12, quality }, capo)
      expect(names(readStrum(hear([...chords, ...chords], { held }))!).map((n) => n.split(':')[1])).toEqual(['A♭', 'Fm', 'D♭', 'E♭', 'A♭', 'Fm', 'D♭', 'E♭'])
    }
  })

  test('a chord from outside the key is kept', () => {
    const r = readStrum(hear([[0, 'major'], [4, 'major'], [5, 'major'], [7, 'major'], [0, 'major'], [4, 'major'], [5, 'major'], [0, 'major']]))!
    expect(keyName(r.keys[0].key)).toBe('C major')
    expect(names(r)).toContain('4:E')
  })

  test('told it is in another key, it still hears the same roots', () => {
    const rough = hear([...SONGS['G major'], ...SONGS['G major']])
    const mine = readStrum(rough, { key: { tonic: 4, mode: 'minor' } })!
    expect(mine.chords.map((c) => c.root)).toEqual([7, 4, 0, 2, 7, 4, 0, 2])
  })
})

describe('how a strum is read', () => {
  const chords = SONGS['G major']
  const rough = hear([...chords, ...chords])

  test('half the speed has half the beats, and the same chords', () => {
    const [plain, half] = [readStrum(rough)!, readStrum(rough, { tempo: readStrum(rough)!.tempo / 2 })!]
    expect(half.tempo / plain.tempo).toBeCloseTo(0.5, 1)
    expect(half.chords.map((c) => [c.root, 2 * c.tick])).toEqual(plain.chords.map((c) => [c.root, c.tick]))
  })

  test('the bar line moves either way, and nothing goes before the first bar', () => {
    for (const [barShift, first] of [[1, 1], [-1, 3], [4, 0]]) {
      expect(readStrum(rough, { barShift })!.chords[0].tick).toBe(first * PPQ)
      expect(readStrum(rough, { barShift })!.beats[0].tick).toBe(first * PPQ)
    }
  })

  test('a chart changed by hand follows the music to a new reading', () => {
    const { chords: heard, beats, tempo } = readStrum(rough)!
    const chart = { chords: heard.with(1, { ...heard[1], root: 9 }), beats, tempo }
    const later = readStrum(rough, { barShift: 1 })!
    expect(placeChords(chart, later).slice(0, 3)).toEqual([{ ...heard[0], tick: PPQ }, { ...heard[1], root: 9, tick: 5 * PPQ }, { ...heard[2], tick: 9 * PPQ }])
  })

  test('what else a chord could be starts with what is heard there, and a new one is put in between', () => {
    const r = readStrum(rough)!
    const { key } = r.keys[0]
    expect(likely(rough, r, r.chords, 1, key)[0]).toEqual({ root: 4, quality: 'minor' })
    // Changed by hand to something wrong, the right one is still the first on the list.
    expect(likely(rough, r, r.chords.with(1, { ...r.chords[1], root: 1 }), 1, key)[0]).toEqual({ root: 4, quality: 'minor' })
    const more = addChord(r.chords, 2 * PPQ, (all, i) => likely(rough, r, all, i, key))
    expect(more.map((c) => c.tick / PPQ).slice(0, 3)).toEqual([0, 2, 4])
    expect(more[1].root === 7 && more[1].quality === 'major').toBe(false)
  })

  test('it is quick enough to do at every click', () => {
    const song = hear(Array.from({ length: 10 }, () => chords).flat(), { tempo: 120 })
    const before = performance.now()
    readStrum(song)
    expect(performance.now() - before).toBeLessThan(1000)
  })
})

describe('takes with few chords in them, or none', () => {
  test('one long stroke is one chord, if it is taken to have a beat at all', () => {
    const r = readStrum(hear([[0, 'major']], { pattern: [0] }))
    expect((r?.chords ?? []).map(({ root, quality }) => ({ root, quality }))).toEqual(r ? [{ root: 0, quality: 'major' }] : [])
  })
  test('silence, nothing at all, and strokes with no pitch', () => {
    expect(readStrum(roughly(new Float32Array(RATE * 2), RATE))).toBeNull()
    expect(readStrum(roughly(new Float32Array(0), RATE))).toBeNull()
    const quiet = readStrum({ from: 0, to: 4, attacks: [0, 1, 2, 3], chroma: new Array(12).fill(0), tuning: 0, ringing: { from: 0, chroma: new Float32Array(0), bass: new Float32Array(0) } })!
    expect(quiet.chords).toEqual([])
    expect(quiet.beats).toHaveLength(4)
  })
})
