/** Prints how the chain does on the synthetic tunes. A measurement, not an assertion: `npm run measure`. */
import { test } from 'vitest'
import { listen, write } from '../src/core/transcribe'
import { HUMAN, perform, TUNES } from '../test/support/hum'

test('synthetic tunes', () => {
  const rows: string[] = []
  for (const [name, tune] of Object.entries(TUNES)) {
    for (const voice of ['hum', 'pluck'] as const) {
      for (const tempo of [70, 100, 140]) {
        let pitches = 0, rhythms = 0, keys = 0, n = 0
        const tempos: number[] = [], ms: number[] = [], firsts: number[] = [], counts: number[] = []
        for (let seed = 1; seed <= 8; seed++) {
          const x = perform(tune.line, { ...HUMAN, tempo, voice, seed, scoop: voice === 'pluck' ? 0 : HUMAN.scoop })
          const t0 = performance.now()
          const l = listen(x, 48000)
          ms.push(performance.now() - t0)
          const w = write(l, { beatsPerBar: tune.beatsPerBar })
          const wanted = tune.line.map(([p]) => p).join()
          const beats: number[] = []
          tune.line.reduce((at, [, b]) => (beats.push(at), at + b), 0)
          n++
          counts.push(w.notes.length)
          if (w.notes.map((x) => x.pitch).join() === wanted) pitches++
          if (w.notes.map((x) => (x.tick - w.notes[0].tick) / 480).join() === beats.join()) rhythms++
          if (w.keys[0].key.tonic === tune.tonic && w.keys[0].key.mode === tune.mode) keys++
          tempos.push(Math.round(w.tempo)); firsts.push(w.notes[0]?.tick / 480)
        }
        rows.push(`${name.padEnd(13)} ${voice.padEnd(5)} ${String(tempo).padStart(3)}  pitch ${pitches}/${n} rhythm ${rhythms}/${n} key ${keys}/${n}  tempos ${tempos} firsts ${firsts} counts ${counts}/${tune.line.length} ${Math.round(Math.max(...ms))}ms`)
      }
    }
  }
  console.log(rows.join('\n'))
}, 300000)
