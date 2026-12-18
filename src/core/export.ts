/**
 * What leaves the app: a trial, or one scrap played by itself, as one file of music for any other program.
 *
 * The MIDI file is in time with the sound file of the same trial, so the two can go side by side into a recording
 * program. Its bars and tempo are those of the piece the others are fitted to, and they follow that one as it drifts.
 * Everything else goes where it is heard, so what does not agree is written as it sounds, off the beat, rather than
 * made to agree.
 */

import { DRUM_CHANNEL, type MidiNote, type MidiSong, type MidiTrack } from './midi'
import { PPQ, SIXTEENTH, type BeatMark, type Drum, type DrumHit, type Edits, type Id, type Key, type ScrapKind, type WrittenChord, type WrittenNote } from './model'
import { readStrum } from './music/chart'
import { endOf } from './music/chords'
import { readBeat } from './music/drums'
import { heardAt } from './music/grid'
import { placeChords } from './music/harmony'
import { pc, signatureOf } from './music/key'
import { tickAt, timeAt } from './music/rhythm'
import { strummed } from './music/shapes'
import { backingOf, write, type Listening } from './transcribe'
import { audible } from './mixer'
import type { Placed } from './trial'

/** What is written out for a scrap, as it was sung or played: beats as recorded, and pitches before any shift. */
export interface Written {
  beats: BeatMark[]
  tempo: number
  beatsPerBar: number
  key: Key | null
  /** Cents from A = 440. */
  tuning: number
  notes: WrittenNote[]
  chords: WrittenChord[]
  drums: DrumHit[]
  /** Where the music is over, and so the last chord too. */
  end: number
}

/** Null for a scrap with nothing written out: a tune with no notes, a strum or a beat with no beat to it. */
export function writtenOf(kind: ScrapKind, edits: Edits, listening: Pick<Listening, 'heard' | 'tuning' | 'rough' | 'hits'>): Written | null {
  const { beatsPerBar = 4 } = edits
  const none = { notes: [], chords: [], drums: [] }
  if (kind === 'tune') {
    if (!listening.heard.length) return null
    const { notes, beats, tempo, keys } = write(listening, edits)
    if (!notes.length) return null
    const chords = edits.chords ? placeChords(edits.chords, { beats, tempo }) : []
    const drums = backingOf(kind, edits, listening)?.hits ?? []
    return { ...none, beats, tempo, beatsPerBar, key: edits.key ?? keys[0].key, tuning: listening.tuning, notes, chords, drums, end: endOf(notes, chords) }
  }
  if (kind === 'chords') {
    const strum = readStrum(listening.rough, edits)
    if (!strum) return null
    const { beats, tempo, end } = strum
    const chords = edits.chords ? placeChords(edits.chords, strum) : strum.chords
    const drums = backingOf(kind, edits, listening)?.hits ?? []
    return { ...none, beats, tempo, beatsPerBar, key: edits.key ?? strum.keys[0].key, tuning: listening.rough.tuning, chords, drums, end: Math.max(end, endOf([], chords)) }
  }
  const beat = readBeat(listening.hits, edits)
  if (!beat) return null
  return { ...none, beats: beat.beats, tempo: beat.tempo, beatsPerBar, key: null, tuning: 0, drums: beat.hits, end: beat.end }
}

/** General MIDI. */
const PIANO = 0
const GUITAR = 25
const DRUM_NOTE: Record<Drum, number> = { kick: 36, snare: 38, hat: 42 }

/** Without a beat anywhere, the file still needs one. */
const PLAIN_TEMPO = 120
/** A bar begun sooner than this after the start is taken to begin at the start. */
const NO_PICKUP = 0.03

/** When a moment of a piece's recording is heard in the trial, the nth time round. */
const heardIn = (p: Placed, moment: number, pass: number) => p.passes[pass] + heardAt(p.warps[pass], moment) / p.shift.rate

/** Seconds of the trial to ticks of the file, and the tempo and metre that make those ticks fall where they are heard. */
interface Clock {
  tickOf: (seconds: number) => number
  tempos: MidiSong['tempos']
  metres: MidiSong['metres']
}

/**
 * The clock of the file, from the beat of `guide`. Its bars are the file's bars, and the file starts with the trial. If the
 * first bar line comes a little after that, the file starts with a short bar, a pickup, to get there.
 */
function clockOf(guide: Placed | undefined, written: Written | undefined): Clock {
  if (!guide || !written || guide.tempo === null || !written.beats.length) {
    return { tickOf: (s) => (s * PLAIN_TEMPO * PPQ) / 60, tempos: [{ tick: 0, bpm: PLAIN_TEMPO }], metres: [{ tick: 0, beats: written?.beatsPerBar ?? 4, unit: 4 }] }
  }
  const tempo = guide.tempo
  const round = (guide.round ?? 0) * PPQ
  const last = guide.passes.length - 1
  // Where each beat of it is heard, every time round. A time round has the last word over what is left of the one before.
  const all: BeatMark[] = guide.passes.flatMap((_, k) =>
    written.beats.filter((b) => (k === 0 || b.tick >= 0) && (k === last || b.tick < round)).map((b) => ({ time: heardIn(guide, b.time, k), tick: b.tick + k * round })))
  const marks: BeatMark[] = []
  for (const m of all.sort((a, b) => a.time - b.time)) {
    const before = marks.at(-1)
    if (!before || (m.time > before.time + 1e-4 && m.tick > before.tick)) marks.push(m)
  }
  const own = (s: number) => tickAt(marks, tempo, s)
  const bar = written.beatsPerBar * PPQ
  const startTick = own(0)
  const barLine = Math.ceil((startTick - 1) / bar) * bar
  const barAt = timeAt(marks, tempo, barLine)
  const pickup = barAt < NO_PICKUP ? 0 : Math.max(1, Math.round((barLine - startTick) / SIXTEENTH)) * SIXTEENTH
  const tickOf = (s: number) => (pickup && s < barAt ? (pickup * s) / barAt : pickup + own(s) - barLine)

  // Each stretch between two marks has a tempo of its own. Beyond them it carries on at the tempo it is read at.
  const bpmFrom = (i: number) => (i < 0 || i >= marks.length - 1 ? tempo : ((marks[i + 1].tick - marks[i].tick) / PPQ) * (60 / (marks[i + 1].time - marks[i].time)))
  const tempos: MidiSong['tempos'] = pickup ? [{ tick: 0, bpm: ((pickup / PPQ) * 60) / barAt }] : []
  const firstAfter = marks.findIndex((m) => m.time > Math.max(barAt, 0))
  const push = (tick: number, bpm: number) => {
    if (Math.abs((tempos.at(-1)?.bpm ?? 0) - bpm) > 0.01) tempos.push({ tick, bpm })
  }
  push(pickup, bpmFrom(firstAfter < 0 ? marks.length - 1 : firstAfter - 1))
  if (firstAfter >= 0) for (let i = firstAfter; i < marks.length; i++) push(Math.round(tickOf(marks[i].time)), bpmFrom(i))

  const metres: MidiSong['metres'] = []
  if (pickup) {
    const n = pickup / SIXTEENTH
    metres.push(n % 4 === 0 ? { tick: 0, beats: n / 4, unit: 4 } : n % 2 === 0 ? { tick: 0, beats: n / 2, unit: 8 } : { tick: 0, beats: n, unit: 16 })
  }
  metres.push({ tick: pickup, beats: written.beatsPerBar, unit: 4 })
  return { tickOf, tempos, metres }
}

/**
 * A trial as a MIDI file. `written` and `names` go by piece; a piece with nothing written is left out, and so is one that is
 * not heard. Each is on the side it is heard on. The lead is the piece the others are fitted to.
 */
export function midiOf(name: string, placed: Placed[], written: ReadonlyMap<Id, Written>, names: ReadonlyMap<Id, string>, leadId: Id | null): MidiSong {
  const isHeard = audible(placed.map((p) => p.piece))
  const heard = placed.filter((p) => isHeard(p.piece) && written.has(p.piece.id))
  const lead = placed.find((p) => p.piece.id === leadId) ?? placed[0]
  const guide = [lead, ...heard].find((p) => p && p.tempo !== null && written.get(p.piece.id)?.beats.length)
  const clock = clockOf(guide, guide && written.get(guide.piece.id))
  const keyed = [lead, ...heard].find((p) => p?.key)
  // The notes are named as the lead names them, so one sung a little sharp of it is not a semitone out.
  const reference = (lead && written.get(lead.piece.id)?.tuning) ?? null

  const tracks: MidiTrack[] = []
  let channel = 0
  const nextChannel = () => {
    const c = channel % 15
    channel++
    return c >= DRUM_CHANNEL ? c + 1 : c
  }
  for (const p of heard) {
    const w = written.get(p.piece.id)!
    const label = names.get(p.piece.id) ?? 'Untitled'
    const up = Math.round(p.shift.semitones + (w.tuning - (reference ?? w.tuning)) / 100)
    const round = p.round === null ? null : p.round * PPQ
    const last = p.passes.length - 1
    /** Whether a place on its page is heard the nth time round, rather than under the next. */
    const keeps = (tick: number, k: number) => round === null || ((k === 0 || tick >= 0) && (k === last || tick < round))
    const at = (tick: number, k: number) => clock.tickOf(heardIn(p, timeAt(w.beats, w.tempo, tick), k))
    const note = (from: number, to: number, pitch: number, velocity: number): MidiNote[] => {
      const [a, b] = [Math.max(0, Math.round(from)), Math.round(to)]
      return b > 0 && b > a ? [{ tick: a, length: b - a, pitch, velocity }] : []
    }

    const notes = p.passes.flatMap((_, k) => w.notes.filter((n) => keeps(n.tick, k)).flatMap((n) => note(at(n.tick, k), at(n.tick + n.length, k), n.pitch + up, 90)))
    const pan = p.piece.pan || undefined
    if (notes.length) tracks.push({ name: label, channel: nextChannel(), program: PIANO, pan, notes })

    const chords = p.passes.flatMap((_, k) => w.chords.flatMap((c, i) => {
      if (!keeps(c.tick, k)) return []
      const stop = Math.min(w.chords[i + 1]?.tick ?? w.end, k < last && round !== null ? round : Infinity)
      return strummed({ root: pc(c.root + up), quality: c.quality }).flatMap((pitch) => note(at(c.tick, k), at(stop, k), pitch, 70))
    }))
    if (chords.length) tracks.push({ name: `${label} (chords)`, channel: nextChannel(), program: GUITAR, pan, notes: chords })

    const drums = p.passes.flatMap((_, k) => w.drums.filter((h) => keeps(h.tick, k)).flatMap((h) => {
      const from = at(h.tick, k)
      return note(from, from + SIXTEENTH / 2, DRUM_NOTE[h.drum], 30 + 97 * h.level)
    }))
    if (drums.length) tracks.push({ name: `${label} (drums)`, channel: DRUM_CHANNEL, notes: drums })
  }
  return {
    name, tempos: clock.tempos, metres: clock.metres, tracks,
    ...(keyed?.key && { key: { sharps: signatureOf(keyed.key), minor: keyed.key.mode === 'minor' } }),
  }
}

/** A name that any system will take for a file. */
export const fileName = (name: string, ending: string): string => `${name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'untitled'}.${ending}`
