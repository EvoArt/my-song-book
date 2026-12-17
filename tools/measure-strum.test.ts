/**
 * The ear for strums and their chords, against sam on a real guitar: a stem of a commercial recording, which stays where it
 * is, the beats sam found in the whole mix, its key, C, and its chords. In the verses sam was told which chords come in which
 * order, and found where. Elsewhere it worked them out. Another program's opinion, so this is agreement and not accuracy.
 * Needs ffmpeg. `npm run measure:strum`. SAM says where sam is, if not beside this folder.
 */
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'vitest'
import { roughly } from '../src/core/dsp/strum'
import { readStrum } from '../src/core/music/chart'
import { chordName } from '../src/core/music/chords'
import { keyName, pc } from '../src/core/music/key'
import { timeAt } from '../src/core/music/rhythm'
import { strummed } from '../src/core/music/shapes'
import type { Quality } from '../src/core/model'
import { traitsOf } from '../src/core/trial'
import { CAMPFIRE, strum, type Strumming } from '../test/support/strum'
import { realGuitar, SAM } from './sam.mjs'

const read = (x: Float32Array, rate: number) => traitsOf('chords', {}, { heard: [], tuning: 0, rough: roughly(x, rate), hits: [] })

test('synthetic strums: how often key, tempo and bar come back right', () => {
  const songs: [string, Strumming['chords']][] = [
    ['G major', [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']]],
    ['A minor', [[9, 'minor'], [5, 'major'], [4, 'major'], [9, 'minor']]],
    ['E major', [[4, 'major'], [9, 'major'], [11, '7'], [4, 'major']]],
    ['F major', [[5, 'major'], [10, 'major'], [0, '7'], [5, 'major']]],
  ]
  let [n, keys, tempos, octaves] = [0, 0, 0, 0]
  for (const pattern of [CAMPFIRE, [0, 1, 2, 3], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5], [0, 2]]) {
    for (const tempo of [75, 100, 130]) {
      songs.forEach(([name, chords], seed) => {
        const t = read(strum({ chords: [...chords, ...chords], tempo, pattern, seed }), 48000)
        const off = Math.log2((t.tempo ?? 1) / tempo)
        n++
        if (t.key && keyName(t.key) === name) keys++
        if (Math.abs(off) < 0.06) tempos++
        else if (Math.abs(off - Math.round(off)) < 0.06) octaves++
      })
    }
  }
  console.log(`${n} synthetic strums: key ${keys}, tempo ${tempos}, and ${octaves} more at half or double`)
}, 600000)

test.skipIf(!existsSync(new URL('analysis/timeline.json', SAM)))('a real guitar', () => {
  const { samples, sampleRate } = realGuitar()
  const beats: number[] = JSON.parse(readFileSync(new URL('analysis/timeline.json', SAM), 'utf8')).beats
  const LENGTH = 12
  let [n, close, octave] = [0, 0, 0]
  const keys: Record<string, number> = {}
  for (let at = 10; at + LENGTH < 200; at += LENGTH) {
    const t = read(samples.slice(at * sampleRate, (at + LENGTH) * sampleRate), sampleRate)
    const theirs = beats.filter((b) => b > at && b < at + LENGTH)
    const off = Math.log2((t.tempo! * (theirs[theirs.length - 1] - theirs[0])) / (60 * (theirs.length - 1)))
    n++
    if (Math.abs(off) < 0.04) close++
    else if (Math.abs(off - Math.round(off)) < 0.04) octave++
    const key = t.key ? keyName(t.key) : 'none'
    keys[key] = (keys[key] ?? 0) + 1
  }
  console.log(`${n} stretches of ${LENGTH} s of a real guitar: tempo within 3% of sam's ${close}, at half or double ${octave}. Keys: ${JSON.stringify(keys)}, sam says C major`)
}, 600000)

const minor = (q: Quality) => q === 'minor' || q === 'm7'

test('synthetic strums: how often each beat gets the right chord', () => {
  const songs: Strumming['chords'][] = [
    [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']],
    [[9, 'minor'], [5, 'major'], [4, 'major'], [9, 'minor']],
    [[4, 'major'], [9, 'major'], [11, '7'], [4, 'major']],
    [[2, 'major'], [7, 'maj7'], [4, 'm7'], [9, '7']],
    [[0, 'major'], [9, 'minor'], [2, 'minor'], [7, '7']],
    [[7, 'major'], [0, 'major'], [0, 'minor'], [7, 'major']],
    [[10, 'major'], [7, 'minor'], [3, 'major'], [5, 'major']],
  ]
  const ways: [string, Strumming['held']][] = [
    ['near the nut', undefined],
    ['shapes people play', (root, quality) => strummed({ root, quality })],
    ['with a capo on 3', (root, quality) => strummed({ root, quality }, 3)],
  ]
  for (const [way, held] of ways) {
    let [n, exact, close] = [0, 0, 0]
    for (const pattern of [CAMPFIRE, [0, 1, 2, 3], [0, 2]]) for (const tempo of [80, 120]) songs.forEach((song, seed) => {
      const chords = [...song, ...song]
      // Told the tempo, as a chart at half or double speed is not wrong, only counted differently.
      const r = readStrum(roughly(strum({ chords, tempo, pattern, seed, ...(held && { held }) }), 48000), { tempo })
      chords.forEach(([root, quality], bar) => {
        for (let beat = 0; beat < 4; beat++) {
          const c = r?.chords.findLast((c) => c.tick <= (bar * 4 + beat) * 480)
          n++
          if (c?.root !== root) continue
          if (c.quality === quality) exact++
          if (minor(c.quality) === minor(quality)) close++
        }
      })
    })
    console.log(`${way}: ${((100 * exact) / n).toFixed(0)}% of ${n} beats have the right chord, ${((100 * close) / n).toFixed(0)}% leaving out sevenths`)
  }
}, 600000)

test.skipIf(!existsSync(new URL('analysis/timeline.json', SAM)))('the chords of a real guitar', () => {
  const { samples, sampleRate } = realGuitar()
  const sections: { chords: { t: number; name: string }[] }[] = JSON.parse(readFileSync(new URL('analysis/timeline.json', SAM), 'utf8')).sections
  const theirs = sections.flatMap((s) => s.chords)
  const C = { tonic: 0, mode: 'major' } as const
  const LENGTH = 20
  let [n, same] = [0, 0]
  const keys: Record<string, number> = {}
  const mixed: Record<string, number> = {}
  for (let at = 10; at + LENGTH <= 210; at += LENGTH) {
    const r = readStrum(roughly(samples.slice(at * sampleRate, (at + LENGTH) * sampleRate), sampleRate))!
    const key = keyName(r.keys[0].key)
    keys[key] = (keys[key] ?? 0) + 1
    const ours = r.chords.map((c) => ({ ...c, time: at + timeAt(r.beats, r.tempo, c.tick) }))
    for (let t = at + 1; t < at + LENGTH - 1; t += 0.1) {
      // Without the bass notes and the sevenths that only one of the two has names for.
      const wanted = theirs.findLast((c) => c.t <= t)!.name.replace(/\/.*|11/, '')
      const mine = ours.findLast((c) => c.time <= t)
      const got = mine ? chordName({ root: pc(mine.root), quality: minor(mine.quality) ? 'minor' : 'major' }, C) : 'nothing'
      n++
      if (got === wanted) same++
      else mixed[`${wanted} as ${got}`] = (mixed[`${wanted} as ${got}`] ?? 0) + 1
    }
  }
  const worst = Object.entries(mixed).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([what, k]) => `${what} ${(k / 10).toFixed(0)} s`)
  console.log(`a real guitar, ${n / 10} s: the same chord as sam ${((100 * same) / n).toFixed(0)}% of the time. Most often otherwise: ${worst.join(', ')}. Keys: ${JSON.stringify(keys)}`)
}, 600000)
