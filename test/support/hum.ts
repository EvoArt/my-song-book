/**
 * Synthetic performances with a known answer.
 *
 * A hum here has what makes real ones hard: a glide into each note, vibrato, a tuning that is not A = 440, uneven
 * timing and a tempo that wanders. It is still far cleaner than a person, so these tests prove the chain is put
 * together properly. They do not prove it works on a real voice.
 */

import { midiToHz } from '../../src/core/dsp/pitch'
import { pluck } from '../../src/core/dsp/synth'

/** A note to perform: MIDI pitch (null = rest) and length in quarter notes. */
export type Line = [pitch: number | null, beats: number][]

export interface Performance {
  tempo: number
  sampleRate: number
  /** Semitones away from A = 440. */
  detune: number
  /** Standard deviation of each note's start, in seconds. */
  jitter: number
  /** How much faster the end is than the start: 0.1 = 10%. */
  drift: number
  /** Semitones either way. */
  vibrato: number
  /** Semitones below the note that each one starts from. */
  scoop: number
  noise: number
  voice: 'hum' | 'pluck'
  lead: number
  seed: number
}

const PLAIN: Performance = {
  tempo: 100, sampleRate: 48000, detune: 0, jitter: 0, drift: 0, vibrato: 0, scoop: 0, noise: 0.001, voice: 'hum', lead: 0.4, seed: 1,
}
export const HUMAN: Partial<Performance> = { detune: 0.3, jitter: 0.018, drift: 0.08, vibrato: 0.3, scoop: 1.2, noise: 0.004 }

export function perform(line: Line, how: Partial<Performance> = {}): Float32Array<ArrayBuffer> {
  const p = { ...PLAIN, ...how }
  const random = mulberry(p.seed)
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  const beats = line.reduce((s, [, b]) => s + b, 0)
  const times = [p.lead]
  let done = 0
  for (const [, b] of line) {
    const tempo = p.tempo * (1 + p.drift * (done / beats))
    times.push(times[times.length - 1] + (b * 60) / tempo)
    done += b
  }
  const starts = times.map((t, i) => (i && i < line.length ? t + p.jitter * gauss() : t))
  const out = new Float32Array(Math.ceil((starts[starts.length - 1] + 0.5) * p.sampleRate))
  line.forEach(([pitch], i) => {
    if (pitch === null) return
    const render = p.voice === 'hum' ? hum : pick
    render(out, starts[i], starts[i + 1] - starts[i], pitch + p.detune, p, random)
  })
  for (let i = 0; i < out.length; i++) out[i] += p.noise * gauss()
  return out
}

function hum(out: Float32Array, start: number, length: number, pitch: number, p: Performance, random: () => number) {
  const sung = length - 0.05
  const n = Math.round(sung * p.sampleRate)
  const from = Math.round(start * p.sampleRate)
  const wobble = random() * 2 * Math.PI
  let phase = 0
  for (let i = 0; i < n && from + i < out.length; i++) {
    const t = i / p.sampleRate
    const bend = -p.scoop * Math.exp(-t / 0.03)
    const vib = p.vibrato * Math.min(1, t / 0.25) * Math.sin(2 * Math.PI * 5.5 * t + wobble)
    phase += (2 * Math.PI * midiToHz(pitch + bend + vib)) / p.sampleRate
    const env = Math.min(1, t / 0.03) * Math.min(1, (sung - t) / 0.04)
    // Closed-mouth hum: strong fundamental, falling harmonics.
    out[from + i] += 0.3 * env * (Math.sin(phase) + 0.45 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase) + 0.07 * Math.sin(4 * phase))
  }
}

/** Rings until the next note, undamped: the hard case for hearing the same note picked twice. */
function pick(out: Float32Array, start: number, length: number, pitch: number, p: Performance, random: () => number) {
  const from = Math.round(start * p.sampleRate)
  const y = pluck(pitch, Math.round(length * p.sampleRate), p.sampleRate, random)
  for (let i = 0; i < y.length && from + i < out.length; i++) {
    out[from + i] += 0.8 * y[i] * Math.min(1, (y.length - i) / (0.01 * p.sampleRate))
  }
}

function mulberry(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Traditional tunes, all out of copyright, at a pitch a man might hum them.
export const TUNES: Record<string, { line: Line; beatsPerBar: number; tonic: number; mode: 'major' | 'minor' }> = {
  // Repeated notes throughout, ends on the tonic.
  twinkle: {
    beatsPerBar: 4, tonic: 0, mode: 'major',
    line: [[48, 1], [48, 1], [55, 1], [55, 1], [57, 1], [57, 1], [55, 2], [53, 1], [53, 1], [52, 1], [52, 1], [50, 1], [50, 1], [48, 2]],
  },
  // A dotted figure.
  odeToJoy: {
    beatsPerBar: 4, tonic: 2, mode: 'major',
    line: [[54, 1], [54, 1], [55, 1], [57, 1], [57, 1], [55, 1], [54, 1], [52, 1], [50, 1], [50, 1], [52, 1], [54, 1], [54, 1.5], [52, 0.5], [52, 2]],
  },
  // Three in a bar, with leaps.
  scarborough: {
    beatsPerBar: 3, tonic: 9, mode: 'minor',
    line: [[57, 2], [57, 1], [64, 2], [64, 1], [59, 1.5], [60, 0.5], [59, 1], [57, 3]],
  },
  // Running eighths.
  frereJacques: {
    beatsPerBar: 4, tonic: 7, mode: 'major',
    line: [[55, 1], [57, 1], [59, 1], [55, 1], [55, 1], [57, 1], [59, 1], [55, 1], [59, 1], [60, 1], [62, 2], [59, 1], [60, 1], [62, 2],
      [62, 0.5], [64, 0.5], [62, 0.5], [60, 0.5], [59, 1], [55, 1], [62, 0.5], [64, 0.5], [62, 0.5], [60, 0.5], [59, 1], [55, 1]],
  },
}
