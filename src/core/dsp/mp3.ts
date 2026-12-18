/**
 * An MP3 encoder: MPEG-1 Layer III at a constant bit rate, mono or mid and side, long blocks only. Written here, as every
 * encoder there is to copy (LAME, shine, and their ports) is under the LGPL. The tables of the standard are in `mp3tables.ts`.
 *
 * Each granule of 576 samples goes through the standard's filter bank and MDCT. A rough model of hearing says how much noise each
 * scalefactor band can hide: its own sound and that of its neighbours, spread on the Bark scale, but no less than the quietest sound
 * a person hears, and no more than twice what it hid in the granule before, so that an attack does not smear noise in front of it.
 * Two channels are written as mid and side, each held to the lower of what left and right can hide.
 *
 * The bits of a frame, and some of the reservoir, are shared between its granules by how much each needs. Each band is quantised as
 * coarsely as its masking allows, with scalefactors making up the difference between bands. If that takes more bits than the share,
 * everything is made coarser together. If it takes so few that the reservoir would overflow, everything is made finer. All above
 * 17 kHz is left out.
 *
 * Not done: short blocks, intensity stereo, `scfsi`, `preflag`. A file starts 1057 samples late, as nothing tells a player
 * to skip them. The model and its numbers are guesses, and nobody has listened to what it makes.
 */

import { LONG_BANDS, PAIRS, QUADS, WINDOW, type PairTable } from './mp3tables'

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
/** The sine window of a long block. */
const LONG = Float64Array.from({ length: 36 }, (_, k) => Math.sin((Math.PI / 36) * (k + 0.5)))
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
  /** The last 512 samples, newest first from `off`, written twice so that reading them needs no wrapping round. */
  private x = new Float64Array(1024)
  private off = 0
  private prev = new Float64Array(576)
  private cur = new Float64Array(576)
  private y = new Float64Array(64)
  private folded = new Float64Array(33)
  private z = new Float64Array(36)
  private u = new Float64Array(18)

  granule(input: Float32Array, from: number, xr: Float64Array): void {
    const { x, y, cur, folded } = this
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
    const { prev, z, u } = this
    for (let sb = 0; sb < 32; sb++) {
      const at = sb * 18
      for (let k = 0; k < 18; k++) {
        z[k] = LONG[k] * prev[at + k]
        z[k + 18] = LONG[k + 18] * cur[at + k]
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
    for (let sb = 1; sb < 32; sb++) {
      for (let i = 0; i < 8; i++) {
        const u = sb * 18 - 1 - i
        const d = sb * 18 + i
        const bu = xr[u]
        const bd = xr[d]
        xr[u] = bu * CS[i] + bd * CA[i]
        xr[d] = bd * CS[i] - bu * CA[i]
      }
    }
    this.cur = this.prev
    this.prev = cur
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
/** The energy of the 576 lines of a granule, for each unit of power in the samples. Measured (`test/mp3.test.ts`). */
const LINES_PER_POWER = 2

interface Hearing {
  bands: readonly number[]
  /** The noise no one hears in each band, as energy of its lines. */
  floor: Float64Array
  /** How much of each band's sound, per line, masks each other band, per line. [masked * 22 + masker] */
  spread: Float64Array
  /** The last line kept. */
  top: number
}

const hearings = new Map<number, Hearing>()
function hearingAt(rate: number): Hearing {
  let h = hearings.get(rate)
  if (h) return h
  const bands = LONG_BANDS[rate]
  const hz = (line: number) => ((line + 0.5) * rate) / 1152
  const floor = new Float64Array(22)
  const z = new Float64Array(22)
  for (let b = 0; b < 22; b++) {
    let least = Infinity
    for (let i = bands[b]; i < bands[b + 1]; i++) least = Math.min(least, quietest(hz(i)))
    floor[b] = 0.5 * 10 ** ((least - FULL_SCALE) / 10) * LINES_PER_POWER
    z[b] = bark(hz((bands[b] + bands[b + 1]) / 2))
  }
  const spread = new Float64Array(22 * 22)
  for (let b = 0; b < 22; b++) {
    const offset = 12 + 0.25 * z[b]
    for (let j = 0; j < 22; j++) {
      const dz = z[b] - z[j]
      spread[b * 22 + j] = 10 ** ((dz >= 0 ? -12 * dz : 27 * dz) / 10 - offset / 10)
    }
  }
  const top = Math.min(576, Math.floor((Math.min(17000, rate * 0.48) / (rate / 2)) * 576))
  h = { bands, floor, spread, top }
  hearings.set(rate, h)
  return h
}

/** How much noise each band of a granule can hide, as energy of its lines. */
function masking(h: Hearing, xr: Float64Array, before: Float64Array | null, out: Float64Array): void {
  const { bands } = h
  const density = new Float64Array(22)
  for (let b = 0; b < 22; b++) {
    let e = 0
    for (let i = bands[b]; i < bands[b + 1]; i++) e += xr[i] * xr[i]
    density[b] = e / (bands[b + 1] - bands[b])
  }
  for (let b = 0; b < 22; b++) {
    let m = 0
    for (let j = 0; j < 22; j++) m += density[j] * h.spread[b * 22 + j]
    let allowed = Math.max(m * (bands[b + 1] - bands[b]), h.floor[b])
    if (before) allowed = Math.max(h.floor[b], Math.min(allowed, 2 * before[b]))
    out[b] = allowed
  }
}

// ---- quantising

const POW43 = Float64Array.from({ length: 8208 }, (_, i) => i ** (4 / 3))
/** The largest value a line can have: 15 and 13 bits more. */
const BIGGEST = 15 + 8191
/** Scalefactor sizes for each `scalefac_compress`: bits for bands 0 to 10, and for 11 to 20. */
const SLEN = [[0, 0], [0, 1], [0, 2], [0, 3], [3, 0], [1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [4, 2], [4, 3]]
const MOST_SF = (b: number) => (b < 11 ? 15 : b < 21 ? 7 : 0)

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
  ix: Int32Array
  signs: Float64Array
  coding: Coding
  globalGain: number
  sf: Int32Array
  compress: number
  part2: number
}

function writeGranule(out: Bits, g: Granule, bands: readonly number[]): void {
  const [s1, s2] = SLEN[g.compress]
  for (let b = 0; b < 11; b++) out.put(g.sf[b], s1)
  for (let b = 11; b < 21; b++) out.put(g.sf[b], s2)
  const { ix, signs, coding } = g
  const bounds = [bands[Math.min(coding.region0 + 1, 22)], bands[Math.min(coding.region0 + coding.region1 + 2, 22)], 576]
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
  out.put(0, 1) // window switching
  for (const t of c.tables) out.put(t, 5)
  out.put(c.region0, 4)
  out.put(c.region1, 3)
  out.put(0, 1) // preflag
  out.put(0, 1) // scalefac_scale
  out.put(c.count1Table, 1)
}

// ---- one granule of one channel

/** Roughly how many bits a granule needs to keep its noise hidden: a bit for each halving of the noise in each line, and a few. */
function need(xr: Float64Array, allowed: Float64Array, h: Hearing): number {
  let bits = 30
  for (let b = 0; b < 22; b++) {
    let e = 0
    for (let i = h.bands[b]; i < Math.min(h.bands[b + 1], h.top); i++) e += xr[i] * xr[i]
    if (e > allowed[b]) bits += (h.bands[b + 1] - h.bands[b]) * 0.5 * Math.log2(e / allowed[b])
  }
  return bits
}

/**
 * Quantises a granule within `budget` bits, as coarsely as the masking allows if that fits, but finer if that would leave fewer
 * than `spend` bits used, as the reservoir is full.
 */
function quantiseGranule(xr: Float64Array, allowed: Float64Array, h: Hearing, budget: number, spend: number): Granule {
  const { bands } = h
  const xr34 = new Float64Array(576)
  const signs = new Float64Array(576)
  for (let i = 0; i < h.top; i++) {
    const a = Math.abs(xr[i])
    xr34[i] = Math.sqrt(a * Math.sqrt(a))
    signs[i] = xr[i]
  }
  const ix = new Int32Array(576)
  const sf = new Int32Array(22)
  const quiet = (): Granule => {
    const none = new Int32Array(576)
    return { ix: none, signs, coding: code(none, bands), globalGain: 210, sf: new Int32Array(22), compress: 0, part2: 0 }
  }
  const most34 = new Float64Array(22)
  let loudest = 0
  for (let b = 0; b < 22; b++) {
    for (let i = bands[b]; i < bands[b + 1]; i++) if (xr34[i] > most34[b]) most34[b] = xr34[i]
    loudest = Math.max(loudest, most34[b])
  }
  if (!loudest) return quiet()

  // the coarsest step for each band that keeps its noise hidden
  const wants = new Float64Array(22)
  const least = new Int32Array(22)
  let coarsest = -Infinity
  let lowest = 0
  for (let b = 0; b < 22; b++) {
    least[b] = Math.max(0, finest(most34[b]))
    lowest = Math.max(lowest, least[b])
    const from = bands[b]
    const to = bands[b + 1]
    let energy = 0
    for (let i = from; i < to; i++) energy += xr[i] * xr[i]
    if (!most34[b] || energy <= allowed[b]) { wants[b] = Infinity; continue }
    let lo = least[b]
    let hi = zeroAt(most34[b])
    quantise(xr34, from, to, lo, ix)
    if (noiseOf(xr, ix, from, to, lo) > allowed[b]) hi = lo
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      quantise(xr34, from, to, mid, ix)
      if (noiseOf(xr, ix, from, to, mid) <= allowed[b]) lo = mid
      else hi = mid
    }
    wants[b] = lo
    coarsest = Math.max(coarsest, lo)
  }
  let gain = coarsest === -Infinity ? Math.max(...Array.from(most34, zeroAt)) : coarsest
  for (let b = 0; b < 22; b++) if (wants[b] !== Infinity) gain = Math.min(gain, wants[b] + 2 * MOST_SF(b))
  gain = Math.max(0, Math.min(255, Math.max(gain, lowest)))
  for (let b = 0; b < 22; b++) {
    if (wants[b] === Infinity) continue
    let s = Math.max(0, Math.min(MOST_SF(b), Math.ceil((gain - wants[b]) / 2)))
    while (s > 0 && gain - 2 * s < least[b]) s--
    sf[b] = s
  }

  const part2Of = () => {
    let m1 = 0
    let m2 = 0
    for (let b = 0; b < 11; b++) m1 = Math.max(m1, sf[b])
    for (let b = 11; b < 21; b++) m2 = Math.max(m2, sf[b])
    let compress = 0
    let part2 = Infinity
    for (let c = 0; c < 16; c++) {
      const [s1, s2] = SLEN[c]
      if (m1 < 2 ** s1 && m2 < 2 ** s2 && 11 * s1 + 10 * s2 < part2) { part2 = 11 * s1 + 10 * s2; compress = c }
    }
    return [part2, compress]
  }
  /** About how many bits it takes at `g`. Never fewer than `finish` will use. */
  const attempt = (g: number): number => {
    for (let b = 0; b < 22; b++) quantise(xr34, bands[b], bands[b + 1], g - 2 * sf[b], ix)
    return part2Of()[0] + quickBits(ix, bands)
  }
  const finish = (g: number): Granule => {
    for (let b = 0; b < 22; b++) quantise(xr34, bands[b], bands[b + 1], g - 2 * sf[b], ix)
    const [part2, compress] = part2Of()
    const coding = code(ix, bands)
    return { ix, signs, coding, globalGain: g, sf, compress, part2 }
  }
  const bits = attempt(gain)
  if (bits <= budget) {
    if (bits >= spend) return finish(gain)
    // bits that would be thrown away otherwise: finer everywhere, up to as many as that
    let fine = 0
    for (let b = 0; b < 22; b++) fine = Math.max(fine, least[b] + 2 * sf[b])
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
    fail = 0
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
 * changed to one it has first.
 */
export function encodeMp3(sides: Float32Array[], sampleRate: number, kbps?: number): Mp3 {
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

  const filters = input.map(() => new Hybrid())
  const xr = input.map(() => new Float64Array(576))
  const allowed = input.map(() => new Float64Array(22))
  const before: (Float64Array | null)[] = input.map(() => null)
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
    for (let gr = 0; gr < 2; gr++) {
      for (let ch = 0; ch < channels; ch++) filters[ch].granule(input[ch], (2 * f + gr) * 576, xr[ch])
      for (let ch = 0; ch < channels; ch++) {
        masking(h, xr[ch], before[ch], allowed[ch])
        before[ch] = allowed[ch].slice()
      }
      if (stereo) {
        const [l, r] = xr
        for (let i = 0; i < 576; i++) {
          const m = (l[i] + r[i]) * Math.SQRT1_2
          r[i] = (l[i] - r[i]) * Math.SQRT1_2
          l[i] = m
        }
        for (let b = 0; b < 22; b++) allowed[0][b] = allowed[1][b] = Math.min(allowed[0][b], allowed[1][b])
      }
      for (let ch = 0; ch < channels; ch++) {
        lines.push(xr[ch].slice())
        allowing.push(allowed[ch].slice())
      }
    }
    const needs = lines.map((x, k) => need(x, allowing[k], h))
    const pool = (gap + slot) * 8 - 7
    // this frame's bits and some of the reservoir, of which as much must be used as would not fit in the reservoir after
    let offer = Math.min(pool, slot * 8 + 0.6 * gap * 8)
    let owed = Math.max(0, pool - KEEP)
    let wanted = needs.reduce((a, v) => a + v, 0)
    const granules: Granule[] = []
    lines.forEach((x, k) => {
      const share = needs[k] / wanted
      const budget = Math.max(0, Math.floor(Math.min(4095, offer * share)))
      const g = quantiseGranule(x, allowing[k], h, budget, Math.min(budget, owed * share))
      const used = g.part2 + g.coding.bits
      offer -= used
      owed = Math.max(0, owed - used)
      wanted -= needs[k]
      granules.push(g)
    })
    for (const g of granules) writeGranule(main, g, h.bands)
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
