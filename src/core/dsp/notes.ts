/** From a pitch track to the notes that were sung or picked. */

import type { HeardNote } from '../model'
import type { PitchTrack } from './pitch'

/** Frames a semitone's worth of disagreement must last before a new note is cheaper than a wobble. */
const SWITCH_COST = 4
/** Beyond this the pitch is simply "somewhere else", so a wild frame cannot force a change by itself. */
const MAX_MISFIT = 1.5
const MIN_NOTE = 0.09
/** A gliding segment up to this long is a scoop into the next note, not a note of its own. */
const MAX_SCOOP = 0.16
const MAX_VOICE_GAP = 3
/** An attack is a step: this much louder within a few frames. Vibrato swells as far, but takes longer over it. */
const ATTACK_RISE = 1.4
const ATTACK_LOOK = 3
/** Two attacks closer than this are one attack with a ragged edge. */
const ATTACK_SPACING = 0.09

/**
 * The singer's offset from A = 440, in semitones, -0.5..0.5. Taken where the pitch is holding still: glides pass
 * through every pitch and say nothing about tuning.
 */
export function tuningOf(midi: Float32Array): number {
  let re = 0
  let im = 0
  for (let f = 3; f < midi.length - 3; f++) {
    // Written so that an unvoiced frame at any of the three places is skipped: one NaN would spoil the whole sum.
    if (Number.isNaN(midi[f]) || !(Math.abs(midi[f + 3] - midi[f - 3]) < 0.25)) continue
    re += Math.cos(2 * Math.PI * midi[f])
    im += Math.sin(2 * Math.PI * midi[f])
  }
  return re === 0 && im === 0 ? 0 : Math.atan2(im, re) / (2 * Math.PI)
}

interface Segment {
  from: number
  to: number
  pitch: number
  /** Started by a breath, a consonant or a pick rather than by sliding out of the note before. */
  struck: boolean
}

export function findNotes(track: PitchTrack): { notes: HeardNote[]; tuning: number } {
  const { hop, level } = track
  const tuning = tuningOf(track.midi)
  const midi = bridgeGaps(track.midi.map((m) => m - tuning))
  const attacks = findAttacks(level, hop)

  const segments: Segment[] = []
  for (let f = 0; f < midi.length; ) {
    if (Number.isNaN(midi[f])) {
      f++
      continue
    }
    let end = f
    while (end < midi.length && !Number.isNaN(midi[end])) end++
    segments.push(...splitRun(midi, f, end, attacks, hop))
    f = end
  }

  const kept = absorbScoops(segments, midi, hop)
  const loudest = level.reduce((a, b) => Math.max(a, b), 0) || 1
  const notes = kept.map(({ from, to, pitch }) => ({
    start: from * hop,
    end: to * hop,
    pitch,
    cents: Math.round((heldPitch(midi, from, to) - pitch) * 100),
    level: level.subarray(from, to).reduce((a, b) => Math.max(a, b), 0) / loudest,
  }))
  return { notes, tuning }
}

/** Joins voicing dropouts too short to be a consonant. */
function bridgeGaps(midi: Float32Array): Float32Array {
  const out = midi.slice()
  let last = -1
  for (let f = 0; f < out.length; f++) {
    if (Number.isNaN(midi[f])) continue
    if (last >= 0 && f - last > 1 && f - last - 1 <= MAX_VOICE_GAP && Math.abs(midi[f] - midi[last]) < 1) {
      for (let g = last + 1; g < f; g++) out[g] = midi[last]
    }
    last = f
  }
  return out
}

/** Frames where the level jumps: a pick, or a new syllable on the same pitch. */
export function findAttacks(level: Float32Array, hop: number): number[] {
  const rise = new Float32Array(level.length)
  for (let f = 1; f < level.length; f++) {
    let before = Infinity
    let after = 0
    for (let k = 1; k <= ATTACK_LOOK; k++) before = Math.min(before, level[Math.max(0, f - k)])
    for (let k = 0; k < ATTACK_LOOK; k++) after = Math.max(after, level[Math.min(level.length - 1, f + k)])
    rise[f] = after / Math.max(before, 1e-5)
  }
  const spacing = Math.round(ATTACK_SPACING / hop)
  const out: number[] = []
  for (let f = 0; f < level.length; f++) {
    if (rise[f] < ATTACK_RISE) continue
    let top = true
    for (let g = Math.max(0, f - spacing); g <= Math.min(level.length - 1, f + spacing); g++) {
      if (rise[g] > rise[f] || (rise[g] === rise[f] && g < f)) top = false
    }
    if (top) out.push(f)
  }
  return out
}

/** Semitone by semitone Viterbi over one unbroken stretch of voice, then cut at fresh attacks. */
function splitRun(midi: Float32Array, from: number, to: number, attacks: number[], hop: number): Segment[] {
  let lo = Infinity
  let hi = -Infinity
  for (let f = from; f < to; f++) {
    lo = Math.min(lo, Math.round(midi[f]))
    hi = Math.max(hi, Math.round(midi[f]))
  }
  const S = hi - lo + 1
  const n = to - from
  const back = new Uint8Array(n * S)
  let acc = new Float64Array(S)
  for (let t = 0; t < n; t++) {
    const best = acc.indexOf(Math.min(...acc))
    const next = new Float64Array(S)
    for (let s = 0; s < S; s++) {
      const stay = acc[s]
      const move = t ? acc[best] + SWITCH_COST : 0
      back[t * S + s] = stay <= move ? s : best
      next[s] = Math.min(stay, move) + Math.min(MAX_MISFIT, (midi[from + t] - lo - s) ** 2)
    }
    acc = next
  }
  const path = new Int16Array(n)
  let s = acc.indexOf(Math.min(...acc))
  for (let t = n - 1; t >= 0; t--) {
    path[t] = s
    s = back[t * S + s]
  }

  const minLength = Math.round(MIN_NOTE / hop)
  const out: Segment[] = []
  let start = 0
  for (let t = 1; t <= n; t++) {
    if (t < n && path[t] === path[start]) continue
    // Attacks near an existing boundary are that boundary.
    let a = start
    for (const at of attacks) {
      const cut = at - from
      if (cut - a < minLength || t - cut < minLength) continue
      out.push({ from: from + a, to: from + cut, pitch: path[start] + lo, struck: a === 0 || a !== start })
      a = cut
    }
    out.push({ from: from + a, to: from + t, pitch: path[start] + lo, struck: a === 0 || a !== start })
    start = t
  }
  for (const seg of out) {
    if (attacks.some((a) => Math.abs(a - seg.from) <= 3)) seg.struck = true
  }
  return out
}

/** Drops blips, and gives the time spent scooping into a note to the note itself. */
function absorbScoops(segments: Segment[], midi: Float32Array, hop: number): Segment[] {
  const out: Segment[] = []
  let carriedFrom: number | null = null
  segments.forEach((seg, i) => {
    const next = segments[i + 1]
    const from = carriedFrom ?? seg.from
    carriedFrom = null
    const length = (seg.to - seg.from) * hop
    const slidesOn = next !== undefined && next.from === seg.to && !next.struck
    const short = length < MIN_NOTE
    const scoop = slidesOn && length < MAX_SCOOP && next.to - next.from > seg.to - seg.from && isGliding(midi, seg)
    if ((short && slidesOn) || scoop) {
      carriedFrom = from
      return
    }
    const prev = out[out.length - 1]
    const fallsOff = prev !== undefined && prev.to === seg.from && !seg.struck
    if (fallsOff && (short || (length < MAX_SCOOP && isGliding(midi, seg)))) {
      prev.to = seg.to
      return
    }
    if (short) return
    if (fallsOff && prev.pitch === seg.pitch) prev.to = seg.to
    else out.push({ ...seg, from })
  })
  return out
}

function isGliding(midi: Float32Array, seg: Segment): boolean {
  const k = Math.max(1, Math.floor((seg.to - seg.from) / 4))
  return Math.abs(median(midi.subarray(seg.to - k, seg.to)) - median(midi.subarray(seg.from, seg.from + k))) > 0.45
}

/** The pitch a note settled at: the median of its middle, away from the glides at either end. */
function heldPitch(midi: Float32Array, from: number, to: number): number {
  const trim = Math.floor((to - from) / 5)
  return median(midi.subarray(from + trim, to - trim))
}

export function median(x: ArrayLike<number>): number {
  const s = Array.from(x).sort((a, b) => a - b)
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
