/** What a chord is: its notes, its name, and a way to play it on a guitar. */

import { PPQ, type Key, type Quality, type WrittenChord } from '../model'
import type { TimedNote } from '../dsp/synth'
import { noteName, pc } from './key'
import { OPEN_STRINGS } from './tab'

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

function rootName(root: number, key: Key): string {
  const home = LETTERS.indexOf(noteName(key.tonic, key)[0])
  const letter = (home + STEP[pc(root - key.tonic)]) % 7
  const off = pc(root - NATURAL[letter] + 6) - 6
  // A double sharp or flat is correct and no help to anybody reading it.
  return Math.abs(off) > 1 ? noteName(root, key) : LETTERS[letter] + ['♭', '', '♯'][off + 1]
}

export const chordName = (chord: Chord, key: Key): string => rootName(chord.root, key) + SYMBOL[chord.quality]

export const sameChord = (a: Chord, b: Chord): boolean => a.root === b.root && a.quality === b.quality

/** Frets a chord near the nut may use. */
const REACH = 4

/**
 * MIDI pitches for a strum near the nut, lowest string first: the root in the bass, every note of the chord, and after
 * that as many strings and as low as possible. For the ear only. It may ask for more fingers than a hand has, so it is
 * not a shape to show.
 */
export function voicing({ root, quality }: Chord): number[] {
  const strings = [...OPEN_STRINGS].reverse()
  const tones = TONES[quality].map((t) => pc(root + t))
  const bass = strings.findIndex((open) => pc(root - open) <= REACH)
  let best: number[] = []
  let least = Infinity
  const search = (k: number, held: number[], cost: number) => {
    if (k === strings.length) {
      const missing = tones.filter((t) => !held.some((p) => pc(p) === t)).length
      if (cost + 100 * missing < least) [best, least] = [held, cost + 100 * missing]
      return
    }
    for (const t of tones) {
      const fret = pc(t - strings[k])
      const pitch = strings[k] + fret
      if (fret <= REACH && pitch > held[held.length - 1]) search(k + 1, [...held, pitch], cost + fret)
    }
    search(k + 1, held, cost + 5)
  }
  search(bass + 1, [strings[bass] + pc(root - strings[bass])], 0)
  return best
}

/** Seconds between one string and the next. */
const SPREAD = 0.012

/**
 * Strums under a tune, until `end`: one wherever the chord changes, and one every half bar between. `seconds` says when
 * a place on the page is heard, so the same chart can follow the written tempo or the singer.
 */
export function accompany(chords: WrittenChord[], end: number, beatsPerBar: number, seconds: (tick: number) => number, level = 0.4): TimedNote[] {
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
    return voicing(chord)
      .map((midi, k) => ({ start: from + k * SPREAD, end: until, midi, level }))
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
