/**
 * How to hold a chord on a guitar, with or without a capo.
 *
 * The shapes are the ones players know, written by hand, not worked out from the notes: a search finds shapes that are
 * correct and that nobody uses. A capo moves the hands and never the sound, so everything here takes chords as they
 * sound and says where the fingers go.
 */

import type { Key, Quality } from '../model'
import type { Chord } from './chords'
import { pc, transposeKey } from './key'
import { OPEN_STRINGS } from './tab'

export interface Shape {
  /** Frets above the capo, sixth string first. 0 is open, and null is not played. */
  frets: (number | null)[]
  /** The fret one finger lies across, if it must. */
  barre: number | null
}

/** Further up than this there is little neck left to play on. */
export const HIGHEST_CAPO = 7

/**
 * Sixth string first, x for a string that is not played. The first string played has the root. These go anywhere on the
 * neck: every fret moves up by the same number, and open strings with them.
 */
const MOVABLE: Record<Quality, string[]> = {
  major: ['022100', 'x02220', 'xx0232'],
  minor: ['022000', 'x02210', 'xx0231'],
  dim: ['0120xx', 'x0121x', 'xx0131'],
  '7': ['020100', 'x02020', 'xx0212'],
  maj7: ['0x110x', 'x02120', 'xx0222'],
  m7: ['020000', 'x02010', 'xx0211'],
  m7b5: ['1x110x', 'x0101x', 'xx0111'],
}
/** These are only played where they are, by the nut. */
const FIXED: Partial<Record<Quality, string[]>> = {
  major: ['x32010', '320003'],
  '7': ['x32310', '320001', 'x21202'],
  maj7: ['x32000', '320002', '021100', 'xx3210'],
  m7: ['x20202'],
}

const STRINGS = [...OPEN_STRINGS].reverse()
const read = (shape: string) => [...shape].map((c) => (c === 'x' ? null : Number(c)))
const rootOf = (frets: Shape['frets']) => {
  const bass = frets.findIndex((f) => f !== null)
  return pc(STRINGS[bass] + frets[bass]!)
}

/** Opinions, like those in `harmony.ts`: an open chord is about 1.5, and a full barre about 5. */
const NO_OPEN_STRING = 2.5
const BARRE = 0.5
const FINGER = 0.2
const PER_FRET = 0.35
const NOT_PLAYED = 0.25
/** Every fret of capo shortens the neck, so it has to save more than this to be worth it. */
const CAPO_FRET = 0.7

function measure(frets: Shape['frets']): { shape: Shape; cost: number } {
  const pressed = frets.filter((f): f is number => !!f)
  const lowest = Math.min(...pressed)
  // There are four fingers to press with.
  const barre = pressed.length > 4 ? lowest : null
  return {
    shape: { frets, barre },
    cost: (frets.includes(0) ? 0 : NO_OPEN_STRING) + (barre ? BARRE : 0) + FINGER * pressed.length + PER_FRET * lowest +
      NOT_PLAYED * frets.filter((f) => f === null).length,
  }
}

function easiest({ root, quality }: Chord, capo: number): { shape: Shape; cost: number } {
  const played = pc(root - capo)
  const fixed = (FIXED[quality] ?? []).map(read).filter((frets) => rootOf(frets) === played)
  const moved = MOVABLE[quality].map(read).map((frets) => {
    const up = pc(played - rootOf(frets))
    return frets.map((f) => f === null ? null : f + up)
  })
  return [...fixed, ...moved].map(measure).reduce((a, b) => (b.cost < a.cost ? b : a))
}

/** The easiest way to hold a chord that is to sound as given. */
export const shapeFor = (chord: Chord, capo = 0): Shape => easiest(chord, capo).shape

/** What a strum of that shape sounds, as MIDI pitches, lowest string first. */
export const strummed = (chord: Chord, capo = 0): number[] =>
  shapeFor(chord, capo).frets.flatMap((f, i) => (f === null ? [] : [STRINGS[i] + capo + f]))

/** The chord whose shape the hands make, above the capo, and the key they think they are in. */
export const shapeOf = <C extends Chord>(chord: C, capo: number): C => ({ ...chord, root: pc(chord.root - capo) })
export const handsKey = (key: Key, capo: number): Key => transposeKey(key, -capo)

/** Each chord once, in the order they come. */
export const distinct = <C extends Chord>(chords: C[]): C[] =>
  chords.filter((c, i) => chords.findIndex((d) => d.root === c.root && d.quality === c.quality) === i)

/** The capo that makes a set of chords easiest to play. */
export function easiestCapo(chords: Chord[]): number {
  const once = distinct(chords)
  const costs = Array.from({ length: HIGHEST_CAPO + 1 }, (_, capo) =>
    once.reduce((sum, c) => sum + easiest(c, capo).cost, CAPO_FRET * capo))
  return costs.indexOf(Math.min(...costs))
}
