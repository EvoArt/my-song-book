/**
 * What the mixer does to a sound: tone, evening it out, where it is heard, and a room. Worked out on whole buffers, offline,
 * so that a trial sounds the same playing and saved, and nothing here needs a browser.
 */

/** Bass, middle and treble, in dB up or down. */
export interface Tone {
  low: number
  mid: number
  high: number
}

/** Where each band of `Tone` is centred, or turns. A voice's body is below the first, its edge above the last. */
export const TONE_AT = { low: 200, mid: 1000, high: 4000 }

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/** The shelves and the bell of the Audio EQ Cookbook (R. Bristow-Johnson). */
function biquad(kind: 'low' | 'mid' | 'high', frequency: number, db: number, sampleRate: number): Biquad {
  const A = 10 ** (db / 40)
  const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate
  const [cos, sin] = [Math.cos(w), Math.sin(w)]
  let b: [number, number, number]
  let a: [number, number, number]
  if (kind === 'mid') {
    const alpha = sin / (2 * 0.7)
    b = [1 + alpha * A, -2 * cos, 1 - alpha * A]
    a = [1 + alpha / A, -2 * cos, 1 - alpha / A]
  } else {
    // A slope of 1: as steep as a shelf goes without a bump.
    const q = 2 * Math.sqrt(A) * (sin / 2) * Math.SQRT2
    const s = kind === 'low' ? 1 : -1
    b = [A * (A + 1 - s * (A - 1) * cos + q), s * 2 * A * (A - 1 - s * (A + 1) * cos), A * (A + 1 - s * (A - 1) * cos - q)]
    a = [A + 1 + s * (A - 1) * cos + q, -s * 2 * (A - 1 + s * (A + 1) * cos), A + 1 + s * (A - 1) * cos - q]
  }
  return { b0: b[0] / a[0], b1: b[1] / a[0], b2: b[2] / a[0], a1: a[1] / a[0], a2: a[2] / a[0] }
}

function filter(x: Float32Array, { b0, b1, b2, a1, a2 }: Biquad): void {
  let [s1, s2] = [0, 0]
  for (let i = 0; i < x.length; i++) {
    const v = x[i]
    const y = b0 * v + s1
    s1 = b1 * v - a1 * y + s2
    s2 = b2 * v - a2 * y
    x[i] = y
  }
}

/** Changes the tone, in place. A band at 0 dB is left out, so a flat tone costs nothing. */
export function toneOf(x: Float32Array, sampleRate: number, tone: Tone): void {
  for (const band of ['low', 'mid', 'high'] as const) {
    if (tone[band]) filter(x, biquad(band, TONE_AT[band], tone[band], sampleRate))
  }
}

const peakOf = (x: Float32Array) => {
  let most = 0
  for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i]))
  return most
}

/** How quickly it turns down for a loud sound, and back up after. Seconds. */
const ATTACK = 0.005
const RELEASE = 0.15
/** dB around the threshold where it eases in. */
const KNEE = 6
/** Samples that share one working out of how far to turn down, with the turn spread between them. */
const BLOCK = 32

/**
 * Evens out loud and quiet, in place: a compressor with one knob, `amount` from 0 to 1. The threshold goes down and the
 * ratio up together, relative to the sound's own peak, which is where it ends up again. So quiet parts come up, rather than
 * loud ones going down. It sees each sound a little before it arrives, as it can offline, so an attack is caught too.
 */
export function evenOut(x: Float32Array, sampleRate: number, amount: number): void {
  if (amount <= 0 || !x.length) return
  const peak = peakOf(x)
  if (!peak) return
  const threshold = 20 * Math.log10(peak) - 30 * amount
  const slope = 1 / (1 + 5 * amount) - 1
  const [up, down] = [Math.exp(-1 / (ATTACK * sampleRate)), Math.exp(-1 / (RELEASE * sampleRate))]
  const blocks = Math.ceil(x.length / BLOCK)
  const gain = new Float32Array(blocks)
  let level = 0
  for (let b = 0; b < blocks; b++) {
    let most = 0
    for (let i = b * BLOCK; i < Math.min(x.length, (b + 1) * BLOCK); i++) {
      const v = Math.abs(x[i])
      level = v > level ? up * level + (1 - up) * v : down * level + (1 - down) * v
      most = Math.max(most, level)
    }
    const over = 20 * Math.log10(most + 1e-9) - threshold
    const cut = 2 * over < -KNEE ? 0 : 2 * Math.abs(over) <= KNEE ? (slope * (over + KNEE / 2) ** 2) / (2 * KNEE) : slope * over
    gain[b] = 10 ** (cut / 20)
  }
  // Each sample is turned down as far as the level a little after it says.
  const ahead = Math.round((ATTACK * sampleRate) / BLOCK)
  const at = (b: number) => gain[Math.min(blocks - 1, b + ahead)]
  for (let i = 0; i < x.length; i++) {
    const b = Math.floor(i / BLOCK)
    const f = (i % BLOCK) / BLOCK
    x[i] *= at(b) * (1 - f) + at(b + 1) * f
  }
  const after = peakOf(x)
  if (after > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / after
}

/**
 * How loud it is on the left and on the right, from −1 for all left to 1 for all right. The power stays the same wherever it
 * is, and in the middle it is as loud on each side as it was by itself, so a mix with nothing moved sounds as it did.
 */
export function panOf(pan: number): [number, number] {
  if (!pan) return [1, 1]
  const angle = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4
  return [Math.SQRT2 * Math.cos(angle), Math.SQRT2 * Math.sin(angle)]
}

/**
 * Freeverb's tunings (Jezar at Dreampoint, public domain), in samples at 44.1 kHz: eight combs and four all-passes on each
 * side, the right a little longer than the left, so that the two sides differ.
 */
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]
const PASSES = [556, 441, 341, 225]
const SPREAD = 23
/** A room of middling size, with its walls a little soft. About a second and a half to die away. */
const FEEDBACK = 0.84
const DAMP = 0.2
/** So that a sound sent all the way is about as loud in the room as it was by itself. */
const INTO = 0.02
/**
 * About as fast as the room is worked out, in samples a second. Its walls take off most of what is above half of this, and
 * it is three times as quick as at 48 kHz.
 */
const ROOM_RATE = 16000
/** How long the room rings on after the last sound sent into it. */
export const TAIL = 2.5

/** One side of the room, as heard from `send`. */
function side(send: Float32Array, sampleRate: number, spread: number): Float32Array<ArrayBuffer> {
  const scale = sampleRate / 44100
  const out = new Float32Array(send.length)
  // All the combs in one pass, which is quicker than one after another.
  const lines = COMBS.map((length) => new Float32Array(Math.max(1, Math.round((length + spread) * scale))))
  const at = new Int32Array(lines.length)
  const kept = new Float64Array(lines.length)
  for (let i = 0; i < send.length; i++) {
    const v = send[i] * INTO
    let sum = 0
    for (let c = 0; c < lines.length; c++) {
      const line = lines[c]
      const a = at[c]
      const y = line[a]
      const k = y * (1 - DAMP) + kept[c] * DAMP
      kept[c] = k
      line[a] = v + k * FEEDBACK
      at[c] = a + 1 === line.length ? 0 : a + 1
      sum += y
    }
    out[i] = sum
  }
  for (const length of PASSES) {
    const buffer = new Float32Array(Math.max(1, Math.round((length + spread) * scale)))
    let at = 0
    for (let i = 0; i < out.length; i++) {
      const y = buffer[at]
      const v = out[i]
      buffer[at] = v + y * 0.5
      if (++at === buffer.length) at = 0
      out[i] = y - v
    }
  }
  return out
}

/** The room alone, without what was sent into it: as long as `send`, which should already have room at its end for the tail. */
export function roomOf(send: Float32Array, sampleRate: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const step = Math.max(1, Math.floor(sampleRate / ROOM_RATE))
  const low = new Float32Array(Math.ceil(send.length / step))
  for (let i = 0; i < send.length; i++) low[Math.floor(i / step)] += send[i] / step
  return [0, SPREAD].map((spread) => {
    const heard = side(low, sampleRate / step, spread)
    if (step === 1) return heard
    // Back to the mix's own rate, a straight line between each two.
    const out = new Float32Array(send.length)
    for (let i = 0; i < out.length; i++) {
      const j = i / step
      const k = Math.floor(j)
      out[i] = heard[k] + (j - k) * ((heard[k + 1] ?? heard[k]) - heard[k])
    }
    return out
  }) as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]
}
