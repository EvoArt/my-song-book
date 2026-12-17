/**
 * Pulling a voice into tune: `npm run measure:tune`.
 *
 * A synthetic hum whose notes are up to 24 cents out, and 20 s of a real singer separated from a song by sam, if it is on this
 * machine. Each is tuned as the app does it and read back with the app's own ear: how far the pitch is from the notes it was
 * pulled to, and whether anything else changed. That is arithmetic. How it sounds is for a person: the files go to `.tune/`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { test } from 'vitest'
import { trackPitch } from '../src/core/dsp/pitch'
import { correction, retune, type Aim } from '../src/core/dsp/retune'
import { decodeWav, encodeWav, toFloat, toInt16 } from '../src/core/dsp/wav'
import { listen, retuneOf } from '../src/core/transcribe'
import { HUMAN, perform, TUNES } from '../test/support/hum'
import { SAM } from './sam.mjs'

const OUT = new URL('../.tune/', import.meta.url)
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const keep = (name: string, x: Float32Array, rate: number) => writeFileSync(new URL(`${name}.wav`, OUT), encodeWav(toInt16(x), rate))

/** Cents from the notes it was pulled to: half the frames are nearer than the first number, and nine in ten than the second. */
function off(midi: Float32Array, aims: Aim[]) {
  const all: number[] = []
  for (const { start, end, pitch } of aims) for (let f = Math.round(start * 100); f < Math.round(end * 100); f++) if (!Number.isNaN(midi[f])) all.push(100 * Math.abs(midi[f] - pitch))
  all.sort((a, b) => a - b)
  return [0.5, 0.9].map((q) => Math.round(all[Math.floor(q * all.length)])).join(' / ')
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)

function measure(name: string, x: Float32Array, rate: number) {
  const l = listen(x, rate)
  keep(`${name}, as it was`, x, rate)
  const aims = retuneOf('tune', { inTune: 1 }, l)!.aims
  console.log(`${name}: ${(x.length / rate).toFixed(0)} s, ${l.heard.length} notes. Half and nine tenths of it within ${off(l.pitch, aims)} cents of its notes`)
  for (const [says, edits] of [['halfway', { inTune: 0.5 }], ['gently', { inTune: 1 }], ['quickly', { inTune: 1, grip: 'quick' }], ['hard', { inTune: 1, grip: 'hard' }]] as const) {
    const t0 = performance.now()
    const moves = correction(l.pitch, retuneOf('tune', edits, l)!)
    const y = retune(x, rate, l.pitch, moves)
    const ms = performance.now() - t0
    keep(`${name}, ${says}`, y, rate)
    const { midi } = trackPitch(y, rate)
    let [sung, still, octave, wrong] = [0, 0, 0, 0]
    l.pitch.forEach((p, f) => {
      if (Number.isNaN(p)) return
      sung++
      if (Number.isNaN(midi[f])) return
      still++
      const d = Math.abs(midi[f] - p - moves[f])
      if (Math.abs(d - 12) < 0.5) octave++
      else if (d > 0.5) wrong++
    })
    const pct = (a: number) => `${((100 * a) / sung).toFixed(1)}%`
    console.log(`  ${says}: within ${off(midi, aims)}; still a pitch in ${pct(still)} of the voice, an octave out in ${pct(octave)}, over a quarter tone from where it was put in ${pct(wrong)}; ` +
      `loudness ${(20 * Math.log10(rms(y) / rms(x))).toFixed(2)} dB; took ${Math.round(ms)} ms`)
  }
}

test('synthetic hum', () => {
  const by = [0.18, -0.21, 0.06, 0.24, -0.15, -0.24, 0.12]
  measure('synthetic hum', perform(TUNES.odeToJoy.line.map(([p, b], i) => [p! + by[i % by.length], b]), { ...HUMAN, seed: 3 }), 48000)
}, 120000)

const STEM = new URL('separated/htdemucs/stars_in_the_sky/vocals.wav', SAM)
test.skipIf(!existsSync(STEM))('real singer', () => {
  const { pcm, sampleRate } = decodeWav(readFileSync(STEM))
  const x = toFloat(pcm.slice(40 * sampleRate, 60 * sampleRate))
  measure('real singer', x, sampleRate)
  // A released recording is in tune to begin with, so here its notes are put out first. The same code does that, so this says
  // whether a real voice can be moved and brought back, and the files whether it still sounds like one.
  const { pitch, heard, tuning } = listen(x, sampleRate)
  const by = [0.3, -0.35, 0.1, 0.35, -0.25, -0.3, 0.2]
  const aims = heard.map((n, i) => ({ start: n.start, end: n.end, pitch: n.pitch + tuning / 100 + by[i % by.length] }))
  measure('real singer put out of tune', retune(x, sampleRate, pitch, correction(pitch, { aims, amount: 1, grip: 'gentle' })), sampleRate)
}, 120000)
