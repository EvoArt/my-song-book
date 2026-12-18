/** What a chord is: its notes and its name. And how a chart of them goes under a tune. `shapes.ts` says how to hold one. */

import { PPQ, type Key, type Quality, type WrittenChord, type WrittenNote } from '../model'
import type { TimedNote } from '../dsp/synth'
import { noteName, pc } from './key'
import { strummed } from './shapes'

export type Chord = Pick<WrittenChord, 'root' | 'quality'>

/** Semitones above the root: root, third, fifth, seventh. */
export const TONES: Record<Quality, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  dim: [0, 3, 6],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  m7b5: [0, 3, 6, 10],
}

const SYMBOL: Record<Quality, string> = { major: '', minor: 'm', dim: 'dim', '7': '7', maj7: 'maj7', m7: 'm7', m7b5: 'm7♭5' }

const LETTERS = 'CDEFGAB'
const NATURAL = [0, 2, 4, 5, 7, 9, 11]
/** Which letter, counting from the key's own, each root is spelt with: the seventh below C is B♭, not A♯. */
const STEP = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6]

/** How a pitch class is spelt in a key: its letter, and a flat (−1), nothing (0) or a sharp (1). */
export function spell(pitchClass: number, key: Key): { letter: string; alter: number } {
  const home = LETTERS.indexOf(noteName(key.tonic, key)[0])
  const letter = (home + STEP[pc(pitchClass - key.tonic)]) % 7
  const off = pc(pitchClass - NATURAL[letter] + 6) - 6
  if (Math.abs(off) <= 1) return { letter: LETTERS[letter], alter: off }
  // A double sharp or flat is correct and no help to anybody reading it.
  const name = noteName(pitchClass, key)
  return { letter: name[0], alter: name[1] === '♯' ? 1 : name[1] === '♭' ? -1 : 0 }
}

function rootName(root: number, key: Key): string {
  const { letter, alter } = spell(root, key)
  return letter + ['♭', '', '♯'][alter + 1]
}

export const chordName = (chord: Chord, key: Key): string => rootName(chord.root, key) + SYMBOL[chord.quality]

export const sameChord = (a: Chord, b: Chord): boolean => a.root === b.root && a.quality === b.quality

/** Where the page ends: with the tune, or with a chord put after its last note, which rings for a beat. */
export const endOf = (notes: WrittenNote[], chords: WrittenChord[] = []): number =>
  Math.max(0, ...notes.map((n) => n.tick + n.length), ...chords.map((c) => c.tick + PPQ))

/** Seconds between one string and the next. */
const SPREAD = 0.012
const LEVEL = 0.4

/**
 * Strums under a tune, until `end`: one wherever the chord changes, and one every half bar between. `seconds` says when
 * a place on the page is heard, so the same chart can follow the written tempo or the singer. What is strummed is the
 * shape that is shown, so a capo is heard in it.
 */
export function accompany(chords: WrittenChord[], end: number, beatsPerBar: number, seconds: (tick: number) => number, capo = 0): TimedNote[] {
  const step = (beatsPerBar === 4 ? 2 : beatsPerBar) * PPQ
  const hits: { time: number; chord: Chord }[] = []
  chords.forEach((chord, i) => {
    const stop = Math.min(end, chords[i + 1]?.tick ?? end)
    for (let t = chord.tick; t < stop; t = (Math.floor(t / step) + 1) * step) hits.push({ time: seconds(t), chord })
  })
  return hits.flatMap(({ time, chord }, i) => {
    const until = hits[i + 1]?.time ?? seconds(end)
    // A singer may come in so early that the bar line is before the recording starts.
    const from = Math.max(0, time)
    return strummed(chord, capo)
      .map((midi, k) => ({ start: from + k * SPREAD, end: until, midi, level: LEVEL }))
      .filter((n) => n.end - n.start > 0.05)
  })
}

/** The chart as text, bar by bar. A chord still sounding from the bar before is named again. */
export function chartLines(chords: WrittenChord[], key: Key, beatsPerBar: number, end: number): string[] {
  const bar = beatsPerBar * PPQ
  return Array.from({ length: Math.max(1, Math.ceil(end / bar)) }, (_, b) => {
    const held = chords.findLast((c) => c.tick <= b * bar)
    const later = chords.filter((c) => c.tick > b * bar && c.tick < (b + 1) * bar)
    return [...(held ? [held] : []), ...later].map((c) => chordName(c, key)).join(' ') || '·'
  })
}
