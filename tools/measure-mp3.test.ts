/**
 * How close the app's MP3 encoder comes to the sound it was given, against LAME at the same bit rate, both decoded by ffmpeg.
 * Synthetic takes, and the real singer and band separated in sam if they are on this machine. LAME is used through ffmpeg
 * here only, to measure by: nothing of it goes into the app. The files are written to .mp3/ to listen to.
 * `npm run measure:mp3`. Needs ffmpeg.
 *
 * The numbers are about the waveform, not about hearing. An encoder that hides its noise well can score lower than one that
 * spreads it evenly, and still sound better. Only listening says which.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { test } from 'vitest'
import { encodeMp3, MP3_DELAY } from '../src/core/dsp/mp3'
import { decodeSides, encodeWav, toFloat, toInt16 } from '../src/core/dsp/wav'
import { interleave } from '../src/core/mixer'
import { beatbox, GROOVES } from '../test/support/beat'
import { HUMAN, perform, TUNES } from '../test/support/hum'
import { CAMPFIRE, strum } from '../test/support/strum'

const RATE = 48000
const OUT = new URL('../.mp3/', import.meta.url)
const SAM = new URL('../../sam/separated/htdemucs/stars_in_the_sky/', import.meta.url)
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0

function decode(mp3: Uint8Array, channels: number): Float32Array[] {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'f32le', 'pipe:1'], { input: mp3, maxBuffer: 1 << 28 })
  const all = new Float32Array(Uint8Array.from(raw).buffer)
  return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]))
}

const wavOf = (sides: Float32Array[], rate: number) =>
  encodeWav(toInt16(sides.length > 1 ? interleave({ left: sides[0], right: sides[1] }) : sides[0]), rate, sides.length)

function lame(sides: Float32Array[], rate: number, kbps: number): Uint8Array {
  return execFileSync('ffmpeg', ['-v', 'error', '-f', 'wav', '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-f', 'mp3', 'pipe:1'], { input: wavOf(sides, rate), maxBuffer: 1 << 28 })
}

/** Where `y` lines up with `x`, within `most` samples either way. */
function lag(x: Float32Array, y: Float32Array, most = 2000): number {
  let best = 0
  let bestC = -Infinity
  const from = Math.min(RATE, x.length >> 2)
  const to = Math.min(x.length - most, from + RATE * 2)
  for (let l = -most; l <= most; l++) {
    let c = 0
    for (let i = from; i < to; i++) c += x[i] * (y[i + l] ?? 0)
    if (c > bestC) { bestC = c; best = l }
  }
  return best
}

/** Overall SNR, and the mean SNR of 20 ms pieces that are not silent, each held between -10 and 50 dB. */
function compare(x: Float32Array, y: Float32Array, shift: number, rate: number): { snr: number; segmental: number } {
  let s = 0
  let e = 0
  const piece = Math.round(rate / 50)
  const segs: number[] = []
  for (let at = 0; at + piece <= x.length; at += piece) {
    let ps = 0
    let pe = 0
    for (let i = at; i < at + piece; i++) {
      const d = x[i] - (y[i + shift] ?? 0)
      ps += x[i] * x[i]
      pe += d * d
    }
    s += ps
    e += pe
    if (ps / piece > 1e-5) segs.push(Math.max(-10, Math.min(50, 10 * Math.log10(ps / Math.max(pe, 1e-20)))))
  }
  return { snr: 10 * Math.log10(s / e), segmental: segs.reduce((a, v) => a + v, 0) / segs.length }
}

/** Of what comes in the 15 ms before each of `onsets`, how much more there is after coding, in dB: noise smeared before an attack. */
function preEcho(x: Float32Array, y: Float32Array, shift: number, onsets: number[], rate: number): number {
  let before = 0
  let added = 0
  for (const t of onsets) {
    const at = Math.round(t * rate)
    for (let i = Math.max(0, at - Math.round(0.015 * rate)); i < at - 0.001 * rate; i++) {
      const d = x[i] - (y[i + shift] ?? 0)
      before += x[i] * x[i]
      added += d * d
    }
  }
  return 10 * Math.log10((before + added) / Math.max(before, 1e-20))
}

/** Twenty seconds of a stem from sam, both sides, at its own rate. */
function stem(name: string): { sides: Float32Array[]; rate: number } | null {
  const at = new URL(`${name}.wav`, SAM)
  if (!existsSync(at)) return null
  const { sides, sampleRate } = decodeSides(readFileSync(at))
  return { sides: sides.map((s) => toFloat(s).slice(sampleRate * 30, sampleRate * 50)), rate: sampleRate }
}

interface Take {
  name: string
  sides: Float32Array[]
  rate: number
  onsets?: number[]
}

test.skipIf(!ffmpeg)('MP3 against LAME', () => {
  mkdirSync(OUT, { recursive: true })
  const beat = beatbox({ bar: GROOVES.rock, bars: 8, tempo: 95, seed: 3 })
  const takes: (Take | string)[] = [
    { name: 'hum', sides: [perform(TUNES.twinkle.line, HUMAN)], rate: RATE },
    { name: 'strum', sides: [strum({ chords: [[0, 'major'], [9, 'minor'], [5, 'major'], [7, 'major']], tempo: 100, pattern: CAMPFIRE, seed: 2 })], rate: RATE },
    { name: 'beat', sides: [beat.samples], rate: RATE, onsets: beat.played.map((p) => p.time) },
  ]
  for (const [name, file] of [['real voice', 'vocals'], ['real band', 'no_vocals']]) {
    const s = stem(file)
    if (!s) { takes.push(name); continue }
    const mono = s.sides[0].map((v, i) => (v + s.sides[1][i]) / 2)
    takes.push({ name, sides: [mono], rate: s.rate }, { name: `${name} in stereo`, sides: s.sides, rate: s.rate })
  }
  for (const take of takes) {
    if (typeof take === 'string') { console.log(`${take}: not on this machine`); continue }
    const { name, rate, onsets } = take
    const peak = take.sides.reduce((m, side) => side.reduce((n, v) => Math.max(n, Math.abs(v)), m), 0)
    const sides = take.sides.map((side) => side.map((v) => (v * 0.89) / peak))
    const kbps = sides.length > 1 ? 256 : 160
    const file = name.replace(/ /g, '-')
    writeFileSync(new URL(`${file}.wav`, OUT), wavOf(sides, rate))
    const t0 = performance.now()
    const ours = encodeMp3(sides, rate).bytes
    const ms = (performance.now() - t0) / (sides[0].length / rate)
    const theirs = lame(sides, rate, kbps)
    writeFileSync(new URL(`${file} (ours).mp3`, OUT), ours)
    writeFileSync(new URL(`${file} (lame).mp3`, OUT), theirs)
    const row = (who: string, mp3: Uint8Array, expected: number) => {
      const decoded = decode(mp3, sides.length)
      const shift = lag(sides[0], decoded[0])
      const c = sides.map((x, i) => compare(x, decoded[i], shift, rate))
      const echo = onsets ? `, ${preEcho(sides[0], decoded[0], shift, onsets, rate).toFixed(1)} dB more before attacks` : ''
      const dbs = (k: 'snr' | 'segmental') => c.map((v) => v[k].toFixed(1)).join(' and ')
      return `${who} ${dbs('snr')} dB, segmental ${dbs('segmental')} dB${echo}, ${shift === expected ? 'where expected' : `${shift} samples late`}`
    }
    console.log(`${name} (${(sides[0].length / rate).toFixed(0)} s at ${rate}, ${kbps} kbit/s, encoded in ${ms.toFixed(0)} ms a second): ${row('ours', ours, MP3_DELAY)}; ${row('LAME', theirs, 1105)}`)
  }
}, 600_000)
