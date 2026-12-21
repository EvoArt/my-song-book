// Reads the fixed tables of MPEG-1 Layer III (ISO/IEC 11172-3) out of two public-domain decoders, checks one against the other,
// and writes them as src/core/dsp/mp3tables.ts. The two sources are not kept here. To run it again:
//   curl -o pdmp3.c https://raw.githubusercontent.com/technosaurus/PDMP3/master/pdmp3.c      (Unlicense)
//   curl -o minimp3.h https://raw.githubusercontent.com/lieff/minimp3/master/minimp3.h       (CC0)
//   node tools/mp3tables.mjs pdmp3.c minimp3.h src/core/dsp/mp3tables.ts
import { readFileSync, writeFileSync } from 'node:fs'

const [pdPath, mmPath, outPath] = process.argv.slice(2)
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
const pd = strip(readFileSync(pdPath, 'utf8'))
const mm = strip(readFileSync(mmPath, 'utf8'))

const arrayAfter = (src, marker) => {
  const at = src.indexOf(marker)
  if (at < 0) throw new Error('missing ' + marker)
  const open = src.indexOf('{', at)
  let depth = 0, end = open
  for (; end < src.length; end++) {
    if (src[end] === '{') depth++
    else if (src[end] === '}' && --depth === 0) break
  }
  return src.slice(open + 1, end).replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
}
const numbers = (body) => body.split(/[,\s{}]+/).filter(Boolean).map((s) => Number(s))

// ---- PDMP3 Huffman trees
const huff = numbers(arrayAfter(pd, 'g_huffman_table[] ='))
const main = arrayAfter(pd, 'g_huffman_main [34] =')
const entries = [...main.matchAll(/\{\s*(NULL|g_huffman_table\s*(?:\+\s*(\d+))?)\s*,\s*(\d+)\s*,\s*(\d+)\s*\}/g)].map((m) => ({
  start: m[1] === 'NULL' ? -1 : Number(m[2] ?? 0), treelen: Number(m[3]), linbits: Number(m[4]),
}))
if (entries.length !== 34) throw new Error('expected 34 tables, got ' + entries.length)
// PDMP3 points table 33 at +2261, inside table 24. Its own table 33 is the last 31 entries.
if (huff.length !== 2742 + 31 + 31) throw new Error('huffman array ' + huff.length)
entries[33].start = 2742 + 31

function walk(table) {
  const { start, treelen } = entries[table]
  const t = huff.slice(start, start + treelen)
  const codes = []
  const go = (point, code, len) => {
    if (len > 24) throw new Error('too deep')
    if ((t[point] & 0xff00) === 0) { codes.push({ value: t[point] & 0xff, code, len }); return }
    for (const bit of [0, 1]) {
      let p = point
      if (bit) { while ((t[p] & 0xff) >= 250) p += t[p] & 0xff; p += t[p] & 0xff }
      else { while ((t[p] >> 8) >= 250) p += t[p] >> 8; p += t[p] >> 8 }
      if (p >= treelen) throw new Error(`table ${table}: off the end`)
      go(p, (code << 1) | bit, len + 1)
    }
  }
  go(0, 0, 0)
  return codes
}

// ---- minimp3's packed lookup, to decode each code with
const tabs = numbers(arrayAfter(mm, 'static const int16_t tabs[] ='))
const tabindex = numbers(arrayAfter(mm, 'static const int16_t tabindex[2*16] ='))
const tab32 = numbers(arrayAfter(mm, 'static const uint8_t tab32[] ='))
const tab33 = numbers(arrayAfter(mm, 'static const uint8_t tab33[] ='))

/** Decodes one pair from the bits of `code` (len bits, then zeros), as minimp3 does. Returns [x, y, bits used]. */
function mmPair(table, code, len) {
  const book = tabindex[table]
  let cache = BigInt(code) << BigInt(32 - len) // 32-bit window, code left-aligned
  const peek = (n) => Number(cache >> BigInt(32 - n))
  let used = 0
  const flush = (n) => { cache = (cache << BigInt(n)) & 0xffffffffn; used += n }
  let w = 5
  let leaf = tabs[book + peek(w)]
  while (leaf < 0) { flush(w); w = leaf & 7; leaf = tabs[book + peek(w) - (leaf >> 3)] }
  flush(leaf >> 8)
  return [leaf & 15, (leaf >> 4) & 15, used]
}
function mmQuad(table, code, len) {
  const book = table === 33 ? tab33 : tab32
  const cache = code << (32 - len) >>> 0
  let leaf = book[cache >>> 28]
  if (!(leaf & 8)) leaf = book[(leaf >> 3) + (((cache << 4) >>> 0) >>> (32 - (leaf & 3)))]
  return [leaf >> 4 & 15, leaf & 7]
}

const sizes = { 1: 2, 2: 3, 3: 3, 5: 4, 6: 4, 7: 6, 8: 6, 9: 6, 10: 8, 11: 8, 12: 8, 13: 16, 15: 16, 16: 16, 24: 16 }
const out = {}
for (const [t, size] of Object.entries(sizes).map(([t, s]) => [Number(t), s])) {
  const codes = walk(t)
  if (codes.length !== size * size) throw new Error(`table ${t}: ${codes.length} codes`)
  const lens = new Array(size * size).fill(0), bits = new Array(size * size).fill(0)
  let kraft = 0
  for (const { value, code, len } of codes) {
    const x = value >> 4, y = value & 15
    if (x >= size || y >= size || lens[x * size + y]) throw new Error(`table ${t}: bad value ${value}`)
    lens[x * size + y] = len
    bits[x * size + y] = code
    kraft += 2 ** -len
    const [mx, my, used] = mmPair(t, code, len)
    if (mx !== x || my !== y || used !== len) throw new Error(`table ${t}: minimp3 reads ${code.toString(2).padStart(len, '0')} as ${mx},${my}/${used}, PDMP3 as ${x},${y}/${len}`)
  }
  if (Math.abs(kraft - 1) > 1e-12) throw new Error(`table ${t}: kraft ${kraft}`)
  out[t] = { size, lens, bits }
}
for (const t of [32, 33]) {
  const codes = walk(t)
  const lens = new Array(16).fill(0), bits = new Array(16).fill(0)
  for (const { value, code, len } of codes) {
    lens[value] = len
    bits[value] = code
    const [mv, used] = mmQuad(t, code, len)
    if (mv !== value || used !== len) throw new Error(`table ${t}: minimp3 reads ${value} as ${mv}/${used}`)
  }
  if (codes.length !== 16) throw new Error(`table ${t}: ${codes.length}`)
  out[t] = { size: 0, lens, bits }
}
for (let t = 16; t < 32; t++) {
  const want = t < 24 ? [1, 2, 3, 4, 6, 8, 10, 13][t - 16] : [4, 5, 6, 7, 8, 9, 11, 13][t - 24]
  if (entries[t].linbits !== want) throw new Error(`linbits ${t}`)
}

// ---- the synthesis window, D[i], in units of 2^-16
const d = numbers(arrayAfter(pd, 'g_synth_dtbl[512] ='))
if (d.length !== 512) throw new Error('window ' + d.length)
const window = d.map((v) => {
  const n = Math.round(v * 65536)
  if (Math.abs(v * 65536 - n) > 0.02) throw new Error('window not in 2^-16: ' + v)
  return n
})
// minimp3 has the same numbers, in another order: compare as multisets of magnitudes
const win = numbers(arrayAfter(mm, 'static const float g_win[] =')).map(Math.abs)
const pairs = [29, 213, 459, 2037, 5153, 6574, 37489, 75038, 104, 1567, 9727, 64019, 9975, 45, 146, 5]
const theirs = [...win, ...pairs].sort((a, b) => a - b)
const mine = window.map(Math.abs)
const missing = theirs.filter((v) => !mine.includes(v))
if (missing.length) throw new Error('minimp3 window values not in PDMP3 window: ' + missing.join(','))

// ---- scalefactor bands, long blocks
const bands = arrayAfter(pd, 'g_sf_band_indices[3 ] =')
const longs = [...bands.matchAll(/\{\s*\{([^}]*)\}/g)].map((m) => numbers(m[1]))
if (longs.length !== 3 || longs.some((l) => l.length !== 23)) throw new Error('bands')
// minimp3: widths, indexed 44.1 = 0..? check each PDMP3 row appears as widths in g_scf_long
const mmLong = arrayAfter(mm, 'static const uint8_t g_scf_long[8][23] =')
const mmRows = [...mmLong.matchAll(/\{([^}]*)\}/g)].map((m) => numbers(m[1]))
for (const l of longs) {
  const widths = l.slice(1).map((v, i) => v - l[i]).join(',')
  if (!mmRows.some((r) => r.slice(0, 22).join(',') === widths)) throw new Error('band widths not in minimp3: ' + widths)
}
// ---- scalefactor bands, short blocks: minimp3 has each width three times over, once for each window
const shorts = [...bands.matchAll(/\{\s*\{[^}]*\}\s*,\s*\{([^}]*)\}\s*\}/g)].map((m) => numbers(m[1]))
if (shorts.length !== 3 || shorts.some((s) => s.length !== 14 || s[13] !== 192)) throw new Error('short bands')
const mmShort = arrayAfter(mm, 'static const uint8_t g_scf_short[8][40] =')
const mmShortRows = [...mmShort.matchAll(/\{([^}]*)\}/g)].map((m) => numbers(m[1]))
for (const s of shorts) {
  const widths = s.slice(1).flatMap((v, i) => [v - s[i], v - s[i], v - s[i]]).join(',')
  if (!mmShortRows.some((r) => r.slice(0, 39).join(',') === widths)) throw new Error('short band widths not in minimp3: ' + widths)
}

const line = (a) => a.join(',')
let ts = `/**
 * The fixed tables of MPEG-1 Layer III (ISO/IEC 11172-3), which every encoder and decoder must share. They were read out of
 * PDMP3, a public-domain decoder by Krister Lagerström, and checked against minimp3 (CC0), by a script that walked one's trees,
 * decoded every code with the other's lookup, and compared their windows and band tables. Facts of the standard, not anybody's
 * code.
 */

/** The synthesis window D[i] of the standard, in units of 2^-16. The analysis window is D / 32. */
export const WINDOW = [${line(window)}]

/** Where each scalefactor band starts and ends, long blocks, for 44 100, 48 000 and 32 000 Hz. */
export const LONG_BANDS: Record<number, readonly number[]> = {
  44100: [${line(longs[0])}],
  48000: [${line(longs[1])}],
  32000: [${line(longs[2])}],
}

/** Where each scalefactor band of a short block starts and ends, in the lines of one of its three windows. */
export const SHORT_BANDS: Record<number, readonly number[]> = {
  44100: [${line(shorts[0])}],
  48000: [${line(shorts[1])}],
  32000: [${line(shorts[2])}],
}

export interface PairTable {
  /** How many values x and y each take, 0 to size - 1. Index x * size + y. */
  size: number
  bits: readonly number[]
  lens: readonly number[]
  linbits: number
}

const T: Record<number, { size: number; bits: number[]; lens: number[] }> = {
`
for (const t of Object.keys(sizes)) ts += `  ${t}: { size: ${out[t].size}, bits: [${line(out[t].bits)}], lens: [${line(out[t].lens)}] },\n`
ts += `}

const LINBITS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 6, 8, 10, 13, 4, 5, 6, 7, 8, 9, 11, 13]

/** Tables 0 to 31 for pairs. 0, 4 and 14 are not used for coding and are null here. 16 to 23 share codes, and so do 24 to 31. */
export const PAIRS: (PairTable | null)[] = Array.from({ length: 32 }, (_, t) => {
  const codes = T[t >= 24 ? 24 : t >= 16 ? 16 : t]
  return codes ? { ...codes, linbits: LINBITS[t] } : null
})

/** Count1 tables A (32) and B (33), indexed by v * 8 + w * 4 + x * 2 + y. */
export const QUADS = [
  { bits: [${line(out[32].bits)}], lens: [${line(out[32].lens)}] },
  { bits: [${line(out[33].bits)}], lens: [${line(out[33].lens)}] },
]
`
writeFileSync(outPath, ts.replace(/\r\n/g, '\n'))
console.log('ok', Object.keys(out).length, 'tables')
