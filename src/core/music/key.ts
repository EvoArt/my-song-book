/** Key guessing and note names. */

import type { Key, Mode, WrittenNote } from '../model'

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B']
/** Accidentals in each major key's signature, by tonic: sharps positive. F♯ rather than G♭. */
const SIGNATURE = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5]

// Temperley's revision of the Krumhansl-Kessler profiles.
const PROFILE: Record<Mode, number[]> = {
  major: [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4],
  minor: [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 1.5, 4],
}

/** A phrase that ends on a note, and one that starts on it, both hint that it is home. */
const LAST_NOTE = 0.12
const FIRST_NOTE = 0.04

export const pc = (n: number) => ((n % 12) + 12) % 12

export function signatureOf(key: Key): number {
  return SIGNATURE[key.mode === 'major' ? pc(key.tonic) : pc(key.tonic + 3)]
}

export function noteName(pitchClass: number, key: Key): string {
  return (signatureOf(key) < 0 ? FLATS : SHARPS)[pc(pitchClass)]
}

/** Minor keys are named for their own signature, so C♯ minor rather than D♭ minor. */
export function keyName(key: Key): string {
  return `${noteName(key.tonic, key)} ${key.mode}`
}

export function transposeKey(key: Key, semitones: number): Key {
  return { tonic: pc(key.tonic + semitones), mode: key.mode }
}

/** All 24 keys, best first. Scores are correlations, so about 1 at best. */
export function rankKeys(notes: WrittenNote[]): { key: Key; score: number }[] {
  const weight = new Array(12).fill(0)
  // Square root: one long held note should count for more than a short one, but not for ten of them.
  for (const n of notes) weight[pc(n.pitch)] += Math.sqrt(n.length)
  const [first, last] = [notes[0], notes[notes.length - 1]]
  return rankChroma(weight, ({ tonic }) => (last && pc(last.pitch) === tonic ? LAST_NOTE : 0) + (first && pc(first.pitch) === tonic ? FIRST_NOTE : 0))
}

/** The same, from how much there is of each pitch class. `hint` is added to a key's score. */
export function rankChroma(weight: number[], hint: (key: Key) => number = () => 0): { key: Key; score: number }[] {
  const out: { key: Key; score: number }[] = []
  for (const mode of ['major', 'minor'] as const) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const key = { tonic, mode }
      out.push({ key, score: correlate(weight.map((_, i) => weight[pc(i + tonic)]), PROFILE[mode]) + hint(key) })
    }
  }
  return out.sort((a, b) => b.score - a.score)
}

function correlate(a: number[], b: number[]): number {
  const ma = a.reduce((x, y) => x + y, 0) / a.length
  const mb = b.reduce((x, y) => x + y, 0) / b.length
  let ab = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i++) {
    ab += (a[i] - ma) * (b[i] - mb)
    aa += (a[i] - ma) ** 2
    bb += (b[i] - mb) ** 2
  }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0
}
