import { describe, expect, test } from 'vitest'
import { differences } from '../src/core/compare'
import { writtenOf } from '../src/core/export'
import { PPQ, SIXTEENTH, type DrumHit, type Edits } from '../src/core/model'
import { copyBar } from '../src/core/music/drums'
import { grooveFor, stylesFor, type Onset } from '../src/core/music/groove'
import { backingOf, listen, strokesUnder, type Listening } from '../src/core/transcribe'
import { heardAt } from '../src/core/music/grid'
import { traitsOf } from '../src/core/trial'
import { HUMAN, perform, TUNES, type Line } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const RATE = 48000
const BAR = 4 * PPQ
/** Onsets on every beat, all alike. */
const even = (bars: number, beatsPerBar = 4): Onset[] => Array.from({ length: bars * beatsPerBar }, (_, i) => ({ tick: i * PPQ, weight: 0.5 }))
/** A letter for each sixteenth of a drum, bar by bar. */
function lines(hits: DrumHit[], drum: DrumHit['drum'], bars: number, beatsPerBar = 4): string[] {
  const slots = beatsPerBar * 4
  return Array.from({ length: bars }, (_, b) =>
    Array.from({ length: slots }, (_, s) => (hits.some((h) => h.drum === drum && h.tick === (b * slots + s) * SIXTEENTH) ? 'x' : '.')).join(''))
}

describe('drums made up for some music', () => {
  test('a straight beat is the pattern in every bar the music lasts', () => {
    const hits = grooveFor({ onsets: even(4), beatsPerBar: 4, end: 4 * BAR }, 'straight')
    expect(lines(hits, 'kick', 4)).toEqual(Array(4).fill('x.......x.......'))
    expect(lines(hits, 'snare', 4)).toEqual(Array(4).fill('....x.......x...'))
    expect(lines(hits, 'hat', 4)).toEqual(Array(4).fill('x.x.x.x.x.x.x.x.'))
    expect(hits.at(-1)!.tick).toBeLessThan(4 * BAR)
  })

  test('the styles there are depend on the bar, and one for another bar falls back to one for this', () => {
    expect(stylesFor(4)).toEqual(['straight', 'half', 'floor', 'busy', 'light'])
    expect(stylesFor(3)).toEqual(['waltz', 'steady'])
    const hits = grooveFor({ onsets: even(2, 3), beatsPerBar: 3, end: 6 * PPQ }, 'straight')
    expect(lines(hits, 'kick', 2, 3)).toEqual(Array(2).fill('x...........'))
    expect(lines(hits, 'snare', 2, 3)).toEqual(Array(2).fill('....x...x...'))
  })

  test('an upbeat is left alone: the drums come in on the first bar line', () => {
    const onsets = [{ tick: 3 * PPQ, weight: 0.5 }, ...even(2).map((o) => ({ ...o, tick: o.tick + BAR }))]
    const hits = grooveFor({ onsets, beatsPerBar: 4, end: 3 * BAR }, 'straight')
    expect(hits[0].tick).toBe(BAR)
    // A note sung a little early is still on the one.
    expect(grooveFor({ onsets: [{ tick: BAR - 40, weight: 0.5 }, ...even(1).map((o) => ({ ...o, tick: o.tick + BAR }))], beatsPerBar: 4, end: 2 * BAR }, 'straight')[0].tick).toBe(BAR)
  })

  test('a kick goes where the music leans hardest off the beat, but not where the snare is', () => {
    const onsets = [...even(2), { tick: 2.5 * PPQ, weight: 1 }, { tick: 1.5 * PPQ, weight: 0.3 }, { tick: BAR + PPQ, weight: 1 }]
    const hits = grooveFor({ onsets, beatsPerBar: 4, end: 2 * BAR }, 'straight')
    expect(lines(hits, 'kick', 2)).toEqual(['x.......x.x.....', 'x.......x.......'])
    // Four on the floor keeps to its own.
    expect(lines(grooveFor({ onsets, beatsPerBar: 4, end: 2 * BAR }, 'floor'), 'kick', 2)).toEqual(Array(2).fill('x...x...x...x...'))
  })

  test('a fill at the end of every fourth bar, only where the music stops for breath', () => {
    const quiet = even(8).filter((o) => o.tick !== 3 * BAR + 3 * PPQ)
    const hits = grooveFor({ onsets: quiet, beatsPerBar: 4, end: 8 * BAR }, 'straight')
    expect(lines(hits, 'snare', 8)[3]).toBe('....x.......xxxx')
    expect(lines(hits, 'hat', 8)[3]).toBe('x.x.x.x.x.x.....')
    // Sung through, there is none.
    expect(lines(grooveFor({ onsets: even(8), beatsPerBar: 4, end: 8 * BAR }, 'straight'), 'snare', 8)[3]).toBe('....x.......x...')
  })

  test('quieter where the music is quieter', () => {
    const onsets = even(2).map((o) => ({ ...o, weight: o.tick < BAR ? 1 : 0.3 }))
    const hits = grooveFor({ onsets, beatsPerBar: 4, end: 2 * BAR }, 'straight')
    const level = (b: number) => hits.find((h) => h.drum === 'snare' && h.tick === b * BAR + PPQ)!.level
    expect(level(1)).toBeLessThan(level(0) * 0.8)
  })

  test('a bar copied over the bars after it, the ones before left alone', () => {
    const hits: DrumHit[] = [
      { tick: 0, drum: 'kick', level: 1 }, { tick: BAR, drum: 'snare', level: 0.5 }, { tick: BAR + 3 * SIXTEENTH, drum: 'hat', level: 0.8 },
      { tick: 2 * BAR, drum: 'kick', level: 1 }, { tick: 3 * BAR + PPQ, drum: 'kick', level: 1 },
    ]
    const copied = copyBar(hits, 1, 4, 4 * BAR)
    expect(copied).toEqual([
      hits[0], hits[1], hits[2],
      { tick: 2 * BAR, drum: 'snare', level: 0.5 }, { tick: 2 * BAR + 3 * SIXTEENTH, drum: 'hat', level: 0.8 },
      { tick: 3 * BAR, drum: 'snare', level: 0.5 }, { tick: 3 * BAR + 3 * SIXTEENTH, drum: 'hat', level: 0.8 },
    ])
  })
})

/** When each beat of a synthetic hum was meant to be sung, as `perform` works it out. */
function beatTimes(line: Line, tempo: number, drift: number, lead = 0.4): (beat: number) => number {
  const beats = line.reduce((s, [, b]) => s + b, 0)
  const starts: { beat: number; time: number; tempo: number }[] = []
  let [done, time] = [0, lead]
  for (const [, b] of line) {
    const now = tempo * (1 + drift * (done / beats))
    starts.push({ beat: done, time, tempo: now })
    time += (b * 60) / now
    done += b
  }
  return (beat) => {
    const s = starts.findLast((x) => x.beat <= beat) ?? starts[0]
    return s.time + ((beat - s.beat) * 60) / s.tempo
  }
}

const rms = (xs: number[]) => Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length)

describe('drums that follow a take', () => {
  const tunes = Object.entries(TUNES).filter(([, t]) => t.beatsPerBar === 4).map(([name, t]) => {
    const listening = listen(perform(t.line, { ...HUMAN, tempo: 100 }), RATE)
    return { name, line: t.line, listening, when: beatTimes(t.line, 100, HUMAN.drift!) }
  })

  test('every stroke under a hum that speeds up lands on one of its beats', () => {
    for (const { name, listening, when } of tunes) {
      const strokes = strokesUnder('tune', { backing: { style: 'straight' } }, listening)!
      expect(strokes.length, name).toBeGreaterThan(16)
      // Strokes on the beat, not between: each against the nearest beat the singer meant.
      const backing = backingOf('tune', { backing: { style: 'straight' } }, listening)!
      const onBeats = strokes.filter((_, i) => backing.hits[i].tick % PPQ === 0)
      const total = Math.ceil(TUNES[name].line.reduce((s, [, b]) => s + b, 0))
      const off = onBeats.map((s) => Math.min(...Array.from({ length: total + 1 }, (_, b) => Math.abs(s.at - when(b)))))
      expect(rms(off), name).toBeLessThan(0.03)
      // The gaps shrink as it speeds up.
      const kicks = strokes.filter((s, i) => s.drum === 'kick' && backing.hits[i].tick % BAR === 0)
      const gaps = kicks.slice(1).map((k, i) => k.at - kicks[i].at)
      expect(gaps.at(-1)!, name).toBeLessThan(gaps[0])
    }
  })

  test('under a strum that drifts, the kick is on the one of every bar it plays', () => {
    const [tempo, drift, lead] = [96, 0.06, 0.5]
    const chords: [number, 'major'][] = [[0, 'major'], [5, 'major'], [7, 'major'], [0, 'major'], [9, 'major'], [5, 'major']]
    const listening = listen(strum({ chords, tempo, pattern: CAMPFIRE, drift, lead }), RATE)
    const beats = chords.length * 4
    const timeOf = (b: number) => lead + (60 / tempo) * (b - (drift * b * b) / (2 * beats))
    const edits: Edits = { backing: { style: 'straight' } }
    const backing = backingOf('chords', edits, listening)!
    const strokes = strokesUnder('chords', edits, listening)!
    const ones = strokes.filter((s, i) => s.drum === 'kick' && backing.hits[i].tick % BAR === 0)
    expect(ones).toHaveLength(chords.length)
    ones.forEach((s, bar) => expect(Math.abs(s.at - timeOf(bar * 4))).toBeLessThan(0.025))
  })

  test('read at double speed, the drums stay at the same moments until a style is chosen again', () => {
    const { listening } = tunes[0]
    const made = backingOf('tune', { backing: { style: 'light' } }, listening)!
    const kept: Edits = { backing: { style: 'light', drums: { hits: made.hits, beats: made.beats, tempo: made.tempo } } }
    const at = (e: Edits) => strokesUnder('tune', e, listening)!.map((s) => s.at)
    const doubled = at({ ...kept, tempo: made.tempo * 2 })
    at(kept).forEach((t, i) => expect(Math.abs(t - doubled[i])).toBeLessThan(0.02))
  })

  test('none unless asked for, and none for a beat, which has drums of its own', () => {
    const { listening } = tunes[0]
    expect(backingOf('tune', {}, listening)).toBeNull()
    expect(backingOf('beat', { backing: { style: 'straight' } }, listening)).toBeNull()
  })

  test('they go into the MIDI file, and two versions say how their drums differ', () => {
    const { listening } = tunes[0]
    expect(writtenOf('tune', {}, listening)!.drums).toEqual([])
    const written = writtenOf('tune', { backing: { style: 'busy' } }, listening)!
    expect(written.drums.length).toBeGreaterThan(40)
    expect(differences('tune', {}, { backing: { style: 'busy' } }, null)).toContainEqual({ what: 'Drums with it', is: ['None', 'Busy'] })
  })

  test('pulled to the beat, the strokes are as steady as the take', () => {
    const { listening } = tunes[0]
    const edits: Edits = { backing: { style: 'straight' }, grid: 1 }
    const { warp, tempo } = traitsOf('tune', edits, listening as Listening)
    const backing = backingOf('tune', edits, listening)!
    const heard = strokesUnder('tune', edits, listening)!.flatMap((s, i) => (backing.hits[i].tick % PPQ === 0 && backing.hits[i].drum === 'hat' ? [{ at: heardAt(warp, s.at), tick: backing.hits[i].tick }] : []))
    expect(heard.length).toBeGreaterThan(8)
    const off = heard.map((h) => h.at - heard[0].at - ((h.tick - heard[0].tick) / PPQ) * (60 / tempo!))
    expect(rms(off)).toBeLessThan(0.01)
  })
})
