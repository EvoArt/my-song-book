/**
 * Reads a MusicXML file back with alphaTab's own importer, which was written by other people from the standard, so that a
 * mistake in the writer is not repeated here. Times are in sixteenths from the start of the first bar.
 */

import * as alphaTab from '@coderline/alphatab'

export interface ReadNote {
  /** MIDI pitch as it sounds. alphaTab counts tab frets from the capo, as the app does. */
  pitch: number
  /** Tied from the one before: the same note going on. */
  tied: boolean
  /** On a tab staff: 1 is the thinnest string, as on the page. */
  string: number | null
  fret: number | null
}
export interface ReadBeat { at: number; length: number; rest: boolean; chord: string | null; notes: ReadNote[] }
export interface ReadStaff { tab: boolean; drums: boolean; capo: number; bars: ReadBeat[][] }
export interface ReadScore {
  title: string
  tempo: number
  beatsPerBar: number[]
  /** Sharps positive, bar by bar. */
  signatures: number[]
  parts: { name: string; staves: ReadStaff[] }[]
}

/** alphaTab counts 960 to a quarter. */
const SIXTEENTH = 240

export function readMusicXml(text: string): ReadScore {
  const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new TextEncoder().encode(text), new alphaTab.Settings())
  return {
    // alphaTab keeps the spaces of a title from breaking.
    title: score.title.replace(/\u00a0/g, ' '),
    tempo: score.tempo,
    beatsPerBar: score.masterBars.map((m) => m.timeSignatureNumerator),
    signatures: score.masterBars.map((m) => m.keySignature as number),
    parts: score.tracks.map((t) => ({
      name: t.name,
      staves: t.staves.map((s) => ({
        tab: s.showTablature && !s.isPercussion,
        drums: s.isPercussion,
        capo: s.capo,
        bars: s.bars.map((b, i) => b.voices[0].beats.map((beat) => ({
          at: (score.masterBars[i].start + beat.playbackStart) / SIXTEENTH,
          length: beat.playbackDuration / SIXTEENTH,
          rest: beat.isRest,
          chord: beat.chord?.name ?? null,
          notes: beat.notes.map((n) => ({
            pitch: n.realValue,
            tied: n.isTieDestination,
            string: s.showTablature && !s.isPercussion && n.string > 0 ? s.tuning.length + 1 - n.string : null,
            fret: s.showTablature && !s.isPercussion && n.fret >= 0 ? n.fret : null,
          })),
        }))),
      })),
    })),
  }
}

/** Every beat of a staff, in order. */
export const beatsOf = (staff: ReadStaff): ReadBeat[] => staff.bars.flat()

/** Each note as it is played: from its start, held through any tied after it. */
export function playedNotes(staff: ReadStaff): { at: number; length: number; pitch: number }[] {
  const out: { at: number; length: number; pitch: number }[] = []
  for (const beat of beatsOf(staff)) {
    for (const n of beat.notes) {
      const held = n.tied ? out.findLast((o) => o.pitch === n.pitch && o.at + o.length === beat.at) : undefined
      if (held) held.length += beat.length
      else out.push({ at: beat.at, length: beat.length, pitch: n.pitch })
    }
  }
  return out
}
