/**
 * An MP3 encoder: MPEG-1 Layer III at a constant bit rate, mono or mid and side. Written here, as every encoder there is to copy
 * (LAME, shine, and their ports) is under the LGPL. The tables of the standard are in `mp3tables.ts`.
 *
 * Each granule of 576 samples goes through the standard's filter bank and MDCT. Where a group of subbands jumps from what was near
 * it (`attackIn`), the granule is three short blocks of 192 instead, so that the noise of coding an attack stays within a few ms of it
 * rather than spreading over the 20 before it, where nothing hides it. Blocks either side take the windows that join long to short.
 *
 * A rough model of hearing says how much noise each scalefactor band can hide: its own sound and that of its neighbours, spread on
 * the Bark scale, but no less than the quietest sound a person hears, and no more than twice what it hid just before, in the block
 * before or in a short block the window before. So a short window that holds the start of an attack is held to the quiet before it,
 * and a rise too slow for short blocks does not smear noise in front of it either. Two channels are written as mid and side, each
 * held to the lower of what left and right can hide, and both switch to short blocks together.
 *
 * The bits of a frame, and some of the reservoir, are shared between its granules by how much each needs. Each band is quantised as
 * coarsely as its masking allows, with scalefactors making up the difference between bands. If that takes more bits than the share,
 * everything is made coarser together. If it takes so few that the reservoir would overflow, everything is made finer. All above
 * 17 kHz is left out.
 *
 * Not done: mixed blocks, intensity stereo, `scfsi`, `preflag`. A file starts 1057 samples late, as nothing tells a player
 * to skip them. The model and its numbers are guesses, and nobody has listened to what it makes.
 */

import { LONG_BANDS, PAIRS, QUADS, SHORT_BANDS, WINDOW, type PairTable } from './mp3tables'

/** The sample rates MPEG-1 has, in the order of the header's index. */
export const MP3_RATES = [44100, 48000, 32000]
const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
/** How far behind its input a decoder's output comes, in samples. */
export const MP3_DELAY = 1057

// ---- the filter bank

/** The analysis window, C[i] = D[i] / 32. */
const C = Float64Array.from(WINDOW, (d) => d / 65536 / 32)
/**
 * The analysis matrix, M[k][i] = cos((2k + 1)(i - 16)π / 64), folded: cos is the same for i - 16 and 16 - i, and the opposite for
 * 64 - (i - 16). So the 64 sums are first gathered into 32, `FOLD` saying where each goes and with which sign, and M is 32 by 32.
 */
const M = new Float64Array(32 * 32)
for (let k = 0; k < 32; k++) for (let c = 0; c < 32; c++) M[k * 32 + c] = Math.cos(((2 * k + 1) * c * Math.PI) / 64)
const FOLD = Array.from({ length: 64 }, (_, i) => {
  const n = Math.abs(i - 16)
  return n > 32 ? -(64 - n) - 1 : n + 1 // 1-based, negative for the opposite sign; 32 itself has cos 0 and is dropped
})
const sine36 = (k: number) => Math.sin((Math.PI / 36) * (k + 0.5))
const sine12 = (k: number) => Math.sin((Math.PI / 12) * (k + 0.5))
/** The windows of the 36 samples of a long block (0), of the one before short blocks (1), and of the one after them (3). */
const WINDOWS = [
  Float64Array.from({ length: 36 }, (_, k) => sine36(k)),
  Float64Array.from({ length: 36 }, (_, k) => (k < 18 ? sine36(k) : k < 24 ? 1 : k < 30 ? sine12(k - 18) : 0)),
  new Float64Array(36),
  Float64Array.from({ length: 36 }, (_, k) => (k < 6 ? 0 : k < 12 ? sine12(k - 6) : k < 18 ? 1 : sine36(k))),
]
/**
 * The MDCT of 12 to 6 of each short window, with the window and 1/3 to undo what the decoder's inverse adds: [k * 12 + i]. The
 * windows lie at 6, 12 and 18 of the 36 samples a long block takes.
 */
const MDCT12 = new Float64Array(6 * 12)
for (let k = 0; k < 6; k++) {
  for (let i = 0; i < 12; i++) MDCT12[k * 12 + i] = (sine12(i) * Math.cos((Math.PI / 24) * (2 * i + 1 + 6) * (2 * k + 1))) / 3
}
/** Where line f of short window w goes in a granule, [w * 192 + f]: the file has them band by band, and each band window by window. */
function shortOrder(rate: number): Int16Array {
  const bands = SHORT_BANDS[rate]
  const at = new Int16Array(576)
  for (let b = 0; b < 13; b++) {
    const width = bands[b + 1] - bands[b]
    for (let w = 0; w < 3; w++) for (let i = 0; i < width; i++) at[w * 192 + bands[b] + i] = 3 * bands[b] + w * width + i
  }
  return at
}
/**
 * The MDCT of 36 to 18 is a DCT-IV of 18 of its input folded: with the four quarters a, b, c, d, of -c reversed - d, then a - b
 * reversed. This is that DCT-IV, with 1/9 to undo what the decoder's inverse adds.
 */
const DCT4 = new Float64Array(18 * 18)
for (let i = 0; i < 18; i++) for (let n = 0; n < 18; n++) DCT4[i * 18 + n] = Math.cos((Math.PI / 18) * (n + 0.5) * (i + 0.5)) / 9
const CI = [-0.6, -0.535, -0.33, -0.185, -0.095, -0.041, -0.0142, -0.0037]
const CS = CI.map((c) => 1 / Math.sqrt(1 + c * c))
const CA = CI.map((c) => c / Math.sqrt(1 + c * c))

/** One channel's filter bank: 576 samples in, 576 frequency lines out, a granule late. */
export class Hybrid {
  private order: Int16Array
  constructor(rate = 48000) {
    this.order = shortOrder(rate)
  }

  /** The last 512 samples, newest first from `off`, written twice so that reading them needs no wrapping round. */
  private x = new Float64Array(1024)
  private off = 0
  private prev = new Float64Array(576)
  private cur = new Float64Array(576)
  private y = new Float64Array(64)
  private folded = new Float64Array(33)
  private z = new Float64Array(36)
  private u = new Float64Array(18)

  /** The lines of a block of the given type: 0 long, 1 start, 2 short, 3 stop. A short block's are in the file's order. */
  granule(input: Float32Array, from: number, xr: Float64Array, type = 0): void {
    const { prev, cur } = this
    this.analyse(input, from, cur)
    this.transform(prev, cur, xr, type)
    this.cur = prev
    this.prev = cur
  }

  /** The polyphase filter bank: the 18 samples of each of the 32 subbands of a granule, [sb * 18 + t]. */
  analyse(input: Float32Array, from: number, cur: Float64Array): void {
    const { x, y, folded } = this
    for (let t = 0; t < 18; t++) {
      this.off = (this.off - 32) & 511
      const off = this.off
      for (let k = 0; k < 32; k++) {
        const at = from + t * 32 + k
        const v = at < input.length ? input[at] : 0
        const w = (off + 31 - k) & 511
        x[w] = v
        x[w + 512] = v
      }
      for (let i = 0; i < 64; i++) {
        let s = 0
        for (let j = i; j < 512; j += 64) s += C[j] * x[off + j]
        y[i] = s
      }
      folded.fill(0)
      for (let i = 0; i < 64; i++) {
        const f = FOLD[i]
        if (f > 0) folded[f - 1] += y[i]
        else folded[-f - 1] -= y[i]
      }
      for (let k = 0; k < 32; k++) {
        let s = 0
        const row = k * 32
        for (let c = 0; c < 32; c++) s += M[row + c] * folded[c]
        cur[k * 18 + t] = k & 1 && t & 1 ? -s : s
      }
    }
  }

  /** The MDCT of the subband samples of two granules, and the alias butterflies. */
  transform(prev: Float64Array, cur: Float64Array, xr: Float64Array, type: number): void {
    const { z, u, order } = this
    const win = WINDOWS[type]
    for (let sb = 0; sb < 32; sb++) {
      const at = sb * 18
      if (type === 2) {
        for (let k = 0; k < 18; k++) {
          z[k] = prev[at + k]
          z[k + 18] = cur[at + k]
        }
        for (let w = 0; w < 3; w++) {
          for (let k = 0; k < 6; k++) {
            let s = 0
            for (let i = 0, row = k * 12, o = 6 + 6 * w; i < 12; i++) s += MDCT12[row + i] * z[o + i]
            xr[order[w * 192 + sb * 6 + k]] = s
          }
        }
        continue
      }
      for (let k = 0; k < 18; k++) {
        z[k] = win[k] * prev[at + k]
        z[k + 18] = win[k + 18] * cur[at + k]
      }
      for (let n = 0; n < 9; n++) {
        u[n] = -z[26 - n] - z[27 + n]
        u[n + 9] = z[n] - z[17 - n]
      }
      for (let i = 0; i < 18; i++) {
        let s = 0
        const row = i * 18
        for (let n = 0; n < 18; n++) s += DCT4[row + n] * u[n]
        xr[at + i] = s
      }
    }
    // the alias butterflies, which a short block goes without
    for (let sb = 1; sb < 32 && type !== 2; sb++) {
      for (let i = 0; i < 8; i++) {
        const u = sb * 18 - 1 - i
        const d = sb * 18 + i
        const bu = xr[u]
        const bd = xr[d]
        xr[u] = bu * CS[i] + bd * CA[i]
        xr[d] = bd * CS[i] - bu * CA[i]
      }
    }
  }
}

// ---- hearing

/** The quietest sound heard at `hz`, in dB SPL (Terhardt). */
function quietest(hz: number): number {
  const f = Math.max(hz, 20) / 1000
  return 3.64 * f ** -0.8 - 6.5 * Math.exp(-0.6 * (f - 3.3) ** 2) + 1e-3 * f ** 4
}
const bark = (hz: number) => 13 * Math.atan(0.00076 * hz) + 3.5 * Math.atan((hz / 7500) ** 2)
/** dB SPL of a sine at full scale. Taken loud, so that quiet passages are not given away. */
const FULL_SCALE = 90
/**
 * The energy of the 576 lines of a long block, or of the 192 of one short window, for each unit of power in the samples. Measured
 * (`test/mp3.test.ts`).
 */
const LINES_PER_POWER = 2

/**
 * The lines of a block, in cells: the 22 bands of a long block, or the 13 of each of the three windows of a short one, band by band and
 * in each band window by window, as the file has them. Each cell has a scalefactor of its own.
 */
interface Layout {
  short: boolean
  /** Where each cell starts in the lines of a granule, and where the last ends. */
  at: readonly number[]
  cells: number
  /** The band of each cell, and its window. */
  band: Int8Array
  window: Int8Array
  bands: number
  /** The noise no one hears in each band, as energy of its lines. */
  floor: Float64Array
  /** How much of each band's sound, per line, masks each other band of the same window, per line. [masked * bands + masker] */
  spread: Float64Array
  /** The first line left out. */
  top: number
  /** The cells whose scalefactors are written in the first size, and those up to where the second size ends. None after. */
  split: readonly [number, number]
}

interface Hearing {
  long: Layout
  short: Layout
}

function layoutOf(rate: number, short: boolean): Layout {
  const edges = short ? SHORT_BANDS[rate] : LONG_BANDS[rate]
  const bands = edges.length - 1
  const hz = (line: number) => ((line + 0.5) * rate) / (short ? 384 : 1152)
  const floor = new Float64Array(bands)
  const z = new Float64Array(bands)
  for (let b = 0; b < bands; b++) {
    let least = Infinity
    for (let i = edges[b]; i < edges[b + 1]; i++) least = Math.min(least, quietest(hz(i)))
    floor[b] = 0.5 * 10 ** ((least - FULL_SCALE) / 10) * LINES_PER_POWER
    z[b] = bark(hz((edges[b] + edges[b + 1]) / 2))
  }
  const spread = new Float64Array(bands * bands)
  for (let b = 0; b < bands; b++) {
    const offset = 12 + 0.25 * z[b]
    for (let j = 0; j < bands; j++) {
      const dz = z[b] - z[j]
      spread[b * bands + j] = 10 ** ((dz >= 0 ? -12 * dz : 27 * dz) / 10 - offset / 10)
    }
  }
  const windows = short ? 3 : 1
  const at: number[] = []
  const band: number[] = []
  const window: number[] = []
  for (let b = 0; b < bands; b++) {
    for (let w = 0; w < windows; w++) {
      at.push(windows * edges[b] + w * (edges[b + 1] - edges[b]))
      band.push(b)
      window.push(w)
    }
  }
  at.push(576)
  // all above 17 kHz is left out, and in a short block the last band, which starts at 15 to 16 kHz and has no scalefactor
  const top = short ? 3 * edges[12] : Math.min(576, Math.floor((Math.min(17000, rate * 0.48) / (rate / 2)) * 576))
  const split: [number, number] = short ? [18, 36] : [11, 21]
  return { short, at, cells: at.length - 1, band: Int8Array.from(band), window: Int8Array.from(window), bands, floor, spread, top, split }
}

const hearings = new Map<number, Hearing>()
function hearingAt(rate: number): Hearing {
  let h = hearings.get(rate)
  if (!h) hearings.set(rate, (h = { long: layoutOf(rate, false), short: layoutOf(rate, true) }))
  return h
}

/** How much more noise a band may hide than it did just before: in the long block before, or the short window before. */
const RISE = 2

/**
 * How much noise each cell of a granule can hide, as energy of its lines. `before` is what the block before could hide, as energy
 * for each of the 576 lines of a long block, and is changed to what this one can. A short window has as much energy as a long block
 * in a third of the lines, so a cell of one is held to what the lines of the long block it spans could hide.
 */
function masking(L: Layout, xr: Float64Array, before: Float64Array, out: Float64Array): void {
  const { at, cells, band, window, bands, spread, floor } = L
  const density = new Float64Array(cells)
  for (let c = 0; c < cells; c++) {
    let e = 0
    for (let i = at[c]; i < at[c + 1]; i++) e += xr[i] * xr[i]
    density[c] = e / (at[c + 1] - at[c])
  }
  const step = L.short ? 3 : 1
  for (let c = 0; c < cells; c++) {
    let m = 0
    const row = band[c] * bands
    for (let j = window[c]; j < cells; j += step) m += density[j] * spread[row + band[j]]
    out[c] = Math.max(m * (at[c + 1] - at[c]), floor[band[c]])
  }
  /** The lines of a long block that cell c spans: in a short block, those of its band in all three windows. */
  const span = (c: number): [number, number] => (L.short ? [at[c - window[c]], at[c - window[c] + 3]] : [at[c], at[c + 1]])
  for (let c = 0; c < cells; c++) {
    let held: number
    if (window[c] > 0) held = out[c - 1]
    else {
      held = 0
      const [from, to] = span(c)
      for (let i = from; i < to; i++) held += before[i]
    }
    out[c] = Math.max(floor[band[c]], Math.min(out[c], RISE * held))
  }
  // what the last window, or the block, could hide, for the next
  for (let c = 0; c < cells; c++) {
    if (L.short && window[c] !== 2) continue
    const [from, to] = span(c)
    for (let i = from; i < to; i++) before[i] = out[c] / (to - from)
  }
}

// ---- where to use short blocks

/** Subbands heard together for attacks: an octave each from 750 Hz up at 48 kHz, and the two below that by themselves. */
const GROUPS = [[0, 1], [1, 2], [2, 4], [4, 8], [8, 16], [16, 32]]
/**
 * How many times the energy of a group in 6 subband samples must be what was there in either of the 6 before, to be an attack. What
 * was there is the group's own energy and a tenth of its neighbours', as a sound moving from one group to the next is no attack.
 */
const ATTACK = 10
const NEIGHBOURS = 0.1
/** The energy of a group in 6 subband samples below which nothing is an attack: 6 samples of about -60 dB. */
const STILL = 6e-6

/**
 * Whether block g, made from the subband samples of granules g - 1 and g, would hold an attack in its short windows. Its 36 samples a
 * subband are in pieces of 6, and the windows hold pieces 1 to 4: an attack in piece 1 is also in the block before's piece 4, and one
 * in piece 5 in the next one's 2, so only 2 to 4 are looked at here. Each group is compared with what was near it, as an attack
 * matters where there was little sound before it to hide the noise.
 */
function attackIn(prev: Float64Array, cur: Float64Array): boolean {
  const n = GROUPS.length
  const e = new Float64Array(n * 5) // [group * 5 + piece]
  GROUPS.forEach(([lo, hi], j) => {
    for (let sb = lo; sb < hi; sb++) {
      for (let t = 0; t < 30; t++) {
        const v = t < 18 ? prev[sb * 18 + t] : cur[sb * 18 + t - 18]
        e[j * 5 + Math.floor(t / 6)] += v * v
      }
    }
  })
  const near = (j: number, k: number) => e[j * 5 + k] + NEIGHBOURS * ((j > 0 ? e[(j - 1) * 5 + k] : 0) + (j < n - 1 ? e[(j + 1) * 5 + k] : 0))
  for (let j = 0; j < n; j++) {
    for (let k = 2; k <= 4; k++) {
      const now = e[j * 5 + k]
      if (now > STILL && now > ATTACK * Math.max(near(j, k - 1), near(j, k - 2))) return true
    }
  }
  return false
}

/**
 * The type of the block after one of type `last`, 0 long, 1 start, 2 short, 3 stop, given whether it and the one after hold an
 * attack. After a start comes a short block, and after a short one another or a stop, which an attack never follows at once.
 */
const typeAfter = (last: number, now: boolean, next: boolean): number => (now || (last === 2 && next) ? 2 : last === 2 ? 3 : next ? 1 : 0)

// ---- quantising

const POW43 = Float64Array.from({ length: 8208 }, (_, i) => i ** (4 / 3))
/** The largest value a line can have: 15 and 13 bits more. */
const BIGGEST = 15 + 8191
/**
 * Scalefactor sizes for each `scalefac_compress`: bits for bands 0 to 10 of a long block and for 11 to 20, or for bands 0 to 5 of a
 * short one and for 6 to 11.
 */
const SLEN = [[0, 0], [0, 1], [0, 2], [0, 3], [3, 0], [1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [4, 2], [4, 3]]

/** Lines at quantiser step `q` (in quarter powers of two, as `global_gain` less twice the scalefactor). */
function quantise(xr34: Float64Array, from: number, to: number, q: number, out: Int32Array): void {
  const s = 2 ** (-0.1875 * (q - 210))
  for (let i = from; i < to; i++) out[i] = Math.floor(xr34[i] * s + 0.4054)
}
function noiseOf(xr: Float64Array, ix: Int32Array, from: number, to: number, q: number): number {
  const step = 2 ** (0.25 * (q - 210))
  let n = 0
  for (let i = from; i < to; i++) {
    const d = Math.abs(xr[i]) - POW43[ix[i]] * step
    n += d * d
  }
  return n
}
/** The finest step at which no line of a band is too big to write. */
function finest(most34: number): number {
  return most34 > 0 ? Math.ceil(210 + Math.log2((most34 + 0.4054) / (BIGGEST + 0.5)) / 0.1875) + 1 : 0
}
/** The step at which every line of a band is zero. */
function zeroAt(most34: number): number {
  return most34 > 0 ? Math.ceil(210 + Math.log2(most34 / 0.5946) / 0.1875) + 1 : 0
}

// ---- Huffman coding

interface Coding {
  bits: number
  bigValues: number
  count1: number
  tables: [number, number, number]
  region0: number
  region1: number
  count1Table: number
}

/** Bits of a band a table cannot write: finite, so that sums of them can still be taken apart. */
const NO_FIT = 1e7
const LIN16 = [1, 2, 3, 4, 6, 8, 10, 13]
const LIN24 = [4, 5, 6, 7, 8, 9, 11, 13]

/** Bits for pairs from..to with a table without linbits, or Infinity if a value does not fit. */
function pairBits(ix: Int32Array, from: number, to: number, t: PairTable): number {
  const { size, lens } = t
  let bits = 0
  for (let i = from; i < to; i += 2) {
    const x = ix[i]
    const y = ix[i + 1]
    if (x >= size || y >= size) return Infinity
    bits += lens[x * size + y] + (x ? 1 : 0) + (y ? 1 : 0)
  }
  return bits
}
/** Bits for the codes and signs of pairs with a 16 by 16 table and linbits, and how many values needed linbits. */
function bigBits(ix: Int32Array, from: number, to: number, lens: readonly number[]): [number, number] {
  let bits = 0
  let over = 0
  for (let i = from; i < to; i += 2) {
    const x = ix[i]
    const y = ix[i + 1]
    bits += lens[(x > 15 ? 15 : x) * 16 + (y > 15 ? 15 : y)] + (x ? 1 : 0) + (y ? 1 : 0)
    if (x >= 15) over++
    if (y >= 15) over++
  }
  return [bits, over]
}
/** For each value, the first linbits in a list that can hold it. */
const linFor = (list: number[]) => Int8Array.from({ length: BIGGEST + 1 }, (_, m) => list.findIndex((l) => 15 + 2 ** l - 1 >= m))
const L16 = linFor(LIN16)
const L24 = linFor(LIN24)
/** The tables of the standard's sizes, for the largest value of a region up to 15. */
const CLASS = [[], [1], [2, 3], [5, 6], [7, 8, 9], [7, 8, 9], [10, 11, 12], [10, 11, 12], ...Array(8).fill([13, 15])] as number[][]
/** Those, and the next size up, which is now and then shorter. */
const TRY = CLASS.map((c, m) => [...c, ...(CLASS.slice(m + 1).find((d) => d[0] !== c[0]) ?? [])])

/** Where the quadruples start and the zeros begin: the big values end at the first. */
function extent(ix: Int32Array): [number, number] {
  let end = 576
  while (end > 0 && ix[end - 1] === 0) end--
  if (end & 1) end++
  let start = end
  while (start >= 4 && ix[start - 1] <= 1 && ix[start - 2] <= 1 && ix[start - 3] <= 1 && ix[start - 4] <= 1) start -= 4
  return [start, end]
}
function quadBits(ix: Int32Array, start: number, end: number): [number, number] {
  let a = 0
  let b = 0
  for (let i = start; i < end; i += 4) {
    const v = ix[i] * 8 + ix[i + 1] * 4 + ix[i + 2] * 2 + ix[i + 3]
    const signs = ix[i] + ix[i + 1] + ix[i + 2] + ix[i + 3]
    a += QUADS[0].lens[v] + signs
    b += QUADS[1].lens[v] + signs
  }
  return [a, b]
}
/** Bits for lines from..to with the obvious tables for their largest value. */
function regionBits(ix: Int32Array, from: number, to: number): number {
  let m = 0
  for (let i = from; i < to; i++) if (ix[i] > m) m = ix[i]
  if (!m) return 0
  if (m <= 15) return Math.min(...CLASS[m].map((t) => pairBits(ix, from, to, PAIRS[t]!)))
  const [c16, n] = bigBits(ix, from, to, PAIRS[16]!.lens)
  const [c24] = bigBits(ix, from, to, PAIRS[24]!.lens)
  return Math.min(c16 + LIN16[L16[m]] * n, c24 + LIN24[L24[m]] * n)
}
/** About as many bits as `code` will find, never fewer, for much less work: the regions are divided by rule of thumb. */
function quickBits(ix: Int32Array, bands: readonly number[]): number {
  const [start, end] = extent(ix)
  const [a, b] = quadBits(ix, start, end)
  let bits = Math.min(a, b)
  if (!start) return bits
  let nb = 0
  while (nb < 22 && bands[nb] < start) nb++
  const r0 = Math.min(15, Math.max(0, Math.round(nb / 3) - 1))
  const r1 = Math.min(7, 20 - r0, Math.max(0, Math.round((2 * nb) / 3) - r0 - 2))
  const b1 = Math.min(start, bands[r0 + 1])
  const b2 = Math.min(start, bands[r0 + r1 + 2])
  bits += regionBits(ix, 0, b1) + regionBits(ix, b1, b2) + regionBits(ix, b2, start)
  return bits
}

/** The best table for lines from..to, and its bits. */
function bestTable(ix: Int32Array, from: number, to: number): [number, number] {
  let m = 0
  for (let i = from; i < to; i++) if (ix[i] > m) m = ix[i]
  if (!m) return [0, 0]
  let best = Infinity
  let table = 0
  if (m <= 15) {
    for (const t of TRY[m]) {
      const bits = pairBits(ix, from, to, PAIRS[t]!)
      if (bits < best) { best = bits; table = t }
    }
  }
  if (m >= 15) {
    const [c16, n] = bigBits(ix, from, to, PAIRS[16]!.lens)
    const [c24] = bigBits(ix, from, to, PAIRS[24]!.lens)
    const b16 = c16 + LIN16[L16[m]] * n
    if (b16 < best) { best = b16; table = 16 + L16[m] }
    const b24 = c24 + LIN24[L24[m]] * n
    if (b24 < best) { best = b24; table = 24 + L24[m] }
  }
  return [table, best]
}

/** Where the big values of a block that switches windows are divided: at line 36, and into two regions only. */
const SWITCHED = 36

/** As `code`, for a block that switches windows, whose regions are fixed. */
function codeSwitched(ix: Int32Array): Coding {
  const [start, end] = extent(ix)
  const [a, b] = quadBits(ix, start, end)
  const result: Coding = { bits: Math.min(a, b), bigValues: start / 2, count1: (end - start) / 4, tables: [0, 0, 0], region0: 0, region1: 0, count1Table: b < a ? 1 : 0 }
  if (!start) return result
  const cut = Math.min(SWITCHED, start)
  const [t0, c0] = bestTable(ix, 0, cut)
  const [t1, c1] = bestTable(ix, cut, start)
  result.tables = [t0, t1, 0]
  result.bits += c0 + c1
  return result
}
/** As `quickBits`, for a block that switches windows. */
function quickSwitched(ix: Int32Array): number {
  const [start, end] = extent(ix)
  const [a, b] = quadBits(ix, start, end)
  const cut = Math.min(SWITCHED, start)
  return Math.min(a, b) + regionBits(ix, 0, cut) + regionBits(ix, cut, start)
}

/**
 * How the lines of one granule are best written: where the big values, the quadruples and the zeros are, which tables, and where
 * the regions are divided. Every division the side information allows is tried, by band.
 */
function code(ix: Int32Array, bands: readonly number[]): Coding {
  const [start, end] = extent(ix)
  const [a, b] = quadBits(ix, start, end)
  const count1Table = b < a ? 1 : 0
  const result: Coding = { bits: Math.min(a, b), bigValues: start / 2, count1: (end - start) / 4, tables: [0, 0, 0], region0: 0, region1: 0, count1Table }
  if (!start) return result

  // per band of the big values: its largest value, and its bits in each table
  let nb = 0
  while (nb < 22 && bands[nb] < start) nb++
  const most = new Int32Array(nb)
  const smalls = new Map<number, Float64Array>()
  /** Bits of bands 0 to s - 1 in table t, worked out the first time a region could use it. */
  const small = (t: number): Float64Array => {
    let sums = smalls.get(t)
    if (sums) return sums
    sums = new Float64Array(nb + 1)
    const table = PAIRS[t]!
    for (let s = 0; s < nb; s++) {
      sums[s + 1] = sums[s] + (most[s] < table.size ? pairBits(ix, bands[s], Math.min(bands[s + 1], start), table) : NO_FIT)
    }
    smalls.set(t, sums)
    return sums
  }
  const b16 = new Float64Array(nb + 1)
  const b24 = new Float64Array(nb + 1)
  const over = new Float64Array(nb + 1)
  for (let s = 0; s < nb; s++) {
    const from = bands[s]
    const to = Math.min(bands[s + 1], start)
    let m = 0
    for (let i = from; i < to; i++) if (ix[i] > m) m = ix[i]
    most[s] = m
    const [c16, o] = bigBits(ix, from, to, PAIRS[16]!.lens)
    const [c24] = bigBits(ix, from, to, PAIRS[24]!.lens)
    b16[s + 1] = b16[s] + c16
    b24[s + 1] = b24[s] + c24
    over[s + 1] = over[s] + o
  }
  /** The best table for bands s0..s1 of the big values, and its bits. */
  const region = (s0: number, s1: number): [number, number] => {
    if (s1 <= s0) return [0, 0]
    let m = 0
    for (let s = s0; s < s1; s++) if (most[s] > m) m = most[s]
    if (!m) return [0, 0]
    let best = Infinity
    let table = 0
    if (m <= 15) {
      for (const t of TRY[m]) {
        const sums = small(t)
        const bits = sums[s1] - sums[s0]
        if (bits < best && bits < NO_FIT) { best = bits; table = t }
      }
    }
    const n = over[s1] - over[s0]
    const l16 = L16[m]
    const l24 = L24[m]
    if (m > 15 || n) {
      const c16 = b16[s1] - b16[s0] + LIN16[l16] * n
      if (c16 < best) { best = c16; table = 16 + l16 }
      const c24 = b24[s1] - b24[s0] + LIN24[l24] * n
      if (c24 < best) { best = c24; table = 24 + l24 }
    }
    return [table, best]
  }
  const last = new Map<number, [number, number]>()
  const toEnd = (s0: number) => {
    let r = last.get(s0)
    if (!r) last.set(s0, (r = region(s0, nb)))
    return r
  }
  let best = Infinity
  for (let r0 = 0; r0 < 16; r0++) {
    const e0 = Math.min(r0 + 1, nb)
    const [t0, c0] = region(0, e0)
    for (let r1 = 0; r1 < 8; r1++) {
      if (r0 + r1 + 2 > 22) break
      const e1 = Math.min(r0 + r1 + 2, nb)
      const [t1, c1] = region(e0, e1)
      const [t2, c2] = toEnd(e1)
      if (c0 + c1 + c2 < best) {
        best = c0 + c1 + c2
        result.tables = [t0, t1, t2]
        result.region0 = r0
        result.region1 = r1
      }
      if (e1 === nb) break
    }
    if (e0 === nb) break
  }
  result.bits += best
  return result
}

// ---- writing

class Bits {
  bytes = new Uint8Array(1 << 16)
  length = 0
  /** The lowest `n` bits of `value`, the highest first. `n` is at most 24. */
  put(value: number, n: number): void {
    while ((this.length + n) >> 3 >= this.bytes.length) {
      const more = new Uint8Array(this.bytes.length * 2)
      more.set(this.bytes)
      this.bytes = more
    }
    while (n > 0) {
      const free = 8 - (this.length & 7)
      const take = free < n ? free : n
      this.bytes[this.length >> 3] |= ((value >>> (n - take)) & ((1 << take) - 1)) << (free - take)
      this.length += take
      n -= take
    }
  }
  align(): void {
    this.length = (this.length + 7) & ~7
  }
  get byteLength(): number {
    return (this.length + 7) >> 3
  }
}

interface Granule {
  /** The block: 0 long, 1 start, 2 short, 3 stop. */
  type: number
  ix: Int32Array
  signs: Float64Array
  coding: Coding
  globalGain: number
  /** How much finer each short window is, in steps of 8, or zeros. */
  subblockGain: number[]
  /** A scalefactor for each cell. */
  sf: Int32Array
  split: readonly [number, number]
  compress: number
  part2: number
}

function writeGranule(out: Bits, g: Granule, bands: readonly number[]): void {
  const [s1, s2] = SLEN[g.compress]
  const [n1, n2] = g.split
  for (let c = 0; c < n1; c++) out.put(g.sf[c], s1)
  for (let c = n1; c < n2; c++) out.put(g.sf[c], s2)
  const { ix, signs, coding } = g
  const bounds = g.type
    ? [SWITCHED, 576, 576]
    : [bands[Math.min(coding.region0 + 1, 22)], bands[Math.min(coding.region0 + coding.region1 + 2, 22)], 576]
  for (let i = 0, r = 0; i < coding.bigValues * 2; i += 2) {
    while (i >= bounds[r]) r++
    const tn = coding.tables[r]
    if (!tn) continue
    const t = PAIRS[tn]!
    const x = ix[i]
    const y = ix[i + 1]
    if (t.linbits) {
      const cx = x > 15 ? 15 : x
      const cy = y > 15 ? 15 : y
      out.put(t.bits[cx * 16 + cy], t.lens[cx * 16 + cy])
      if (x >= 15) out.put(x - 15, t.linbits)
      if (x) out.put(signs[i] < 0 ? 1 : 0, 1)
      if (y >= 15) out.put(y - 15, t.linbits)
      if (y) out.put(signs[i + 1] < 0 ? 1 : 0, 1)
    } else {
      out.put(t.bits[x * t.size + y], t.lens[x * t.size + y])
      if (x) out.put(signs[i] < 0 ? 1 : 0, 1)
      if (y) out.put(signs[i + 1] < 0 ? 1 : 0, 1)
    }
  }
  const quads = QUADS[coding.count1Table]
  for (let n = 0, i = coding.bigValues * 2; n < coding.count1; n++, i += 4) {
    const v = ix[i] * 8 + ix[i + 1] * 4 + ix[i + 2] * 2 + ix[i + 3]
    out.put(quads.bits[v], quads.lens[v])
    for (let k = 0; k < 4; k++) if (ix[i + k]) out.put(signs[i + k] < 0 ? 1 : 0, 1)
  }
}

function writeSide(out: Bits, g: Granule): void {
  const c = g.coding
  out.put(g.part2 + c.bits, 12)
  out.put(c.bigValues, 9)
  out.put(g.globalGain, 8)
  out.put(g.compress, 4)
  if (g.type) {
    out.put(1, 1) // window switching
    out.put(g.type, 2)
    out.put(0, 1) // not mixed
    out.put(c.tables[0], 5)
    out.put(c.tables[1], 5)
    for (const s of g.subblockGain) out.put(s, 3)
  } else {
    out.put(0, 1)
    for (const t of c.tables) out.put(t, 5)
    out.put(c.region0, 4)
    out.put(c.region1, 3)
  }
  out.put(0, 1) // preflag
  out.put(0, 1) // scalefac_scale
  out.put(c.count1Table, 1)
}

// ---- one granule of one channel

/** Roughly how many bits a granule needs to keep its noise hidden: a bit for each halving of the noise in each line, and a few. */
function need(xr: Float64Array, allowed: Float64Array, L: Layout): number {
  let bits = 30
  for (let c = 0; c < L.cells; c++) {
    let e = 0
    for (let i = L.at[c]; i < Math.min(L.at[c + 1], L.top); i++) e += xr[i] * xr[i]
    if (e > allowed[c]) bits += (L.at[c + 1] - L.at[c]) * 0.5 * Math.log2(e / allowed[c])
  }
  return bits
}

/** How far a short window can be made finer than the granule, with its subblock gain at most, in quarter powers of two. */
const MOST_SUBBLOCK = 8 * 7

/**
 * Quantises a block of the given type within `budget` bits, as coarsely as the masking allows if that fits, but finer if that would
 * leave fewer than `spend` bits used, as the reservoir is full. Each cell is quantised at the granule's step, less twice its
 * scalefactor, and in a short block less eight times its window's subblock gain.
 */
function quantiseGranule(xr: Float64Array, allowed: Float64Array, h: Hearing, type: number, budget: number, spend: number): Granule {
  const L = type === 2 ? h.short : h.long
  const { at, cells, window, split } = L
  const bands = h.long.at
  const mostSf = (c: number) => (c < split[0] ? 15 : c < split[1] ? 7 : 0)
  const coding = (ix: Int32Array) => (type ? codeSwitched(ix) : code(ix, bands))
  const quick = (ix: Int32Array) => (type ? quickSwitched(ix) : quickBits(ix, bands))
  const xr34 = new Float64Array(576)
  const signs = new Float64Array(576)
  for (let i = 0; i < L.top; i++) {
    const a = Math.abs(xr[i])
    xr34[i] = Math.sqrt(a * Math.sqrt(a))
    signs[i] = xr[i]
  }
  const ix = new Int32Array(576)
  const sf = new Int32Array(cells)
  const subblockGain = [0, 0, 0]
  const granule = (ix: Int32Array, globalGain: number, compress: number, part2: number): Granule =>
    ({ type, ix, signs, coding: coding(ix), globalGain, subblockGain, sf, split, compress, part2 })
  const quiet = (): Granule => {
    sf.fill(0)
    subblockGain.fill(0)
    return granule(new Int32Array(576), 210, 0, 0)
  }
  const most34 = new Float64Array(cells)
  let loudest = 0
  for (let c = 0; c < cells; c++) {
    for (let i = at[c]; i < at[c + 1]; i++) if (xr34[i] > most34[c]) most34[c] = xr34[i]
    loudest = Math.max(loudest, most34[c])
  }
  if (!loudest) return quiet()

  // the coarsest step for each cell that keeps its noise hidden
  const wants = new Float64Array(cells)
  const least = new Int32Array(cells)
  let coarsest = -Infinity
  let lowest = 0
  for (let c = 0; c < cells; c++) {
    least[c] = Math.max(0, finest(most34[c]))
    lowest = Math.max(lowest, least[c])
    const from = at[c]
    const to = at[c + 1]
    let energy = 0
    for (let i = from; i < to; i++) energy += xr[i] * xr[i]
    if (!most34[c] || energy <= allowed[c]) { wants[c] = Infinity; continue }
    let lo = least[c]
    let hi = zeroAt(most34[c])
    quantise(xr34, from, to, lo, ix)
    if (noiseOf(xr, ix, from, to, lo) > allowed[c]) hi = lo
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      quantise(xr34, from, to, mid, ix)
      if (noiseOf(xr, ix, from, to, mid) <= allowed[c]) lo = mid
      else hi = mid
    }
    wants[c] = lo
    coarsest = Math.max(coarsest, lo)
  }
  // the granule's step: as coarse as any cell wants, if every other can be made as fine as it wants from there
  const reach = L.short ? MOST_SUBBLOCK : 0
  let gain = coarsest === -Infinity ? Math.max(...Array.from(most34, zeroAt)) : coarsest
  for (let c = 0; c < cells; c++) if (wants[c] !== Infinity) gain = Math.min(gain, wants[c] + reach + 2 * mostSf(c))
  gain = Math.max(0, Math.min(255, Math.max(gain, lowest)))
  if (L.short) {
    // each window as little finer as lets its cells' scalefactors do the rest, but never so fine that a line is too big to write
    for (let w = 0; w < 3; w++) {
      let s = 0
      let room = 7
      for (let c = w; c < cells; c += 3) {
        if (wants[c] !== Infinity) s = Math.max(s, Math.ceil((gain - wants[c] - 2 * mostSf(c)) / 8))
        if (most34[c]) room = Math.min(room, Math.floor((gain - least[c]) / 8))
      }
      subblockGain[w] = Math.max(0, Math.min(s, room))
    }
  }
  for (let c = 0; c < cells; c++) {
    if (wants[c] === Infinity) continue
    const base = gain - 8 * subblockGain[window[c]]
    let s = Math.max(0, Math.min(mostSf(c), Math.ceil((base - wants[c]) / 2)))
    while (s > 0 && base - 2 * s < least[c]) s--
    sf[c] = s
  }
  const offset = (c: number) => 8 * subblockGain[window[c]] + 2 * sf[c]

  const part2Of = () => {
    let m1 = 0
    let m2 = 0
    for (let c = 0; c < split[0]; c++) m1 = Math.max(m1, sf[c])
    for (let c = split[0]; c < split[1]; c++) m2 = Math.max(m2, sf[c])
    const n1 = split[0]
    const n2 = split[1] - split[0]
    let compress = 0
    let part2 = Infinity
    for (let c = 0; c < 16; c++) {
      const [s1, s2] = SLEN[c]
      if (m1 < 2 ** s1 && m2 < 2 ** s2 && n1 * s1 + n2 * s2 < part2) { part2 = n1 * s1 + n2 * s2; compress = c }
    }
    return [part2, compress]
  }
  /** About how many bits it takes at `g`. Never fewer than `finish` will use. */
  const attempt = (g: number): number => {
    for (let c = 0; c < cells; c++) quantise(xr34, at[c], at[c + 1], g - offset(c), ix)
    return part2Of()[0] + quick(ix)
  }
  const finish = (g: number): Granule => {
    for (let c = 0; c < cells; c++) quantise(xr34, at[c], at[c + 1], g - offset(c), ix)
    const [part2, compress] = part2Of()
    return granule(ix, g, compress, part2)
  }
  const bits = attempt(gain)
  if (bits <= budget) {
    if (bits >= spend) return finish(gain)
    // bits that would be thrown away otherwise: finer everywhere, up to as many as that
    let fine = 0
    for (let c = 0; c < cells; c++) fine = Math.max(fine, least[c] + offset(c))
    let pass = gain
    let fail = fine - 1
    while (pass - fail > 1) {
      const mid = (pass + fail) >> 1
      if (attempt(mid) <= spend) pass = mid
      else fail = mid
    }
    return finish(pass)
  }
  // too many bits: coarser everywhere, keeping the shape the scalefactors give
  let fail = gain
  let pass = 255
  if (attempt(255) > budget) {
    sf.fill(0)
    subblockGain.fill(0)
    fail = lowest - 1
    if (attempt(255) > budget) return quiet()
  }
  while (pass - fail > 1) {
    const mid = (pass + fail) >> 1
    if (attempt(mid) <= budget) pass = mid
    else fail = mid
  }
  return finish(pass)
}

// ---- the file

/** Bits kept in the reservoir for attacks, and spent on the granules before them if there are more. */
const KEEP = 3000

export interface Mp3 {
  bytes: Uint8Array<ArrayBuffer>
  sampleRate: number
  kbps: number
  frames: number
}

/**
 * MP3 of one or two channels of samples between -1 and 1. Two are written as mid and side. A sample rate MPEG-1 does not have is
 * changed to one it has first. `short` false keeps every block long, which is only there to measure what short ones do.
 */
export function encodeMp3(sides: Float32Array[], sampleRate: number, kbps?: number, short = true): Mp3 {
  if (sides.length < 1 || sides.length > 2) throw new Error('MP3 is one channel or two')
  const rate = rateFor(sampleRate)
  const input = rate === sampleRate ? sides : sides.map((s) => resample(s, sampleRate, rate))
  const stereo = input.length === 2
  const bitrate = kbps ?? (stereo ? 256 : 160)
  const index = KBPS.indexOf(bitrate)
  if (index < 1) throw new Error(`MPEG-1 has no ${bitrate} kbit/s`)
  const h = hearingAt(rate)
  const channels = input.length
  const sideBytes = stereo ? 32 : 17
  const n = input[0].length
  const frames = Math.ceil((n + MP3_DELAY) / 1152)
  const blocks = 2 * frames

  const filters = input.map(() => new Hybrid(rate))
  // the subband samples of granules g - 1, g and g + 1: the type of block g depends on whether block g + 1 holds an attack
  const subs = input.map((x, ch) => {
    const ring = [new Float64Array(576), new Float64Array(576), new Float64Array(576)]
    filters[ch].analyse(x, 0, ring[1])
    filters[ch].analyse(x, 576, ring[2])
    return ring
  })
  let attackNow = false
  let lastType = 0
  const xr = input.map(() => new Float64Array(576))
  const allowed = input.map(() => new Float64Array(39))
  const before = input.map(() => new Float64Array(576).fill(Infinity))
  const main = new Bits()
  const heads: Uint8Array[] = []
  const slots: number[] = []
  let slotted = 0
  let remainder = 0
  const perFrame = 144000 * bitrate

  for (let f = 0; f < frames; f++) {
    remainder += perFrame % rate
    const padding = remainder >= rate ? 1 : 0
    if (padding) remainder -= rate
    const frameBytes = Math.floor(perFrame / rate) + padding
    const slot = frameBytes - 4 - sideBytes
    let gap = slotted - main.byteLength
    if (gap > 511) {
      main.length += (gap - 511) * 8
      gap = 511
    }
    main.align()
    const mainBegin = gap
    // both granules of every channel first, to share the frame's bits by what each needs
    const lines: Float64Array[] = []
    const allowing: Float64Array[] = []
    const kinds: number[] = []
    for (let gr = 0; gr < 2; gr++) {
      const g = 2 * f + gr
      const attackNext = short && g + 1 < blocks && subs.some((ring) => attackIn(ring[1], ring[2]))
      const type = (lastType = typeAfter(lastType, attackNow, attackNext))
      attackNow = attackNext
      const L = type === 2 ? h.short : h.long
      for (let ch = 0; ch < channels; ch++) {
        const ring = subs[ch]
        filters[ch].transform(ring[0], ring[1], xr[ch], type)
        const used = ring.shift()!
        filters[ch].analyse(input[ch], (g + 2) * 576, used)
        ring.push(used)
      }
      for (let ch = 0; ch < channels; ch++) {
        masking(L, xr[ch], before[ch], allowed[ch])
      }
      if (stereo) {
        const [l, r] = xr
        for (let i = 0; i < 576; i++) {
          const m = (l[i] + r[i]) * Math.SQRT1_2
          r[i] = (l[i] - r[i]) * Math.SQRT1_2
          l[i] = m
        }
        for (let c = 0; c < L.cells; c++) allowed[0][c] = allowed[1][c] = Math.min(allowed[0][c], allowed[1][c])
      }
      for (let ch = 0; ch < channels; ch++) {
        lines.push(xr[ch].slice())
        allowing.push(allowed[ch].slice())
        kinds.push(type)
      }
    }
    const needs = lines.map((x, k) => need(x, allowing[k], kinds[k] === 2 ? h.short : h.long))
    const pool = (gap + slot) * 8 - 7
    // this frame's bits and some of the reservoir, of which as much must be used as would not fit in the reservoir after
    let offer = Math.min(pool, slot * 8 + 0.6 * gap * 8)
    let owed = Math.max(0, pool - KEEP)
    let wanted = needs.reduce((a, v) => a + v, 0)
    const granules: Granule[] = []
    lines.forEach((x, k) => {
      const share = needs[k] / wanted
      const budget = Math.max(0, Math.floor(Math.min(4095, offer * share)))
      const g = quantiseGranule(x, allowing[k], h, kinds[k], budget, Math.min(budget, owed * share))
      const used = g.part2 + g.coding.bits
      offer -= used
      owed = Math.max(0, owed - used)
      wanted -= needs[k]
      granules.push(g)
    })
    for (const g of granules) writeGranule(main, g, h.long.at)
    main.align()
    if (main.byteLength > slotted + slot) throw new Error('MP3 frame overflowed')

    const head = new Bits()
    head.put(0xfff, 12)
    head.put(1, 1) // MPEG-1
    head.put(1, 2) // layer III
    head.put(1, 1) // no CRC
    head.put(index, 4)
    head.put(MP3_RATES.indexOf(rate), 2)
    head.put(padding, 1)
    head.put(0, 1)
    head.put(stereo ? 1 : 3, 2) // joint stereo, or mono
    head.put(stereo ? 2 : 0, 2) // mid and side, no intensity
    head.put(0, 4) // not copyright, a copy, no emphasis
    head.put(mainBegin, 9)
    head.put(0, stereo ? 3 : 5)
    head.put(0, 4 * channels) // scfsi
    for (const g of granules) writeSide(head, g)
    heads.push(head.bytes.slice(0, 4 + sideBytes))
    slots.push(slot)
    slotted += slot
  }

  // an Info frame first, for players to find the length by
  const infoBytes = Math.floor(perFrame / rate)
  const total = infoBytes + heads.reduce((s, hd, i) => s + hd.length + slots[i], 0)
  const out = new Uint8Array(total)
  const v = new DataView(out.buffer)
  out.set(heads[0].subarray(0, 4), 0)
  out[2] &= ~0x02 // no padding
  const tag = 4 + sideBytes
  ;[...'Info'].forEach((c, i) => (out[tag + i] = c.charCodeAt(0)))
  v.setUint32(tag + 4, 3) // frames and bytes
  v.setUint32(tag + 8, frames)
  v.setUint32(tag + 12, total)
  let at = infoBytes
  let from = 0
  for (let f = 0; f < frames; f++) {
    out.set(heads[f], at)
    at += heads[f].length
    out.set(main.bytes.subarray(from, Math.min(from + slots[f], main.byteLength)), at)
    at += slots[f]
    from += slots[f]
  }
  return { bytes: out, sampleRate: rate, kbps: bitrate, frames }
}

/** The MPEG-1 rate a recording is written at: its own, or one it divides or is a multiple of, or else 48 000 or 32 000. */
export function rateFor(sampleRate: number): number {
  if (MP3_RATES.includes(sampleRate)) return sampleRate
  const fits = [44100, 48000, 32000].find((r) => (sampleRate > r ? sampleRate % r === 0 : r % sampleRate === 0))
  return fits ?? (sampleRate < 32000 ? 32000 : 48000)
}

/** Samples at another rate, through a windowed sinc that also keeps out what the new rate cannot hold. */
export function resample(x: Float32Array, from: number, to: number): Float32Array<ArrayBuffer> {
  const ratio = to / from
  const cut = Math.min(1, ratio) * 0.95
  const half = Math.ceil(16 / cut)
  const out = new Float32Array(Math.round(x.length * ratio))
  for (let j = 0; j < out.length; j++) {
    const t = j / ratio
    const c = Math.floor(t)
    let s = 0
    for (let k = c - half + 1; k <= c + half; k++) {
      if (k < 0 || k >= x.length) continue
      const d = t - k
      const w = 0.5 + 0.5 * Math.cos((Math.PI * d) / half)
      const a = cut * d
      s += x[k] * w * cut * (a === 0 ? 1 : Math.sin(Math.PI * a) / (Math.PI * a))
    }
    out[j] = s
  }
  return out
}
