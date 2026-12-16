/**
 * The rough ear for strums, against sam on a real guitar: a stem of a commercial recording, which stays where it is, the
 * beats sam found in the whole mix, and its key, C. Another program's opinion, so this is agreement and not accuracy.
 * Needs ffmpeg. `npm run measure:strum`. SAM says where sam is, if not beside this folder.
 */
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'vitest'
import { roughly } from '../src/core/dsp/strum'
import { keyName } from '../src/core/music/key'
import { traitsOf } from '../src/core/trial'
import { CAMPFIRE, strum, type Strumming } from '../test/support/strum'
import { realGuitar, SAM } from './sam.mjs'

const read = (x: Float32Array, rate: number) => traitsOf('chords', {}, { heard: [], tuning: 0, rough: roughly(x, rate) })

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
