/** Samples in, written tune out. */

import { findHits, type Hit } from './dsp/hits'
import type { Stroke } from './dsp/kit'
import { findNotes } from './dsp/notes'
import { trackPitch } from './dsp/pitch'
import { roughly, type Rough } from './dsp/strum'
import type { Retune } from './dsp/retune'
import { PPQ, SIXTEENTH, type BeatMark, type DrumHit, type Edits, type HeardNote, type Key, type ScrapKind, type Transcription, type WrittenChord, type WrittenNote } from './model'
import { strumRhythm } from './music/chart'
import { endOf } from './music/chords'
import { placeHits, readBeat } from './music/drums'
import { grooveFor, weightOf, type Onset } from './music/groove'
import { placeChords, transposeChords } from './music/harmony'
import { rankKeys, transposeKey } from './music/key'
import { findRhythm, rhythmOptions, tickAt, timeAt } from './music/rhythm'
import { octaveToFit } from './music/tab'

/** The slow half: depends only on the audio, so it is worth keeping between edits. */
export interface Listening {
  heard: HeardNote[]
  /** Cents from A = 440. */
  tuning: number
  /** What was sung at each moment, as a fractional MIDI pitch every `HOP_SECONDS`, and NaN where there is none. */
  pitch: Float32Array
  /** What can be told of any sound, whether or not it is a tune. */
  rough: Rough
  /** What was hit, if it is a beat. */
  hits: Hit[]
}

export function listen(samples: Float32Array, sampleRate: number): Listening {
  const track = trackPitch(samples, sampleRate)
  const { notes, tuning } = findNotes(track)
  return { heard: notes, tuning: Math.round(tuning * 100), pitch: track.midi, rough: roughly(samples, sampleRate), hits: findHits(samples, sampleRate) }
}

/** The quick half: what the notes mean under the current settings. */
export function write(listening: Pick<Listening, 'heard' | 'tuning'>, edits: Edits = {}): Transcription {
  const { notes, beats, tempo } = edits.tune ?? findRhythm(listening.heard, rhythmOptions(edits))
  return { notes, beats, tempo, heard: listening.heard, tuning: listening.tuning, keys: rankKeys(notes) }
}

/** A note on the page starts where the rhythm puts it, which may be this far from where it was sung. */
const NEARBY = 0.2

/**
 * How a version's recording is to be pulled into tune, or null if it is not. A note moved by hand is sung where it was moved to.
 * The page says what to sing and the recording when, as a note that starts late is still that note and not the one before it.
 */
export function retuneOf(kind: ScrapKind, edits: Edits, listening: Pick<Listening, 'heard' | 'tuning'>): Retune | null {
  if (kind !== 'tune' || !edits.inTune) return null
  const { heard, tuning } = listening
  const own = tuning / 100
  let aims = heard.map(({ start, end, pitch }) => ({ start, end, pitch: pitch + own }))
  if (edits.tune) {
    const { notes, beats, tempo } = edits.tune
    const page = notes.map((n) => ({ start: timeAt(beats, tempo, n.tick), end: timeAt(beats, tempo, n.tick + n.length), pitch: n.pitch + own }))
    const nearest = <T extends { start: number }>(all: T[], t: number) => all.reduce((a, b) => (Math.abs(b.start - t) < Math.abs(a.start - t) ? b : a))
    aims = page.map((n) => {
      const sung = heard.length ? nearest(heard, n.start) : null
      // Only if each is the nearest to the other, or a note put in by hand would take the place of the one beside it.
      if (!sung || Math.abs(sung.start - n.start) > NEARBY || nearest(page, sung.start) !== n) return n
      return { ...n, start: sung.start, end: Math.max(n.end, sung.end) }
    })
  }
  return aims.length ? { aims, amount: edits.inTune, grip: edits.grip ?? 'gentle' } : null
}

/**
 * What a kit plays in place of a beat's recording, or null if the recording is what is heard. Times are moments of the
 * recording, so that whatever is done to that, in time or speed, can be done to these. One put in by hand may be before its start.
 */
export function strokesOf(kind: ScrapKind, edits: Edits, { hits }: Pick<Listening, 'hits'>): Stroke[] | null {
  const beat = kind === 'beat' && edits.asDrums ? readBeat(hits, edits) : null
  return beat && beat.hits.length ? beat.hits.map(({ tick, drum, level }) => ({ at: timeAt(beat.beats, beat.tempo, tick), drum, level })) : null
}

/** Drums made up for a tune or a strum, on its beat map as it is read now. */
export interface Backing {
  hits: DrumHit[]
  beats: BeatMark[]
  tempo: number
  /** The end of the last bar with anything in it. */
  end: number
}

/** How loud a sung note was, from the one sung nearest to when it is written, if there is one near enough. */
function levelAt(heard: HeardNote[], time: number): number {
  const near = heard.reduce<HeardNote | null>((a, b) => (!a || Math.abs(b.start - time) < Math.abs(a.start - time) ? b : a), null)
  return near && Math.abs(near.start - time) <= NEARBY ? near.level : 0.7
}

/**
 * The drums made up to go with a version, or null if none were asked for or it has no beat to follow. A tune leans by its notes
 * on the page, a strum by when it was struck. Either way the drums are where the take's own beat is, so they drift as it does.
 */
export function backingOf(kind: ScrapKind, edits: Edits, listening: Pick<Listening, 'heard' | 'tuning' | 'rough'>): Backing | null {
  if (!edits.backing || kind === 'beat') return null
  const beatsPerBar = edits.beatsPerBar ?? 4
  let rhythm: { beats: BeatMark[]; tempo: number }
  let onsets: Onset[]
  let end: number
  if (kind === 'tune') {
    if (!listening.heard.length) return null
    const { notes, beats, tempo } = write(listening, edits)
    if (!notes.length) return null
    rhythm = { beats, tempo }
    onsets = notes.map((n) => ({ tick: n.tick, weight: weightOf(levelAt(listening.heard, timeAt(beats, tempo, n.tick)), n.length) }))
    end = endOf(notes)
  } else {
    const { attacks, to } = listening.rough
    const found = attacks.length ? strumRhythm(listening.rough, edits) : null
    if (!found) return null
    rhythm = found
    const ticks = attacks.map((a) => tickAt(found.beats, found.tempo, a))
    onsets = ticks.map((tick, i) => ({ tick, weight: weightOf(1, (ticks[i + 1] ?? tick + PPQ) - tick) }))
    // As `readStrum` has it: a last strum lasts half a beat at least.
    end = tickAt(found.beats, found.tempo, Math.min(to, attacks[attacks.length - 1] + 30 / found.tempo))
  }
  const { style, drums } = edits.backing
  const hits = drums ? placeHits(drums, rhythm) : grooveFor({ onsets, beatsPerBar, end }, style)
  const bar = beatsPerBar * PPQ
  return { hits, ...rhythm, end: Math.ceil(Math.max(end - SIXTEENTH, (hits.at(-1)?.tick ?? 0) + 1) / bar) * bar }
}

/** What a kit plays with a tune or a strum, at moments of its recording, or null if nothing. */
export function strokesUnder(kind: ScrapKind, edits: Edits, listening: Pick<Listening, 'heard' | 'tuning' | 'rough'>): Stroke[] | null {
  const backing = backingOf(kind, edits, listening)
  return backing?.hits.length ? backing.hits.map(({ tick, drum, level }) => ({ at: timeAt(backing.beats, backing.tempo, tick), drum, level })) : null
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
