/**
 * The ear for beats: `npm run measure:beat`.
 *
 * Synthetic mouths and tables, whose every hit is known. Then the drums of a real song, separated by sam, if it is on this
 * machine. Nobody has written down what is played there, so it only shows whether one stretch is read like the next. A kit also
 * plays several drums at once, which a mouth does not.
 */
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'vitest'
import { findHits, type Hit } from '../src/core/dsp/hits'
import { decodeWav, toFloat } from '../src/core/dsp/wav'
import { PPQ, SIXTEENTH } from '../src/core/model'
import { readBeat } from '../src/core/music/drums'
import { beatbox, GROOVES, WALTZ } from '../test/support/beat'
import { SAM } from './sam.mjs'

const percent = (x: number, n: number) => `${((100 * x) / Math.max(1, n)).toFixed(1)}%`

test('synthetic beats', () => {
  for (const [by, hats, noise] of [['mouth', 1, 0.002], ['table', 1, 0.002], ['mouth', 0.3, 0.002], ['table', 0.3, 0.002], ['mouth', 1, 0.01], ['table', 1, 0.01]] as const) {
    let [all, found, extra, drums, late] = [0, 0, 0, 0, [] as number[]]
    const rows: string[] = []
    for (const [name, bar] of Object.entries({ ...GROOVES, waltz: WALTZ })) {
      let [n, speeds, halves, bars, pages] = [0, 0, 0, 0, 0]
      for (const tempo of [75, 95, 120]) for (let seed = 1; seed <= 4; seed++) {
        const beatsPerBar = bar.length / 4
        const { samples, played } = beatbox({ bar, bars: 4, tempo, by, hats, noise, seed })
        const hits = findHits(samples, 48000)
        const near = (t: number): Hit | undefined => hits.find((h) => Math.abs(h.time - t) < 0.03)
        const r = readBeat(hits, { beatsPerBar })
        n++
        all += played.length
        extra += hits.length - played.filter((p) => near(p.time)).length
        for (const p of played) {
          const hit = near(p.time)
          if (!hit) continue
          found++
          late.push(1000 * (hit.time - p.time))
          if (r?.kinds.find((k) => k.hits.includes(hits.indexOf(hit)))?.drum === p.drum) drums++
        }
        const off = Math.log2((r?.tempo ?? 1) / tempo)
        if (Math.abs(off) < 0.06) speeds++
        else if (Math.abs(off - Math.round(off)) < 0.06) halves++
        if (r && Math.abs(off) < 0.06 && r.beats[0].tick === played[0].slot * SIXTEENTH) bars++
        if (r && r.hits.map((h) => `${h.tick / SIXTEENTH}${h.drum}`).join() === played.map((p) => `${p.slot}${p.drum}`).join()) pages++
      }
      rows.push(`  ${name.padEnd(13)} tempo ${speeds}/${n}, at half or double ${halves}, bar line ${bars}, the whole page right ${pages}`)
    }
    late = late.sort((a, b) => a - b)
    const at = (q: number) => late[Math.floor(q * (late.length - 1))].toFixed(1)
    console.log(`${by}${hats < 1 ? ', hats 10 dB quieter' : ''}${noise > 0.002 ? ', in a noisy room' : ''}: ${all} hits, found ${percent(found, all)}, of those the right drum ${percent(drums, found)}, ${extra} that were not there. Found ${at(0.5)} ms late (${at(0.05)} to ${at(0.95)})\n${rows.join('\n')}`)
  }
}, 600000)

const file = new URL('separated/htdemucs_6s/let_it_be/drums.wav', SAM)
test.skipIf(!existsSync(file))('real drums', () => {
  const { pcm, sampleRate } = decodeWav(Uint8Array.from(readFileSync(file)))
  const samples = toFloat(pcm)
  const LENGTH = 15
  const rows: string[] = []
  // The drums come in at 52 s and rest from 88 to 92.
  for (const at of [52, 72, 92, 107, 122, 137, 152, 167, 182, 197, 212]) {
    const t0 = performance.now()
    const hits = findHits(samples.slice(at * sampleRate, (at + LENGTH) * sampleRate), sampleRate)
    const t1 = performance.now()
    const r = readBeat(hits)!
    const t2 = performance.now()
    const bars = r.end / (4 * PPQ)
    // The drum heard most on each place in the bar, if it is there in a third of the bars.
    const bar = Array.from({ length: 16 }, (_, s) => {
      const here = r.hits.filter((h) => h.tick % (4 * PPQ) === s * SIXTEENTH)
      const [drum, many] = (['kick', 'snare', 'hat'] as const).map((d) => [d, here.filter((h) => h.drum === d).length] as const).sort((a, b) => b[1] - a[1])[0]
      return many >= bars / 3 ? drum[0] : '.'
    }).join('')
    rows.push(`  ${String(at).padStart(3)} s: ${hits.length} hits, ${r.tempo.toFixed(0)} bpm, ${bar}. ${r.kinds.map((k) => `${k.hits.length} ${k.drum} at ${Math.round(2 ** k.brightness)} Hz`).join(', ')}. ${(t1 - t0).toFixed(0)} + ${(t2 - t1).toFixed(0)} ms`)
  }
  console.log(`a real kit, ${LENGTH} s at a time\n${rows.join('\n')}`)
}, 600000)
