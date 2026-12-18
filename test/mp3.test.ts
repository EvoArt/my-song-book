import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { encodeMp3, Hybrid, MP3_DELAY, rateFor, resample } from '../src/core/dsp/mp3'
import { PAIRS, QUADS } from '../src/core/dsp/mp3tables'
import { framesOf, Synthesis } from './support/mp3'

const RATE = 48000

const sine = (hz: number, seconds: number, amplitude = 0.5, rate = RATE) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amplitude * Math.sin((2 * Math.PI * hz * i) / rate))

function noise(seconds: number, amplitude = 0.3, rate = RATE, seed = 7): Float32Array {
  return Float32Array.from({ length: Math.round(seconds * rate) }, () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return amplitude * ((seed / 0x7fffffff) * 2 - 1)
  })
}

/** dB of signal over error, `b` compared with `a` from `skip` on. */
function snr(a: Float32Array | Float64Array, b: Float32Array | Float64Array, skip = 0, upTo = a.length): number {
  let s = 0
  let e = 0
  for (let i = skip; i < Math.min(upTo, b.length); i++) {
    s += a[i] * a[i]
    e += (a[i] - b[i]) * (a[i] - b[i])
  }
  return 10 * Math.log10(s / e)
}

/** Through the encoder's filter bank and the decoder's, with nothing quantised in between. */
function roundTrip(x: Float32Array): { out: Float64Array; lines: Float64Array[] } {
  const bank = new Hybrid()
  const synth = new Synthesis()
  const granules = Math.ceil((x.length + MP3_DELAY) / 576)
  const out = new Float64Array(granules * 576)
  const lines: Float64Array[] = []
  for (let g = 0; g < granules; g++) {
    const xr = new Float64Array(576)
    bank.granule(x, g * 576, xr)
    lines.push(xr)
    out.set(synth.granule(xr), g * 576)
  }
  return { out, lines }
}

describe('the tables', () => {
  test('every code table is complete and no code starts another', () => {
    for (const t of [...PAIRS.filter((p) => p !== null), ...QUADS]) {
      const codes = t.bits.map((b, i) => b.toString(2).padStart(t.lens[i], '0'))
      expect(codes.reduce((k, c) => k + 2 ** -c.length, 0)).toBeCloseTo(1, 12)
      // sorted, a code that starts another comes just before one that it starts
      const sorted = [...codes].sort()
      expect(sorted.filter((c, i) => i && c.startsWith(sorted[i - 1]))).toEqual([])
    }
  })
})

describe('the filter bank', () => {
  test('gives back what went in, MP3_DELAY samples later', () => {
    const x = noise(0.5)
    const { out } = roundTrip(x)
    const late = Float32Array.from(out.subarray(MP3_DELAY, MP3_DELAY + x.length))
    expect(snr(x, late, 2000)).toBeGreaterThan(60)
    // and nowhere else
    const early = Float32Array.from(out.subarray(MP3_DELAY - 1, MP3_DELAY - 1 + x.length))
    expect(snr(x, early, 2000)).toBeLessThan(10)
  })

  test('puts a sine in the line of its frequency', () => {
    const hz = (100.5 * RATE) / 1152 // the middle of line 100
    const { lines } = roundTrip(sine(hz, 0.3))
    const energy = new Float64Array(576)
    for (const xr of lines.slice(4, 20)) xr.forEach((v, i) => (energy[i] += v * v))
    const loudest = energy.reduce((m, v, i) => (v > energy[m] ? i : m), 0)
    expect(loudest).toBe(100)
    expect(energy[100] / energy.reduce((s, v) => s + v, 0)).toBeGreaterThan(0.5)
  })

  test('has as much energy in its lines as the encoder takes it to have', () => {
    const x = noise(1, 0.3)
    const { lines } = roundTrip(x)
    let e = 0
    for (const xr of lines.slice(4, 60)) for (const v of xr) e += v * v
    const power = x.reduce((s, v) => s + v * v, 0) / x.length
    expect(e / 56 / power).toBeCloseTo(2, 1) // LINES_PER_POWER
  })
})

describe('the file', () => {
  test('is whole frames of the bit rate, with an Info frame first', () => {
    const mp3 = encodeMp3([noise(2)], RATE)
    const frames = framesOf(mp3.bytes)
    expect(frames[0].info).toBe('Info')
    expect(frames.length).toBe(mp3.frames + 1)
    expect(frames.every((f) => f.rate === RATE && f.kbps === 160 && f.mode === 3)).toBe(true)
    expect(mp3.frames * 1152).toBeGreaterThanOrEqual(RATE * 2 + MP3_DELAY)
  })

  test('never points its main data further back than there is, or than 511 bytes', () => {
    for (const x of [[noise(3)], [sine(440, 3), noise(3, 0.05)], [new Float32Array(RATE)]]) {
      const frames = framesOf(encodeMp3(x, RATE).bytes).slice(1)
      let unused = 0
      for (const f of frames) {
        expect(f.mainBegin).toBeLessThanOrEqual(Math.min(511, unused))
        const slot = f.bytes - 4 - (f.mode === 3 ? 17 : 32)
        const used = Math.ceil(f.parts.reduce((s, p) => s + p, 0) / 8)
        expect(used).toBeLessThanOrEqual(f.mainBegin + slot)
        unused = f.mainBegin + slot - used
        expect(f.parts.every((p) => p <= 4095)).toBe(true)
      }
    }
  })

  test('pads 44 100 Hz frames so that the bit rate comes out right', () => {
    const mp3 = encodeMp3([noise(3, 0.3, 44100)], 44100)
    const frames = framesOf(mp3.bytes).slice(1)
    const seconds = (frames.length * 1152) / 44100
    const bytes = frames.reduce((s, f) => s + f.bytes, 0)
    expect((bytes * 8) / seconds / 1000).toBeCloseTo(160, 0)
  })

  test('two channels are written as mid and side', () => {
    const frames = framesOf(encodeMp3([sine(440, 1), sine(660, 1)], RATE).bytes)
    expect(frames.every((f) => f.mode === 1 && f.modeExtension === 2 && f.kbps === 256)).toBe(true)
  })

  test('silence costs nothing', () => {
    const frames = framesOf(encodeMp3([new Float32Array(RATE)], RATE).bytes).slice(1)
    expect(frames.every((f) => f.parts.every((p) => p === 0))).toBe(true)
  })
})

describe('sample rates', () => {
  test('MPEG-1 rates are kept, others go to one that fits', () => {
    expect([44100, 48000, 32000].map(rateFor)).toEqual([44100, 48000, 32000])
    expect([22050, 11025, 88200, 16000, 24000, 96000, 8000].map(rateFor)).toEqual([44100, 44100, 44100, 48000, 48000, 48000, 48000])
    expect(rateFor(37800)).toBe(48000)
    expect(rateFor(30000)).toBe(32000)
  })

  test('a sine changed in rate is the same sine', () => {
    const x = sine(1000, 0.5, 0.5, 16000)
    const y = resample(x, 16000, 48000)
    expect(y.length).toBe(24000)
    expect(snr(sine(1000, 0.5, 0.5, 48000), y, 1000, 23000)).toBeGreaterThan(50)
  })

  test('what the new rate cannot hold is left out', () => {
    const y = resample(sine(20000, 0.5, 0.5, 48000), 48000, 32000)
    const rms = Math.sqrt(y.slice(1000, 15000).reduce((s, v) => s + v * v, 0) / 14000)
    expect(rms).toBeLessThan(0.005)
  })
})

/** ffmpeg, if this machine has it, as a decoder written by other people. */
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0

function decode(bytes: Uint8Array, channels: number): Float32Array[] {
  const dir = mkdtempSync(join(tmpdir(), 'mp3-'))
  try {
    writeFileSync(join(dir, 'in.mp3'), bytes)
    const run = spawnSync('ffmpeg', ['-v', 'error', '-i', join(dir, 'in.mp3'), '-f', 'f32le', '-acodec', 'pcm_f32le', join(dir, 'out.raw')])
    if (run.status !== 0) throw new Error(String(run.stderr))
    const raw = readFileSync(join(dir, 'out.raw'))
    const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
    return Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const hum = (seconds: number, rate = RATE) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => {
  const t = i / rate
  const f = 220 * (1 + 0.01 * Math.sin(2 * Math.PI * 5 * t))
  return 0.3 * Math.sin(2 * Math.PI * f * t) + 0.1 * Math.sin(4 * Math.PI * f * t) + 0.05 * Math.sin(6 * Math.PI * f * t)
})

/** Noise with little above 10 kHz, as a recording has: everything above 17 kHz is left out of the file. */
function dull(seconds: number, amplitude = 0.3, rate = RATE, seed = 7): Float32Array {
  const x = noise(seconds, amplitude, rate, seed)
  const a = Math.exp((-2 * Math.PI * 4000) / rate)
  for (let pass = 0; pass < 3; pass++) for (let i = 1; i < x.length; i++) x[i] = (1 - a) * x[i] + a * x[i - 1]
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return x.map((v) => (v * amplitude) / peak)
}

/** Strokes of noise that start at once and die away, twice a second: what an MP3 without short blocks finds hardest. */
const strokes = (seconds: number, rate = RATE) => dull(seconds, 0.5, rate, 11).map((v, i) => v * Math.exp(-((i / rate) % 0.5) * 12))

/** What ffmpeg decodes, the delay taken off, and how far from the original it is, in dB. */
function readBack(sides: Float32Array[], rate = RATE): { snr: number[]; length: number } {
  const mp3 = encodeMp3(sides, rate)
  const decoded = decode(mp3.bytes, sides.length)
  return {
    snr: sides.map((x, c) => snr(x, decoded[c].subarray(MP3_DELAY, MP3_DELAY + x.length), 2000)),
    length: decoded[0].length,
  }
}

describe.skipIf(!ffmpeg)('read back by ffmpeg', () => {
  test('a hum, as it was and where it was', () => {
    const x = hum(3)
    const { snr: [s], length } = readBack([x])
    expect(s).toBeGreaterThan(30)
    expect(length).toBeGreaterThanOrEqual(x.length + MP3_DELAY)
    expect(length).toBeLessThan(x.length + MP3_DELAY + 1152)
  })

  test('at 44 100 and 32 000 Hz too', () => {
    for (const rate of [44100, 32000]) expect(readBack([hum(2, rate)], rate).snr[0]).toBeGreaterThan(30)
  })

  test('noise, and strokes that start at once', () => {
    expect(readBack([dull(2, 0.3)]).snr[0]).toBeGreaterThan(15)
    expect(readBack([strokes(2)]).snr[0]).toBeGreaterThan(15)
  })

  test('two sides, each where it was', () => {
    const left = hum(2)
    const right = strokes(2).map((v, i) => 0.5 * v + 0.5 * left[i])
    const { snr: [l, r] } = readBack([left, right])
    expect(l).toBeGreaterThan(20)
    expect(r).toBeGreaterThan(15)
  })

  test('the same sound on both sides comes back the same on both', () => {
    const x = hum(2)
    const mp3 = encodeMp3([x, x], RATE)
    const [l, r] = decode(mp3.bytes, 2)
    expect(snr(l, r, 2000)).toBeGreaterThan(80)
    expect(snr(x, l.subarray(MP3_DELAY), 2000, x.length)).toBeGreaterThan(30)
  })

  test('a rate MPEG-1 has not is changed to one it has', () => {
    const mp3 = encodeMp3([hum(1, 22050)], 22050)
    expect(mp3.sampleRate).toBe(44100)
    expect(decode(mp3.bytes, 1)[0].length).toBeGreaterThan(44100)
  })
})
