import { describe, expect, test } from 'vitest'
import { toPeak } from '../src/core/dsp/wav'
import { fileName, midiOf, writtenOf, type Written } from '../src/core/export'
import { encodeMidi, type MidiSong } from '../src/core/midi'
import { PPQ, type BeatMark, type Edits } from '../src/core/model'
import { heardAt } from '../src/core/music/grid'
import { signatureOf, transposeKey } from '../src/core/music/key'
import { timeAt } from '../src/core/music/rhythm'
import { listen } from '../src/core/transcribe'
import { AS_NEEDED, layOut, newPiece, traitsOf, type Piece, type Placed, type Traits } from '../src/core/trial'
import { beatbox, GROOVES } from './support/beat'
import { HUMAN, perform, TUNES } from './support/hum'
import { readMidi, secondsAt, type ReadSong } from './support/midi'
import { CAMPFIRE, strum } from './support/strum'

const C = { tonic: 0, mode: 'major' } as const
const ON = { key: true, speed: true, start: true, beat: true }
const OFF = { key: false, speed: false, start: false, beat: false }

describe('a MIDI file', () => {
  const song: MidiSong = {
    name: 'Ode, take 2',
    tempos: [{ tick: 0, bpm: 90 }, { tick: 4 * PPQ, bpm: 104.5 }],
    metres: [{ tick: 0, beats: 1, unit: 8 }, { tick: PPQ / 2, beats: 3, unit: 4 }],
    key: { sharps: -3, minor: true },
    tracks: [
      { name: 'Hum é', channel: 0, program: 0, notes: [{ tick: 0, length: PPQ, pitch: 60, velocity: 90 }, { tick: PPQ, length: 2000, pitch: 62, velocity: 64 }] },
      { name: 'Table', channel: 9, notes: [{ tick: 0, length: 60, pitch: 36, velocity: 127 }, { tick: 0, length: 60, pitch: 42, velocity: 50 }] },
    ],
  }

  test('reads back as it was written', () => {
    const read = readMidi(encodeMidi(song))
    expect(read).toMatchObject({ format: 1, division: PPQ, name: 'Ode, take 2', key: { sharps: -3, minor: true }, metres: song.metres })
    expect(read.tempos.map((t) => ({ ...t, bpm: Math.round(t.bpm * 100) / 100 }))).toEqual(song.tempos)
    expect(read.tracks.map((t) => [t.name, t.program])).toEqual([['Hum é', 0], ['Table', null]])
    expect(read.tracks[0].notes).toEqual(song.tracks[0].notes.map((n) => ({ ...n, channel: 0 })))
    expect(read.tracks[1].notes.map((n) => [n.pitch, n.channel])).toEqual([[36, 9], [42, 9]])
  })

  test('a note that starts where the one before of the same pitch ends is not cut off by it', () => {
    const notes = [0, 1, 2].map((b) => ({ tick: b * PPQ, length: PPQ, pitch: 64, velocity: 80 }))
    const read = readMidi(encodeMidi({ ...song, tracks: [{ name: 'x', channel: 0, notes }] }))
    expect(read.tracks[0].notes.map((n) => [n.tick, n.length])).toEqual([[0, PPQ], [PPQ, PPQ], [2 * PPQ, PPQ]])
  })

  test('what cannot be in one is kept in range', () => {
    const read = readMidi(encodeMidi({ ...song, tracks: [{ name: 'x', channel: 0, notes: [{ tick: -5, length: 0, pitch: 140, velocity: 300 }] }] }))
    expect(read.tracks[0].notes).toEqual([{ tick: 0, length: 1, pitch: 127, velocity: 127, channel: 0 }])
  })
})

/** A steady take, its sound starting at `from` and its first bar line at `bar`, both in seconds of the recording. */
interface Take { tempo: number; beats: number; from?: number; bar?: number; notes?: [beat: number, pitch: number][]; chords?: [beat: number, root: number][]; tuning?: number; marks?: BeatMark[]; own?: { semitones: number; rate: number } }
function take({ tempo, beats, from = 1, bar = 1, notes = [], chords = [], tuning = 0, marks, own = { semitones: 0, rate: 1 } }: Take): { traits: Traits; written: Written } {
  const beatMarks = marks ?? [{ time: bar, tick: 0 }]
  const over = timeAt(beatMarks, tempo, beats * PPQ)
  return {
    traits: { warp: [], from, to: over, done: over - 6 / tempo, key: C, tuning, tuned: false, tempo, beats: beatMarks, beatsPerBar: 4, own },
    written: {
      beats: beatMarks, tempo, beatsPerBar: 4, key: C, tuning, drums: [], end: beats * PPQ,
      notes: notes.map(([beat, pitch]) => ({ tick: beat * PPQ, length: PPQ / 2, pitch })),
      chords: chords.map(([beat, root]) => ({ tick: beat * PPQ, root, quality: 'major' })),
    },
  }
}

function midi(takes: Record<string, Take>, change: Record<string, Partial<Piece>> = {}, leadId: string | null = null): { read: ReadSong; placed: Placed[] } {
  const ids = Object.keys(takes)
  const made = new Map(ids.map((id) => [id, take(takes[id])]))
  const pieces = ids.map((id, i) => ({ ...newPiece(id, id), over: i > 0, fit: i > 0 ? ON : OFF, ...change[id] }))
  const placed = layOut({ pieces, leadId }, new Map(ids.map((id) => [id, made.get(id)!.traits])))
  const song = midiOf('Trial', placed, new Map(ids.map((id) => [id, made.get(id)!.written])), new Map(ids.map((id) => [id, id])), leadId)
  return { read: readMidi(encodeMidi(song)), placed }
}

/** The lowest note at each tick, which for a chord on a guitar is its root. */
function lowest(notes: { tick: number; pitch: number }[]): Map<number, number> {
  const out = new Map<number, number>()
  for (const n of notes) out.set(n.tick, Math.min(out.get(n.tick) ?? 127, n.pitch))
  return out
}
const starts = (read: ReadSong, track = 0) => read.tracks[track].notes.map((n) => n.tick)

describe('a trial as MIDI', () => {
  test('a take that starts on its bar line starts the file, at its own tempo', () => {
    const { read } = midi({ hum: { tempo: 100, beats: 8, notes: [[0, 60], [1, 62], [2.5, 64], [7, 60]] } })
    expect(starts(read)).toEqual([0, 1, 2.5, 7].map((b) => b * PPQ))
    expect(read.tracks[0].notes.map((n) => [n.pitch, n.length])).toEqual([[60, 240], [62, 240], [64, 240], [60, 240]])
    expect(read.tempos.map((t) => Math.round(t.bpm * 1000) / 1000)).toEqual([100])
    expect(read.metres).toEqual([{ tick: 0, beats: 4, unit: 4 }])
    expect(read.key).toEqual({ sharps: 0, minor: false })
  })

  test('one that comes in before its bar line has a short bar first, so that the bars fall where they are heard', () => {
    // Half a beat before the bar: a bar of one eighth.
    const { read } = midi({ hum: { tempo: 100, beats: 8, from: 0.7, notes: [[-0.5, 59], [0, 60], [4, 64]] } })
    expect(read.metres).toEqual([{ tick: 0, beats: 1, unit: 8 }, { tick: PPQ / 2, beats: 4, unit: 4 }])
    expect(starts(read)).toEqual([0, PPQ / 2, 4.5 * PPQ])
    expect(secondsAt(read, PPQ / 2)).toBeCloseTo(0.3, 3)
    expect(secondsAt(read, 4.5 * PPQ)).toBeCloseTo(0.3 + 4 * 0.6, 3)
    // A little over three beats early, as an awkward lead-in: thirteen sixteenths, at a tempo that puts the bar line where it is.
    const odd = midi({ hum: { tempo: 100, beats: 8, from: 1 - 1.95, bar: 1, notes: [[0, 60]] } }).read
    expect(odd.metres[0]).toEqual({ tick: 0, beats: 13, unit: 16 })
    expect(secondsAt(odd, starts(odd)[0])).toBeCloseTo(1.95, 3)
  })

  test('the tempo follows a lead that drifts, so every note is where it is heard', () => {
    const marks = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((b) => ({ time: 1 + 0.6 * b - 0.02 * b * b, tick: b * PPQ }))
    const notes: [number, number][] = [[0, 60], [1.5, 62], [3, 64], [5.25, 65], [7, 67]]
    const { read } = midi({ hum: { tempo: 100, beats: 8, marks, notes } })
    expect(starts(read)).toEqual(notes.map(([b]) => b * PPQ))
    for (const [b] of notes) expect(secondsAt(read, b * PPQ)).toBeCloseTo(timeAt(marks, 100, b * PPQ) - 1, 3)
    expect(read.tempos.length).toBeGreaterThan(5)
  })

  test('a strum fitted at half the speed goes on the bars of the tune, round and round', () => {
    const { read } = midi({
      hum: { tempo: 160, beats: 16, notes: [[0, 64]] },
      riff: { tempo: 80, beats: 4, from: 2, bar: 2, chords: [[0, 0], [2, 7]] },
    }, { riff: { times: AS_NEEDED } })
    expect(read.tracks.map((t) => t.name)).toEqual(['hum', 'riff (chords)'])
    // A beat of the strum is two of the tune's, so its C and G take a bar each.
    const roots = lowest(read.tracks[1].notes)
    expect([...roots.keys()]).toEqual([0, 4, 8, 12].map((b) => b * PPQ))
    expect([...roots.values()].map((p) => p % 12)).toEqual([0, 7, 0, 7])
    // A chord is held until the next.
    expect(read.tracks[1].notes[0].length).toBe(4 * PPQ)
  })

  test('what has not been fitted is written where it is heard, off the beat if that is where it is', () => {
    const { read, placed } = midi({
      hum: { tempo: 100, beats: 8, notes: [[0, 60]] },
      other: { tempo: 120, beats: 4, from: 1, bar: 1, notes: [[0, 67], [1, 67]] },
    }, { other: { fit: OFF, seconds: 0.25 } })
    const [, other] = placed
    expect(other.start).toBeCloseTo(0.25, 6)
    expect(starts(read, 1).map((t) => secondsAt(read, t))).toEqual([expect.closeTo(0.25, 3), expect.closeTo(0.75, 3)])
  })

  test('notes are named as the lead names them, after every shift', () => {
    // 60 cents above the lead, not fitted: nearer to the semitone above.
    const sharp = midi({ hum: { tempo: 100, beats: 4, tuning: -30, notes: [[0, 60]] }, other: { tempo: 100, beats: 4, tuning: 30, notes: [[0, 60]] } }, { other: { fit: OFF } }).read
    expect(sharp.tracks.map((t) => t.notes[0].pitch)).toEqual([60, 61])
    // Fitted, it is moved into the lead's tuning, and transposed as its piece is.
    const moved = midi({ hum: { tempo: 100, beats: 4, tuning: -30, notes: [[0, 60]] }, other: { tempo: 100, beats: 4, tuning: 30, notes: [[0, 60]] } }, { other: { semitones: 2 } }).read
    expect(moved.tracks.map((t) => t.notes[0].pitch)).toEqual([60, 62])
    const own = midi({ hum: { tempo: 100, beats: 4, notes: [[0, 60]], own: { semitones: -3, rate: 1 } } }).read
    expect(own.tracks[0].notes[0].pitch).toBe(57)
  })

  test('a silent piece is left out, and a trial with nothing written has no tracks but still a tempo', () => {
    const { read } = midi({ hum: { tempo: 100, beats: 4, notes: [[0, 60]] }, other: { tempo: 100, beats: 4, notes: [[0, 64]] } }, { other: { volume: 0 } })
    expect(read.tracks.map((t) => t.name)).toEqual(['hum'])
    const empty = midiOf('x', [], new Map(), new Map(), null)
    expect(empty.tracks).toEqual([])
    expect(readMidi(encodeMidi(empty)).tempos).toEqual([{ tick: 0, bpm: 120 }])
  })
  test('with one soloed, only that one is written, on the side it is heard', () => {
    const takes: Record<string, Take> = { hum: { tempo: 100, beats: 4, notes: [[0, 60]] }, other: { tempo: 100, beats: 4, notes: [[0, 64]], chords: [[0, 0]] } }
    expect(midi(takes, { other: { solo: true } }).read.tracks.map((t) => t.name)).toEqual(['other', 'other (chords)'])
    const { read } = midi(takes, { hum: { pan: -1 }, other: { pan: 0.5 } })
    expect(read.tracks.map((t) => t.pan)).toEqual([0, 96, 96])
    expect(midi(takes).read.tracks.map((t) => t.pan)).toEqual([null, null, null])
  })
})

describe('from the sound to the file', () => {
  /** One scrap alone, as `alone` in the platform lays it out. */
  function alone(kind: 'tune' | 'chords' | 'beat', listening: ReturnType<typeof listen>, edits: Edits = {}) {
    const piece = newPiece('take', 'take')
    const [placed] = layOut({ pieces: [piece], leadId: null }, new Map([['take', traitsOf(kind, edits, listening)]]))
    const written = writtenOf(kind, edits, listening)!
    return { placed, written, read: readMidi(encodeMidi(midiOf('Take', [placed], new Map([['take', written]]), new Map([['take', 'Take']]), 'take'))) }
  }

  test('a hum: each note where the page has it in the sound file, which starts with the sound', () => {
    const { line, tonic } = TUNES.odeToJoy
    const listening = listen(perform(line, { ...HUMAN, tempo: 100 }), 48000)
    for (const edits of [{}, { transpose: 2, speed: 0.8 }, { grid: 1 }] as Edits[]) {
      const { placed, written, read } = alone('tune', listening, edits)
      const [track] = read.tracks
      expect(track.notes.length).toBe(written.notes.length)
      expect(track.notes.map((n) => n.pitch)).toEqual(written.notes.map((n) => n.pitch + (edits.transpose ?? 0)))
      // The page as it is heard: through the pull to the beat and the speed, from where the sound starts.
      const page = edits.grid ? traitsOf('tune', edits, listening).beats : written.beats
      const heard = written.notes.map((n) => placed.passes[0] + heardAt(placed.warps[0], timeAt(written.beats, written.tempo, n.tick)) / placed.shift.rate)
      track.notes.forEach((n, i) => {
        expect(Math.abs(secondsAt(read, n.tick) - heard[i])).toBeLessThan(0.002)
        expect(Math.abs(secondsAt(read, n.tick) - placed.passes[0] - timeAt(page, written.tempo, written.notes[i].tick) / placed.shift.rate)).toBeLessThan(0.01)
      })
      // And the bar lines are the file's.
      const firstBar = read.metres.at(-1)!.tick
      for (const [i, n] of written.notes.entries()) expect((track.notes[i].tick - firstBar - n.tick) % (4 * PPQ)).toBe(0)
      expect(read.key).toEqual({ sharps: signatureOf(transposeKey(written.key!, edits.transpose ?? 0)), minor: false })
      expect(written.key).toEqual({ tonic, mode: 'major' })
    }
  }, 60000)

  test('a strum: its chords, on a guitar', () => {
    const listening = listen(strum({ chords: [[7, 'major'], [0, 'major'], [2, 'major'], [7, 'major']], tempo: 90, pattern: CAMPFIRE }), 48000)
    const { read } = alone('chords', listening)
    expect(read.tracks.map((t) => [t.name, t.program])).toEqual([['Take (chords)', 25]])
    expect([...lowest(read.tracks[0].notes).values()].map((p) => p % 12)).toEqual([7, 0, 2, 7])
  }, 60000)

  test('a beat: its drums, on the drum channel', () => {
    const { samples } = beatbox({ bar: GROOVES.rock, bars: 4, tempo: 95 })
    const { read } = alone('beat', listen(samples, 48000))
    expect(read.tracks.map((t) => t.name)).toEqual(['Take (drums)'])
    const [track] = read.tracks
    expect(new Set(track.notes.map((n) => n.channel))).toEqual(new Set([9]))
    // Bar by bar in sixteenths, as played.
    const bar = 4 * PPQ
    const first = read.metres.at(-1)!.tick
    const drawn = Array.from({ length: 16 }, (_, s) => {
      const here = track.notes.filter((n) => n.tick - first === s * (PPQ / 4)).map((n) => n.pitch)
      return here.includes(36) ? 'k' : here.includes(38) ? 's' : here.includes(42) ? 'h' : '.'
    }).join('')
    expect(drawn).toBe(GROOVES.rock)
    expect(track.notes.filter((n) => n.tick >= first && n.tick < first + bar * 4).length).toBe(4 * [...GROOVES.rock].filter((c) => c !== '.').length)
  }, 60000)
})

test('a sound file is made as loud as it can be, and silence stays silent', () => {
  expect([...toPeak(new Float32Array([0.1, -0.2, 0.05]), 0.8)].map((v) => Math.round(v * 100) / 100)).toEqual([0.4, -0.8, 0.2])
  expect([...toPeak(new Float32Array(3))]).toEqual([0, 0, 0])
})

test('file names', () => {
  expect(fileName('Verse / chorus: take 2?', 'mid')).toBe('Verse  chorus take 2.mid')
  expect(fileName('***', 'wav')).toBe('untitled.wav')
})
