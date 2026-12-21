/**
 * The decoder's half of the Layer III filter bank, written from the formulas of ISO 11172-3 apart from the encoder: putting the
 * lines of a short block back in order, alias butterflies, the inverse MDCT and windows of each kind of block, frequency inversion
 * and the polyphase synthesis. And a reader of an MP3 file's frames, which knows nothing of how they were made.
 */

import { SHORT_BANDS, WINDOW } from '../../src/core/dsp/mp3tables'

const CI = [-0.6, -0.535, -0.33, -0.185, -0.095, -0.041, -0.0142, -0.0037]
const D = Float64Array.from(WINDOW, (d) => d / 65536)

/** The window of sample i of 36, for a long block (0), a start (1) and a stop (3), as the standard gives them. */
function windowOf(type: number, i: number): number {
  const long = Math.sin((Math.PI / 36) * (i + 0.5))
  if (type === 1) return i < 18 ? long : i < 24 ? 1 : i < 30 ? Math.sin((Math.PI / 12) * (i - 18 + 0.5)) : 0
  if (type === 3) return i < 6 ? 0 : i < 12 ? Math.sin((Math.PI / 12) * (i - 6 + 0.5)) : i < 18 ? 1 : long
  return long
}

export class Synthesis {
  private overlap = new Float64Array(576)
  private v = new Float64Array(1024)

  constructor(private rate = 48000) {}

  /** 576 samples from 576 frequency lines, of a block of the given type: 0 long, 1 start, 2 short, 3 stop. */
  granule(lines: Float64Array, type = 0): Float64Array {
    if (type === 2) return this.after(this.short(lines))
    const xr = Float64Array.from(lines)
    for (let sb = 1; sb < 32; sb++) {
      for (let i = 0; i < 8; i++) {
        const cs = 1 / Math.sqrt(1 + CI[i] ** 2)
        const ca = CI[i] / Math.sqrt(1 + CI[i] ** 2)
        const u = sb * 18 - 1 - i
        const d = sb * 18 + i
        const bu = xr[u]
        const bd = xr[d]
        xr[u] = bu * cs - bd * ca
        xr[d] = bd * cs + bu * ca
      }
    }
    const raw = new Float64Array(576 * 2) // [sb * 36 + i]
    for (let sb = 0; sb < 32; sb++) {
      for (let i = 0; i < 36; i++) {
        let x = 0
        for (let k = 0; k < 18; k++) x += xr[sb * 18 + k] * Math.cos((Math.PI / 72) * (2 * i + 1 + 18) * (2 * k + 1))
        raw[sb * 36 + i] = x * windowOf(type, i)
      }
    }
    return this.after(raw)
  }

  /** Three windows of six lines a subband, each through the inverse MDCT of 12, windowed, and laid at 6, 12 and 18 of the 36. */
  private short(lines: Float64Array): Float64Array {
    // the file has them band by band, and in each band window by window
    const bands = SHORT_BANDS[this.rate]
    const xr = new Float64Array(576) // [w * 192 + line]
    for (let b = 0; b < 13; b++) {
      const width = bands[b + 1] - bands[b]
      for (let w = 0; w < 3; w++) for (let i = 0; i < width; i++) xr[w * 192 + bands[b] + i] = lines[3 * bands[b] + w * width + i]
    }
    const raw = new Float64Array(576 * 2)
    for (let sb = 0; sb < 32; sb++) {
      for (let w = 0; w < 3; w++) {
        for (let i = 0; i < 12; i++) {
          let x = 0
          for (let k = 0; k < 6; k++) x += xr[w * 192 + sb * 6 + k] * Math.cos((Math.PI / 24) * (2 * i + 1 + 6) * (2 * k + 1))
          raw[sb * 36 + 6 + 6 * w + i] += x * Math.sin((Math.PI / 12) * (i + 0.5))
        }
      }
    }
    return raw
  }

  /** Overlap and add, frequency inversion, and the polyphase synthesis. */
  private after(raw: Float64Array): Float64Array {
    const bands = new Float64Array(576) // [sb * 18 + t]
    for (let sb = 0; sb < 32; sb++) {
      for (let i = 0; i < 18; i++) {
        bands[sb * 18 + i] = raw[sb * 36 + i] + this.overlap[sb * 18 + i]
        this.overlap[sb * 18 + i] = raw[sb * 36 + 18 + i]
      }
      if (sb & 1) for (let t = 1; t < 18; t += 2) bands[sb * 18 + t] = -bands[sb * 18 + t]
    }
    const out = new Float64Array(576)
    const { v } = this
    for (let t = 0; t < 18; t++) {
      v.copyWithin(64, 0, 960)
      for (let i = 0; i < 64; i++) {
        let s = 0
        for (let k = 0; k < 32; k++) s += Math.cos(((16 + i) * (2 * k + 1) * Math.PI) / 64) * bands[k * 18 + t]
        v[i] = s
      }
      for (let j = 0; j < 32; j++) {
        let s = 0
        for (let i = 0; i < 8; i++) s += v[i * 128 + j] * D[i * 64 + j] + v[i * 128 + 96 + j] * D[i * 64 + 32 + j]
        out[t * 32 + j] = s
      }
    }
    return out
  }
}

export interface Frame {
  at: number
  bytes: number
  rate: number
  kbps: number
  mode: number
  modeExtension: number
  /** How far back, in bytes, its main data starts. */
  mainBegin: number
  /** part2_3_length of each granule and channel, in bits. */
  parts: number[]
  /** global_gain of each granule and channel. */
  gains: number[]
  /** block_type of each granule and channel: 0 long, 1 start, 2 short, 3 stop. */
  types: number[]
  /** subblock_gain of the three windows of each granule and channel, 0 if it is not short. */
  subblockGains: number[][]
  info: string | null
}

/** Every frame of an MPEG-1 Layer III file, read from its headers and side information. */
export function framesOf(bytes: Uint8Array): Frame[] {
  const frames: Frame[] = []
  let at = 0
  while (at + 4 <= bytes.length) {
    const h = (bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3]) >>> 0
    if (h >>> 21 !== 0x7ff) throw new Error(`no frame at ${at}`)
    if ((h >>> 19 & 3) !== 3 || (h >>> 17 & 3) !== 1) throw new Error(`not MPEG-1 layer III at ${at}`)
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][h >>> 12 & 15]
    const rate = [44100, 48000, 32000][h >>> 10 & 3]
    const padding = h >>> 9 & 1
    const mode = h >>> 6 & 3
    const size = Math.floor((144000 * kbps) / rate) + padding
    const channels = mode === 3 ? 1 : 2
    let bit = (at + 4) * 8
    const get = (n: number) => {
      let v = 0
      for (let i = 0; i < n; i++, bit++) v = v * 2 + (bytes[bit >> 3] >> (7 - (bit & 7)) & 1)
      return v
    }
    const mainBegin = get(9)
    get(channels === 1 ? 5 : 3)
    get(4 * channels)
    const parts: number[] = []
    const gains: number[] = []
    const types: number[] = []
    const subblockGains: number[][] = []
    for (let g = 0; g < 2 * channels; g++) {
      parts.push(get(12))
      get(9)
      gains.push(get(8))
      get(4)
      if (get(1)) {
        const type = get(2)
        if (!type) throw new Error('window switching to a long block')
        if (get(1)) throw new Error('mixed block')
        get(10)
        const sbg = [get(3), get(3), get(3)]
        types.push(type)
        subblockGains.push(type === 2 ? sbg : [0, 0, 0])
      } else {
        get(15 + 4 + 3)
        types.push(0)
        subblockGains.push([0, 0, 0])
      }
      get(3)
    }
    const tagAt = at + 4 + (channels === 1 ? 17 : 32)
    const tag = String.fromCharCode(...bytes.subarray(tagAt, tagAt + 4))
    frames.push({ at, bytes: size, rate, kbps, mode, modeExtension: h >>> 4 & 3, mainBegin, parts, gains, types, subblockGains, info: tag === 'Info' || tag === 'Xing' ? tag : null })
    at += size
  }
  if (at !== bytes.length) throw new Error(`${bytes.length - at} bytes left over`)
  return frames
}
