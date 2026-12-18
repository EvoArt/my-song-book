import { describe, expect, test } from 'vitest'
import { PPQ, SIXTEENTH, type Edits, type WrittenNote } from '../src/core/model'
import { musicXml, scoreOf, type Score } from '../src/core/musicxml'
import { readBeat } from '../src/core/music/drums'
import { signatureOf } from '../src/core/music/key'
import { listen, sheetFor, write } from '../src/core/transcribe'
import { beatbox, GROOVES } from './support/beat'
import { HUMAN, perform, TUNES } from './support/hum'
import { beatsOf, playedNotes, readMusicXml } from './support/musicxml'
import { CAMPFIRE, strum } from './support/strum'

const EB = { tonic: 3, mode: 'major' } as const
const n = (beat: number, beats: number, pitch: number): WrittenNote => ({ tick: beat * PPQ, length: beats * PPQ, pitch })
const page = (over: Partial<Score>): Score => ({
  title: 'Take', key: EB, tempo: 96, beatsPerBar: 4, notes: [], chords: [], strummed: false, capo: 0, drums: [], end: 8 * PPQ, ...over,
})

describe('the page as MusicXML', () => {
  test('a tune: notes and tab, held across bar lines and chord changes, the chords named on their beats', () => {
    const notes = [n(0, 1, 63), n(1, 4, 70), n(6, 0.5, 66)]
    const read = readMusicXml(musicXml(page({ title: 'Me & you <live>', tempo: 96.4, notes, chords: [{ tick: 0, root: 3, quality: 'major' }, { tick: 3 * PPQ, root: 10, quality: '7' }] })))
    expect(read).toMatchObject({ title: 'Me & you <live>', tempo: 96, beatsPerBar: [4, 4], signatures: [-3, -3] })
    expect(read.parts.map((p) => p.name)).toEqual(['Guitar'])
    const [score, tab] = read.parts[0].staves
    expect([score.tab, tab.tab]).toEqual([false, true])
    // Each note once, as long as it is, however it is split up to be written.
    const played = notes.map((x) => ({ at: x.tick / SIXTEENTH, length: x.length / SIXTEENTH, pitch: x.pitch }))
    expect(playedNotes(score)).toEqual(played)
    expect(playedNotes(tab)).toEqual(played)
    // The B♭ held through the change of chord, and over the bar line.
    expect(beatsOf(score).filter((b) => b.notes[0]?.pitch === 70).map((b) => [b.at, b.notes[0].tied])).toEqual([[4, false], [12, true], [16, true]])
    expect(beatsOf(score).filter((b) => b.chord).map((b) => [b.at, b.chord])).toEqual([[0, 'E♭'], [12, 'B♭7']].map(([at, c]) => [at, (c as string).replace('♭', 'b')]))
    // And the bars are whole.
    for (const bar of score.bars) expect(bar.reduce((sum, b) => sum + b.length, 0)).toBe(16)
  })

  test('a capo moves the tab, never the sound', () => {
    const notes = [n(0, 1, 63), n(1, 1, 70), n(2, 1, 66)]
    for (const capo of [0, 2, 5]) {
      const [score, tab] = readMusicXml(musicXml(page({ notes, capo }))).parts[0].staves
      expect(tab.capo).toBe(capo)
      expect(playedNotes(score).map((x) => x.pitch)).toEqual([63, 70, 66])
      const open = [64, 59, 55, 50, 45, 40]
      for (const beat of beatsOf(tab).filter((b) => !b.rest)) {
        const [note] = beat.notes
        expect(open[note.string! - 1] + capo + note.fret!).toBe(note.pitch)
      }
    }
  })

  test('notes are spelt in the key, and chord changes after the last note are still there', () => {
    const notes = [n(0, 1, 61), n(1, 1, 66), n(2, 1, 68), n(3, 1, 70)]
    const text = musicXml(page({ key: { tonic: 4, mode: 'major' }, notes, chords: [{ tick: 6 * PPQ, root: 6, quality: 'major' }] }))
    // In E major, and the raised fourth is A♯, not B♭.
    expect(text).toContain('<step>C</step><alter>1</alter><octave>4</octave>')
    expect(text).toContain('<step>F</step><alter>1</alter>')
    expect(text).toContain('<step>G</step><alter>1</alter>')
    expect(text).toContain('<step>A</step><alter>1</alter>')
    const [score] = readMusicXml(text).parts[0].staves
    expect(beatsOf(score).filter((b) => b.chord).map((b) => [b.at, b.chord, b.rest])).toEqual([[24, 'F#', true]])
  })

  test('drums on a staff of their own, with as many bars as the rest', () => {
    const drums = [{ tick: 0, drum: 'kick', level: 1 }, { tick: 0, drum: 'hat', level: 0.5 }, { tick: PPQ, drum: 'snare', level: 0.8 }, { tick: 9 * PPQ, drum: 'kick', level: 1 }] as const
    const read = readMusicXml(musicXml(page({ notes: [n(0, 1, 63)], drums: [...drums] })))
    expect(read.parts.map((p) => p.name)).toEqual(['Guitar', 'Drums'])
    const kit = read.parts[1].staves[0]
    expect(kit.drums).toBe(true)
    expect(kit.bars.length).toBe(read.parts[0].staves[0].bars.length)
    expect(beatsOf(kit).filter((b) => !b.rest).map((b) => [b.at, b.notes.map((x) => x.pitch).sort()])).toEqual([[0, [36, 42]], [4, [38]], [36, [36]]])
  })

  test('three in a bar', () => {
    const read = readMusicXml(musicXml(page({ beatsPerBar: 3, notes: [n(0, 2, 63), n(2, 3, 65)], end: 6 * PPQ })))
    expect(read.beatsPerBar).toEqual([3, 3])
    expect(playedNotes(read.parts[0].staves[0])).toEqual([{ at: 0, length: 8, pitch: 63 }, { at: 8, length: 12, pitch: 65 }])
  })
})

describe('from the sound to the page', () => {
  test('a hum: the notes on its card, transposed, with the tab for the capo', () => {
    const { line, tonic } = TUNES.odeToJoy
    const listening = listen(perform(line, { ...HUMAN, tempo: 100 }), 48000)
    for (const edits of [{}, { transpose: -3, capo: 2, speed: 1.25 }] as Edits[]) {
      const written = write(listening, edits)
      const sheet = sheetFor(edits, written)
      const read = readMusicXml(musicXml(scoreOf('Ode', 'tune', edits, listening)!))
      expect(read.tempo).toBe(Math.round(written.tempo * (edits.speed ?? 1)))
      expect(read.signatures[0]).toBe(signatureOf({ tonic: tonic + (edits.transpose ?? 0), mode: 'major' }))
      const [score, tab] = read.parts[0].staves
      const want = sheet.notes.map((x) => ({ at: x.tick / SIXTEENTH, length: x.length / SIXTEENTH, pitch: x.pitch }))
      expect(playedNotes(score)).toEqual(want)
      expect(playedNotes(tab)).toEqual(want)
      expect(tab.capo).toBe(edits.capo ?? 0)
    }
  }, 60000)

  test('a strum: its chords, as the shapes on its card, with drums made up for it', () => {
    const listening = listen(strum({ chords: [[7, 'major'], [0, 'major'], [2, 'major'], [7, 'major']], tempo: 90, pattern: CAMPFIRE }), 48000)
    const plain = readMusicXml(musicXml(scoreOf('Strum', 'chords', {}, listening)!))
    expect(plain.parts.map((p) => p.name)).toEqual(['Guitar'])
    const [score] = plain.parts[0].staves
    const chords = beatsOf(score).filter((b) => b.chord)
    expect(chords.map((b) => b.chord)).toEqual(['G', 'C', 'D', 'G'])
    // Each sounded as it is held: the lowest note its root.
    expect(chords.map((b) => Math.min(...b.notes.map((x) => x.pitch)) % 12)).toEqual([7, 0, 2, 7])
    expect(chords.every((b) => !b.notes[0].tied)).toBe(true)

    const backed = readMusicXml(musicXml(scoreOf('Strum', 'chords', { backing: { style: 'straight' }, capo: 2 }, listening)!))
    expect(backed.parts.map((p) => p.name)).toEqual(['Guitar', 'Drums'])
    const [guitar, tab] = backed.parts[0].staves
    const kit = backed.parts[1].staves[0]
    expect(kit.bars.length).toBe(guitar.bars.length)
    expect(beatsOf(guitar).filter((b) => b.chord).map((b) => b.chord)).toEqual(['G', 'C', 'D', 'G'])
    expect(playedNotes(tab)).toEqual(playedNotes(guitar))
    // A kick on the one of every bar.
    expect(kit.bars.slice(0, 4).map((bar) => bar.find((b) => b.at % 16 === 0)?.notes.some((x) => x.pitch === 36))).toEqual([true, true, true, true])
  }, 60000)

  test('a beat: each hit where its card has it', () => {
    const { samples } = beatbox({ bar: GROOVES.rock, bars: 4, tempo: 95 })
    const listening = listen(samples, 48000)
    const read = readMusicXml(musicXml(scoreOf('Beat', 'beat', {}, listening)!))
    expect(read.parts.map((p) => p.name)).toEqual(['Drums'])
    const beat = readBeat(listening.hits)!
    const kit = read.parts[0].staves[0]
    const sixteenths = beatsOf(kit).filter((b) => !b.rest).flatMap((b) => b.notes.map((x) => [b.at, x.pitch]))
    const NOTE = { kick: 36, snare: 38, hat: 42 }
    expect(sixteenths.sort()).toEqual(beat.hits.map((h) => [h.tick / SIXTEENTH, NOTE[h.drum]]).sort())
    expect(read.tempo).toBe(Math.round(beat.tempo))
  }, 60000)

  test('nothing on the page, nothing to write', () => {
    expect(scoreOf('Quiet', 'tune', {}, listen(new Float32Array(48000), 48000))).toBeNull()
  })
})
