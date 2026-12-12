/** Samples in, written tune out. */

import { findNotes } from './dsp/notes'
import { trackPitch } from './dsp/pitch'
import type { Edits, HeardNote, Key, Song, Transcription, WrittenChord, WrittenNote } from './model'
import { placeChords, transposeChords } from './music/harmony'
import { rankKeys, transposeKey } from './music/key'
import { findRhythm } from './music/rhythm'
import { octaveToFit } from './music/tab'

/** The slow half: depends only on the audio, so it is worth keeping between edits. */
export interface Listening {
  heard: HeardNote[]
  /** Cents from A = 440. */
  tuning: number
}

export function listen(samples: Float32Array, sampleRate: number): Listening {
  const { notes, tuning } = findNotes(trackPitch(samples, sampleRate))
  return { heard: notes, tuning: Math.round(tuning * 100) }
}

/** The quick half: what the notes mean under the current settings. */
export function write(listening: Listening, beatsPerBar: number, edits: Edits = {}): Transcription {
  const { notes, beats, tempo } = edits.tune ?? findRhythm(listening.heard, { beatsPerBar, tempo: edits.tempo, barShift: edits.barShift })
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

/** What goes on the page for a version of a song: transposed, and moved by octaves onto the neck if it must be. */
export function sheetFor(song: Pick<Song, 'transpose' | 'key'>, edits: Edits, t: Transcription): Sheet {
  const wanted = song.transpose + 12 * (edits.octave ?? 0)
  const moved = wanted + 12 * octaveToFit(t.notes.map((n) => n.pitch + wanted))
  return {
    notes: t.notes.map((n) => ({ ...n, pitch: n.pitch + moved })),
    chords: edits.chords ? transposeChords(placeChords(edits.chords, t), song.transpose) : [],
    key: transposeKey(song.key ?? t.keys[0].key, song.transpose),
    moved,
  }
}
