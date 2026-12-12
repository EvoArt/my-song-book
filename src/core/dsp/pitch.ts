/**
 * Pitch of a whole recording, one estimate every 10 ms.
 *
 * YIN (de Cheveigné & Kawahara 2002) as in play-back, with one difference that matters: here the whole take is
 * available, so each frame keeps several candidate pitches and Viterbi picks the smoothest path through them. A
 * frame that YIN alone would put an octave out is outvoted by its neighbours.
 */

export const HOP_SECONDS = 0.01

const MIN_HZ = 65
const MAX_HZ = 1100
const WINDOW_SECONDS = 0.046
/** Shorter than the pitch window, so that a fresh attack on the same note shows as a step. */
const LEVEL_SECONDS = 0.025
const MAX_CANDIDATES = 5

/** Cost of calling a frame unvoiced. A candidate whose YIN dip is above this is not worth believing. */
const UNVOICED_COST = 0.35
const VOICING_SWITCH = 0.12
/** Cost per semitone of movement between frames, up to a cap so that real leaps stay affordable. */
const JUMP_PER_SEMITONE = 0.05
const JUMP_CAP = 0.6
/** Small preference for the shorter period: without it a perfect tone ties with its own octave below. */
const LOW_BIAS = 0.05

export interface PitchTrack {
  hop: number
  /** Fractional MIDI pitch, NaN where nothing is sung. */
  midi: Float32Array
  /** RMS level. */
  level: Float32Array
}

export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

/** In-place radix-2 FFT. Length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1
    const { cos, sin } = twiddles(len)
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const a = i + k
        const b = a + half
        const vr = re[b] * cos[k] - im[b] * sin[k]
        const vi = re[b] * sin[k] + im[b] * cos[k]
        re[b] = re[a] - vr
        im[b] = im[a] - vi
        re[a] += vr
        im[a] += vi
      }
    }
  }
}

const twiddleCache = new Map<number, { cos: Float64Array; sin: Float64Array }>()
function twiddles(len: number) {
  let t = twiddleCache.get(len)
  if (!t) {
    t = { cos: new Float64Array(len / 2), sin: new Float64Array(len / 2) }
    for (let k = 0; k < len / 2; k++) {
      t.cos[k] = Math.cos((-2 * Math.PI * k) / len)
      t.sin[k] = Math.sin((-2 * Math.PI * k) / len)
    }
    twiddleCache.set(len, t)
  }
  return t
}

/** Low-pass and keep every `factor`th sample. Pitch needs nothing above a few kHz, and this makes it much faster. */
export function decimate(x: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return x
  const half = 8 * factor
  const taps = new Float64Array(2 * half + 1)
  let sum = 0
  for (let i = -half; i <= half; i++) {
    const s = i === 0 ? 1 : Math.sin((Math.PI * i) / factor) / ((Math.PI * i) / factor)
    taps[i + half] = s * (0.5 + 0.5 * Math.cos((Math.PI * i) / (half + 1)))
    sum += taps[i + half]
  }
  const out = new Float32Array(Math.floor(x.length / factor))
  for (let n = 0; n < out.length; n++) {
    let acc = 0
    const c = n * factor
    for (let i = Math.max(-half, -c); i <= half && c + i < x.length; i++) acc += x[c + i] * taps[i + half]
    out[n] = acc / sum
  }
  return out
}

export function trackPitch(samples: Float32Array, sampleRate: number): PitchTrack {
  const factor = Math.max(1, Math.floor(sampleRate / 16000))
  const x = decimate(samples, factor)
  const sr = sampleRate / factor
  const hop = sr * HOP_SECONDS
  const W = Math.round(WINDOW_SECONDS * sr)
  const halfLevel = Math.round((LEVEL_SECONDS * sr) / 2)
  const maxLag = Math.ceil(sr / MIN_HZ)
  const minLag = Math.max(2, Math.floor(sr / MAX_HZ))
  const frames = Math.max(0, Math.floor(x.length / hop))
  let N = 1
  while (N < W + 2 * maxLag) N <<= 1

  const energy = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) energy[i + 1] = energy[i] + x[i] * x[i]
  const energyOf = (a: number, b: number) =>
    energy[Math.max(0, Math.min(x.length, b))] - energy[Math.max(0, Math.min(x.length, a))]

  const level = new Float32Array(frames)
  let loudest = 0
  for (let f = 0; f < frames; f++) {
    const c = Math.round(f * hop)
    level[f] = Math.sqrt(energyOf(c - halfLevel, c + halfLevel) / (2 * halfLevel))
    loudest = Math.max(loudest, level[f])
  }
  // Relative to the take, with an absolute floor so that a silent recording has no pitch at all.
  const gate = Math.max(0.0015, loudest * 0.03)

  const re = new Float64Array(N)
  const im = new Float64Array(N)
  const diff = new Float64Array(maxLag + 2)
  // Candidates per frame; slot 0 is always "unvoiced".
  const K = MAX_CANDIDATES + 1
  const pitch = new Float32Array(frames * K).fill(NaN)
  const cost = new Float32Array(frames * K).fill(Infinity)

  for (let f = 0; f < frames; f++) {
    cost[f * K] = UNVOICED_COST
    if (level[f] < gate) {
      cost[f * K] = 0
      continue
    }
    const start = Math.round(f * hop - (W + maxLag) / 2)
    // Cross-correlate the window with itself plus maxLag more samples. Both are real, so one complex FFT of
    // (window + i · longer) carries both spectra.
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < W + maxLag; i++) {
      const s = x[start + i] ?? 0
      if (i < W) re[i] = s
      im[i] = s
    }
    fft(re, im)
    const pr = new Float64Array(N)
    const pi = new Float64Array(N)
    for (let k = 0; k < N; k++) {
      const m = (N - k) & (N - 1)
      const ar = (re[k] + re[m]) / 2
      const ai = (im[k] - im[m]) / 2
      const br = (im[k] + im[m]) / 2
      const bi = (re[m] - re[k]) / 2
      // conj(A)·B, conjugated so that a forward FFT acts as the inverse.
      pr[k] = ar * br + ai * bi
      pi[k] = -(ar * bi - ai * br)
    }
    fft(pr, pi)

    const e0 = energyOf(start, start + W)
    let running = 0
    diff[0] = 1
    for (let lag = 1; lag <= maxLag; lag++) {
      const d = Math.max(0, e0 + energyOf(start + lag, start + lag + W) - (2 * pr[lag]) / N)
      running += d
      diff[lag] = running > 0 ? (d * lag) / running : 1
    }

    const found: { lag: number; c: number }[] = []
    for (let lag = minLag; lag < maxLag; lag++) {
      const [a, b, d] = [diff[lag - 1], diff[lag], diff[lag + 1]]
      if (b >= 0.6 || b > a || b >= d) continue
      // Depth as well as place must come from between the samples. Otherwise a period of 71.4 samples looks worse
      // than the octave below it, whose 142.8 happens to sit closer to a whole number.
      const offset = (0.5 * (a - d)) / (a - 2 * b + d)
      const depth = Math.max(0, b - 0.25 * (a - d) * offset)
      found.push({ lag: lag + offset, c: depth + LOW_BIAS * Math.log2(lag / minLag) })
    }
    found.sort((a, b) => a.c - b.c)
    found.slice(0, MAX_CANDIDATES).forEach(({ lag, c }, i) => {
      pitch[f * K + i + 1] = hzToMidi(sr / lag)
      cost[f * K + i + 1] = c
    })
  }

  return { hop: HOP_SECONDS, midi: bestPath(pitch, cost, frames, K), level }
}

function bestPath(pitch: Float32Array, cost: Float32Array, frames: number, K: number): Float32Array {
  const out = new Float32Array(frames).fill(NaN)
  if (!frames) return out
  const back = new Uint8Array(frames * K)
  let acc = Float64Array.from(cost.subarray(0, K))
  for (let f = 1; f < frames; f++) {
    const next = new Float64Array(K).fill(Infinity)
    for (let j = 0; j < K; j++) {
      const here = cost[f * K + j]
      if (here === Infinity) continue
      for (let i = 0; i < K; i++) {
        if (acc[i] === Infinity) continue
        let move = 0
        if (i === 0 || j === 0) move = i === j ? 0 : VOICING_SWITCH
        else move = Math.min(JUMP_CAP, JUMP_PER_SEMITONE * Math.abs(pitch[f * K + j] - pitch[(f - 1) * K + i]))
        const total = acc[i] + move + here
        if (total < next[j]) {
          next[j] = total
          back[f * K + j] = i
        }
      }
    }
    acc = next
  }
  let j = acc.indexOf(Math.min(...acc))
  for (let f = frames - 1; f >= 0; f--) {
    out[f] = pitch[f * K + j]
    j = back[f * K + j]
  }
  return out
}
