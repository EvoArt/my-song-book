/** Samples in, written tune out. */

import { findNotes } from './dsp/notes'
import { trackPitch } from './dsp/pitch'
import { roughly, type Rough } from './dsp/strum'
import type { Edits, HeardNote, Key, Transcription, WrittenChord, WrittenNote } from './model'
import { placeChords, transposeChords } from './music/harmony'
import { rankKeys, transposeKey } from './music/key'
import { findRhythm } from './music/rhythm'
import { octaveToFit } from './music/tab'

/** The slow half: depends only on the audio, so it is worth keeping between edits. */
export interface Listening {
  heard: HeardNote[]
  /** Cents from A = 440. */
  tuning: number
  /** What can be told of any sound, whether or not it is a tune. */
  rough: Rough
}

export function listen(samples: Float32Array, sampleRate: number): Listening {
  const { notes, tuning } = findNotes(trackPitch(samples, sampleRate))
  return { heard: notes, tuning: Math.round(tuning * 100), rough: roughly(samples, sampleRate) }
}

/** The quick half: what the notes mean under the current settings. */
export function write(listening: Listening, edits: Edits = {}): Transcription {
  const { notes, beats, tempo } = edits.tune ?? findRhythm(listening.heard, { beatsPerBar: edits.beatsPerBar ?? 4, tempo: edits.tempo, barShift: edits.barShift })
  return { notes, beats, tempo, heard: listening.heard, tuning: listening.tuning, keys: rankKeys(notes) }
}

export interface Sheet {
  notes: WrittenNote[]
  /** Empty until the user chooses some. */
  chords: WrittenChord[]
  /** The key it is written in, after transposing. */
  key: Key
  /** Semitones between what was sung and what is written. */
  moved: number
}

/** What goes on the page for a version: transposed, and moved by octaves onto the neck if it must be. */
export function sheetFor(edits: Edits, t: Transcription): Sheet {
  const transpose = edits.transpose ?? 0
  const wanted = transpose + 12 * (edits.octave ?? 0)
  const moved = wanted + 12 * octaveToFit(t.notes.map((n) => n.pitch + wanted), edits.capo)
  return {
    notes: t.notes.map((n) => ({ ...n, pitch: n.pitch + moved })),
    chords: edits.chords ? transposeChords(placeChords(edits.chords, t), transpose) : [],
    key: transposeKey(edits.key ?? t.keys[0].key, transpose),
    moved,
  }
}
