import { describe, expect, test } from 'vitest'
import { findHits, type Hit } from '../src/core/dsp/hits'
import { renderKit, strokesHeard } from '../src/core/dsp/kit'
import { differences } from '../src/core/compare'
import { PPQ, SIXTEENTH, type DrumHit, type Edits } from '../src/core/model'
import { kindsOf, readBeat, rename, soundsFor, toggleHit, type BeatReading } from '../src/core/music/drums'
import { heardAt } from '../src/core/music/grid'
import { timeAt } from '../src/core/music/rhythm'
import { listen, strokesOf } from '../src/core/transcribe'
import { AS_NEEDED, layOut, newPiece, traitsOf } from '../src/core/trial'
import { beatbox, GROOVES, WALTZ, type Beating } from './support/beat'

const RATE = 48000
const hear = (bar: string, how: Partial<Beating> = {}) => findHits(beatbox({ bar, bars: 4, tempo: 95, ...how }).samples, RATE)
/** The page as it was written down in the first place: a letter for each sixteenth, bar by bar. */
function page(r: BeatReading, beatsPerBar = 4): string[] {
  const bar = beatsPerBar * 4
  return Array.from({ length: r.end / (bar * SIXTEENTH) }, (_, b) =>
    Array.from({ length: bar }, (_, s) => r.hits.filter((h) => h.tick === (b * bar + s) * SIXTEENTH).map((h) => h.drum[0]).join('') || '.').join(''))
}
const drumOf = (hits: Hit[], edits: Edits = {}) => readBeat(hits, edits)!

describe('a beat from sound', () => {
  for (const by of ['mouth', 'table'] as const) {
    test(`made with a ${by}: each groove comes back as it was played`, () => {
      for (const [name, bar] of Object.entries(GROOVES)) expect([name, page(drumOf(hear(bar, { by })))]).toEqual([name, Array(4).fill(bar)])
    })
  }
  test('in three', () => {
    expect(page(drumOf(hear(WALTZ), { beatsPerBar: 3 }), 3)).toEqual(Array(4).fill(WALTZ))
  })
  test('in a noisy room, and with hats far quieter than the rest', () => {
    for (const how of [{ noise: 0.01 }, { hats: 0.25 }]) expect(page(drumOf(hear(GROOVES.rock, how)))).toEqual(Array(4).fill(GROOVES.rock))
  })

  test('hits are found within a few milliseconds of when they were made', () => {
    const { samples, played } = beatbox({ bar: GROOVES.pushed, bars: 4, tempo: 95, jitter: 0.02 })
    const hits = findHits(samples, RATE)
    expect(hits).toHaveLength(played.length)
    hits.forEach((h, i) => expect(Math.abs(h.time - played[i].time)).toBeLessThan(0.004))
  })

  test('one sound only is one kind, and starts on the one', () => {
    const r = drumOf(hear('k...k...k...k...'))
    expect(r.kinds.map((k) => k.drum)).toEqual(['kick'])
    expect(r.hits[0].tick).toBe(0)
    expect(drumOf(hear('h.h.h.h.h.h.h.h.')).kinds.map((k) => k.drum)).toEqual(['hat'])
  })

  test('a pickup is heard as one, if the rest says so', () => {
    // Starts on the four, with a snare. There is a kick on the one only, so the bar cannot begin anywhere else.
    const { samples } = beatbox({ bar: 's.h.k.h.s.h.h.h.', bars: 4, tempo: 95 })
    expect(drumOf(findHits(samples, RATE)).hits[0]).toMatchObject({ drum: 'snare', tick: 3 * PPQ })
  })

  test('silence, nothing, and too little', () => {
    for (const n of [0, 100, RATE]) expect(readBeat(findHits(new Float32Array(n), RATE))).toBeNull()
    expect(readBeat([])).toBeNull()
    expect(kindsOf([])).toEqual([])
    expect(readBeat(hear('k.......s.......', { bars: 1 }))).toBeNull()
  })

  test('it is quick enough to do at every click', () => {
    const some = hear(GROOVES.rock)
    const many = Array.from({ length: 12 }, (_, i) => some.map((h) => ({ ...h, time: h.time + i * 10.2 }))).flat()
    const before = performance.now()
    readBeat(many)
    expect(performance.now() - before).toBeLessThan(1000)
  })
})

describe('what the user says about it', () => {
  const hits = hear(GROOVES.rock)
  const plain = drumOf(hits)

  test('a sound can be another drum, or left out, and the bar lines stay', () => {
    const r = drumOf(hits, { sounds: ['snare', 'kick', null] })
    expect(page(r)[0]).toBe('s...k...s...k...')
    expect(r.beats).toEqual(plain.beats)
  })

  test('fewer or more sounds can be told apart', () => {
    expect(soundsFor(hits, 2)).toHaveLength(2)
    expect(drumOf(hits, { sounds: soundsFor(hits, 2) }).kinds).toHaveLength(2)
    const four = drumOf(hits, { sounds: soundsFor(hits, 4) })
    expect(four.kinds).toHaveLength(4)
    expect(four.kinds.flatMap((k) => k.hits)).toHaveLength(hits.length)
    expect(soundsFor(hits.slice(0, 2), 4)).toHaveLength(2)
  })

  const chart = (r: BeatReading, change: (h: DrumHit[]) => DrumHit[]): Edits => ({ drums: { hits: change(r.hits), beats: r.beats, tempo: r.tempo } })

  test('strokes go in and come out, and nothing given is changed', () => {
    const was = structuredClone(plain.hits)
    const more = toggleHit(plain.hits, SIXTEENTH, 'kick')
    expect(more).toHaveLength(plain.hits.length + 1)
    expect(more[1]).toMatchObject({ tick: SIXTEENTH, drum: 'kick' })
    expect(toggleHit(more, SIXTEENTH, 'kick')).toEqual(plain.hits)
    expect(plain.hits).toEqual(was)
  })

  test('a changed beat follows the music to another reading, and comes back whole', () => {
    const edits = chart(plain, (h) => toggleHit(h, SIXTEENTH, 'kick'))
    expect(page(drumOf(hits, edits))[0]).toBe('kkh.s.h.k.h.s.h.')
    const double = drumOf(hits, { ...edits, tempo: plain.tempo * 2 })
    expect(page(double).slice(0, 2)).toEqual(['k.k.h...s...h...', 'k...h...s...h...'])
    const later = drumOf(hits, { ...edits, barShift: 1 })
    expect(page(later)[0]).toBe('....kkh.s.h.k.h.')
    expect(page(drumOf(hits, { ...edits, barShift: 0 }))[0]).toBe('kkh.s.h.k.h.s.h.')
  })

  test('one put in before the first is not lost when the bar line moves past it', () => {
    const late = drumOf(hits, { barShift: 1 })
    const edits = chart(late, (h) => toggleHit(h, 0, 'snare'))
    const back = drumOf(hits, edits)
    expect(back.hits).toHaveLength(plain.hits.length + 1)
    expect(page(back)[0]).toBe('............s...')
    expect(page(back)[1]).toBe(GROOVES.rock)
    // The beat map moved with it, so it all still falls where it was played.
    expect(timeAt(back.beats, back.tempo, back.hits[1].tick)).toBeCloseTo(hits[0].time)
  })

  test('renaming a sound renames it in a beat changed by hand, and keeps the changes', () => {
    const edits = chart(plain, (h) => toggleHit(toggleHit(h, SIXTEENTH, 'kick'), 4 * SIXTEENTH, 'snare'))
    const next = { ...edits, ...rename(hits, edits, ['kick', 'hat', 'snare']) }
    // The snare that was taken out stays out, and the kick that was put in is not one that was heard.
    expect(page(drumOf(hits, next))[0]).toBe('kks...s.k.s.h.s.')
    expect(rename(hits, {}, ['kick'])).toEqual({ sounds: ['kick'] })
    const gone = { ...edits, ...rename(hits, edits, ['kick', 'snare', null]) }
    expect(page(drumOf(hits, gone))[0]).toBe('kk......k...s...')
    expect(page(drumOf(hits, { ...gone, ...rename(hits, gone, ['kick', 'snare', 'hat']) }))[1]).toBe(GROOVES.rock)
  })

  test('two versions say how their drums differ', () => {
    const a: Edits = chart(plain, (h) => toggleHit(h, SIXTEENTH, 'kick'))
    const b: Edits = { ...chart(plain, (h) => toggleHit(h, SIXTEENTH, 'snare')), asDrums: true }
    expect(differences('beat', a, b, null).map((d) => d.what)).toEqual(['With others', 'Drums'])
    expect(differences('beat', a, {}, null)).toEqual([{ what: 'Drums', is: [`${plain.hits.length + 1} strokes, changed`, 'As heard'] }])
  })
})

describe('played by a kit', () => {
  const heard = listen(beatbox({ bar: GROOVES.rock, bars: 4, tempo: 95 }).samples, RATE)

  test('each stroke starts where it should, and is heard there', () => {
    const strokes = strokesOf('beat', { asDrums: true }, heard)!
    expect(strokes.map((s) => s.at)).toEqual(heard.hits.map((h) => expect.closeTo(h.time, 6)))
    const samples = renderKit(strokes, 44100)
    expect(samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(1)
    const again = findHits(samples, 44100)
    // All but one at least: its hats are quiet, and the ear is not made for it.
    expect(again.length).toBeGreaterThanOrEqual(strokes.length - 1)
    for (const h of again) expect(Math.min(...strokes.map((s) => Math.abs(s.at - h.time)))).toBeLessThan(0.005)
  })

  test('only a beat that is to be heard so, with something in it', () => {
    expect(strokesOf('beat', {}, heard)).toBeNull()
    expect(strokesOf('chords', { asDrums: true }, heard)).toBeNull()
    expect(strokesOf('beat', { asDrums: true, sounds: [null, null, null] }, heard)).toBeNull()
    expect(renderKit([], 44100)).toHaveLength(0)
  })

  test('pulled to the beat it is straight, and faster it is closer together', () => {
    const edits: Edits = { asDrums: true, grid: 1 }
    const { warp, tempo } = traitsOf('beat', edits, heard)
    const { strokes, before } = strokesHeard(strokesOf('beat', edits, heard)!, warp, 2)
    expect(before).toBe(0)
    const eighth = 30 / tempo! / 2
    strokes.slice(1).forEach((s, i) => expect(Math.abs(s.at - strokes[i].at - eighth)).toBeLessThan(0.005))
  })

  test('one put in before the recording begins is still heard', () => {
    const { strokes, before } = strokesHeard([{ at: -0.5, drum: 'kick', level: 1 }, { at: 0.5, drum: 'snare', level: 1 }], [], 2)
    expect(before).toBe(0.25)
    expect(strokes.map((s) => s.at)).toEqual([0, 0.5])
  })

  test('in a trial it goes round under another, fitted to its beat', () => {
    const other = listen(beatbox({ bar: 'k...s...k...s...', bars: 8, tempo: 120, seed: 4, by: 'table' }).samples, RATE)
    const edits: Edits = { asDrums: true }
    const traits = new Map([['a', traitsOf('beat', {}, other)], ['b', traitsOf('beat', edits, heard)]])
    const pieces = [newPiece('a', 'a', true), { ...newPiece('b', 'b', true), over: true, times: AS_NEEDED }]
    const [a, b] = layOut({ pieces, leadId: null }, traits)
    expect([a.follows, b.follows, b.passes.length]).toEqual([false, true, 2])
    const strokes = b.passes.flatMap((zero, i) => {
      const { strokes, before } = strokesHeard(strokesOf('beat', edits, heard)!, b.warps[i], b.shift.rate)
      return strokes.map((s) => s.at + zero - before)
    })
    // Each kick and snare of the kit falls on one that was played.
    for (const { time } of other.hits) expect(Math.min(...strokes.map((s) => Math.abs(s - (a.passes[0] + heardAt(a.warps[0], time)))))).toBeLessThan(0.012)
  })

  test('a beat with strokes added to it is as long as they make it', () => {
    const r = readBeat(heard.hits)!
    const edits: Edits = { asDrums: true, drums: { hits: toggleHit(r.hits, r.end - SIXTEENTH, 'kick'), beats: r.beats, tempo: r.tempo } }
    expect(traitsOf('beat', edits, heard).to).toBeGreaterThan(timeAt(r.beats, r.tempo, r.end - SIXTEENTH))
    expect(traitsOf('beat', {}, heard).warp).toEqual([])
  })
})
