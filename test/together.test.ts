import { describe, expect, test } from 'vitest'
import { differences } from '../src/core/compare'
import { PPQ, type Edits, type ScrapKind, type WrittenChord } from '../src/core/model'
import { chordName } from '../src/core/music/chords'
import { barAt, besides, chordsUnder, linesOf, paperOf, type Paper } from '../src/core/together'
import { listen } from '../src/core/transcribe'
import { AS_NEEDED, layOut, newPiece, traitsOf, type Piece, type Traits } from '../src/core/trial'
import { HUMAN, perform, TUNES } from './support/hum'
import { CAMPFIRE, strum } from './support/strum'

const C = { tonic: 0, mode: 'major' } as const
const G = { tonic: 7, mode: 'major' } as const
const ON = { key: true, speed: true, start: true, beat: true }
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
/** "0:C 4:F", by beats. */
const spell = (chords: WrittenChord[]) => chords.map((c) => `${c.tick / PPQ}:${NAMES[c.root]}`).join(' ')

/** Beats on the page for a steady take that starts a second in, as both `layOut` and the paper need them. */
interface Take { tempo: number; beats: number; chords?: [beat: number, root: number][]; key?: typeof C | typeof G; tuning?: number; own?: { semitones: number; rate: number } }
function take({ tempo, beats, chords = [], key = C, tuning = 0, own = { semitones: 0, rate: 1 } }: Take): { traits: Traits; paper: Paper } {
  const marks = [{ time: 1, tick: 0 }]
  const over = 1 + (beats * 60) / tempo
  return {
    traits: { warp: [], from: 1, to: over, done: over - 6 / tempo, key: { ...key, tonic: (key.tonic + own.semitones + 12) % 12 }, tuning, tuned: false, tempo, beats: marks, beatsPerBar: 4, own },
    paper: { beats: marks, tempo, beatsPerBar: 4, key, tuning, chords: chords.map(([beat, root]) => ({ tick: beat * PPQ, root, quality: 'major' })), end: beats * PPQ },
  }
}
function together(tune: Take, riff: Take, change: Partial<Piece> = {}) {
  const [a, b] = [take(tune), take(riff)]
  const pieces = [newPiece('tune', 'tune'), { ...newPiece('riff', 'riff'), over: true, fit: ON, ...change }]
  const [t, r] = layOut({ pieces, leadId: null }, new Map([['tune', a.traits], ['riff', b.traits]]))
  return { under: () => chordsUnder(t, a.paper, r, b.paper), t, r, a, b }
}
const RIFF: Take = { tempo: 100, beats: 8, chords: [[0, 0], [4, 5]] }

describe('the chords of a strum under a tune', () => {
  test('go where they are heard, in the key the tune was sung in', () => {
    expect(spell(together({ tempo: 100, beats: 8 }, RIFF).under())).toBe('0:C 4:F')
    // Fitted, a strum in G is moved to the tune's key, and so are its chords.
    expect(spell(together({ tempo: 100, beats: 8 }, { ...RIFF, key: G, chords: [[0, 7], [4, 2]] }).under())).toBe('0:C 4:G')
    // The tune plays two semitones up, and its chords are written as it was sung.
    expect(spell(together({ tempo: 100, beats: 8, own: { semitones: 2, rate: 1 } }, RIFF).under())).toBe('0:C 4:F')
  })

  test('not fitted, they are written as they sound, at the nearest beat', () => {
    const { under } = together({ tempo: 100, beats: 8 }, { ...RIFF, tempo: 120, key: G, chords: [[0, 7], [4, 2]] }, { fit: { key: false, speed: false, start: false, beat: false } })
    expect(spell(under())).toBe('0:G 3:D')
  })

  test('the tuning of both counts towards which note it is', () => {
    const off = { fit: { ...ON, key: false } }
    // 40 cents above the tune's C is still C. 60 is nearer to what the tune would call D flat.
    expect(spell(together({ tempo: 100, beats: 8, tuning: -10 }, { ...RIFF, tuning: 30 }, off).under())).toBe('0:C 4:F')
    expect(spell(together({ tempo: 100, beats: 8, tuning: -30 }, { ...RIFF, tuning: 30 }, off).under())).toBe('0:D♭ 4:F♯')
  })

  test('a strum at half the speed still lands on the bars', () => {
    expect(spell(together({ tempo: 160, beats: 16 }, { tempo: 80, beats: 8, chords: [[0, 0], [4, 5]] }).under())).toBe('0:C 8:F')
  })

  test('going round, they go round too, and one that goes on into the next time is written once', () => {
    expect(spell(together({ tempo: 100, beats: 16 }, RIFF, { times: AS_NEEDED }).under())).toBe('0:C 4:F 8:C 12:F')
    expect(spell(together({ tempo: 100, beats: 16 }, { ...RIFF, chords: [[0, 0], [4, 5], [6, 0]] }, { times: AS_NEEDED }).under())).toBe('0:C 4:F 6:C 12:F 14:C')
    // Cut to one bar, the second bar of each time round is under the next.
    expect(spell(together({ tempo: 100, beats: 8 }, { ...RIFF, chords: [[0, 0], [2, 7], [4, 5]] }, { times: 2, roundBeats: -4 }).under())).toBe('0:C 2:G 4:C 6:G')
  })

  test('one that came before the tune is written at its start, and none after its end', () => {
    const early = together({ tempo: 100, beats: 8 }, { ...RIFF, beats: 16, chords: [[0, 0], [4, 5], [8, 7], [12, 0]] }, { beats: -5 })
    expect(spell(early.under())).toBe('0:F 3:G 7:C')
    const late = together({ tempo: 100, beats: 8 }, RIFF, { beats: 4 })
    expect(spell(late.under())).toBe('4:C')
    expect(together({ tempo: 100, beats: 8 }, RIFF, { over: false }).under()).toEqual([])
  })

  test('a strum and a hum that both drift: from the sound to the page', () => {
    const { line } = TUNES.odeToJoy
    const hum = listen(perform(line, { ...HUMAN, tempo: 100 }), 48000)
    // In G, so that it has to be moved to the tune's D.
    const played = listen(strum({ chords: [[7, 'major'], [0, 'major'], [2, 'major'], [7, 'major']], tempo: 90, pattern: CAMPFIRE }), 48000)
    const parts: [string, ScrapKind, typeof hum][] = [['hum', 'tune', hum], ['strum', 'chords', played]]
    const pieces = parts.map(([id], i) => ({ ...newPiece(id, id, true), over: i > 0 }))
    const [t, s] = layOut({ pieces, leadId: null }, new Map(parts.map(([id, kind, l]) => [id, traitsOf(kind, {}, l)])))
    const [page, chart] = parts.map(([, kind, l]) => paperOf(kind, {}, l)!)
    expect(spell(chordsUnder(t, page, s, chart))).toBe('0:D 4:G 8:A 12:D')
    expect(linesOf(s, chart)).toEqual(['D', 'G', 'A', 'D'])
    expect(linesOf(t, page)).toEqual([])
    expect(chordName(chart.chords[0], chart.key)).toBe('G')
  }, 60000)
})

describe('what is written out for a scrap', () => {
  test('nothing for a beat, or where nothing was heard', () => {
    const silence = listen(new Float32Array(48000), 48000)
    for (const kind of ['tune', 'chords', 'beat'] as const) expect(paperOf(kind, {}, silence)).toBeNull()
  })

  test('the chords the user chose win, also when every one was left out', () => {
    const played = listen(strum({ chords: [[7, 'major'], [0, 'major']], tempo: 100, pattern: CAMPFIRE }), 48000)
    const heard = paperOf('chords', {}, played)!
    expect(spell(heard.chords)).toBe('0:G 4:C')
    const { beats, tempo } = heard
    expect(paperOf('chords', { chords: { chords: [], beats, tempo } }, played)!.chords).toEqual([])
    expect(spell(paperOf('chords', { chords: { chords: [{ tick: 0, root: 4, quality: 'minor' }], beats, tempo } }, played)!.chords)).toBe('0:E')
  })
})

test('the bar that is sounding, each time round', () => {
  const { t, r, b } = together({ tempo: 100, beats: 16 }, RIFF, { times: AS_NEEDED })
  const bar = 4 * 0.6
  expect([0.1, 1.1, 2.1, 3.1].map((n) => barAt(r, b.paper, n * bar))).toEqual([0, 1, 0, 1])
  expect(barAt(r, b.paper, -1)).toBeNull()
  expect(barAt(t, take({ tempo: 100, beats: 16 }).paper, 5 * bar)).toBeNull()
})

test('what a piece plays on top of, and what plays on top of it', () => {
  const pieces = [false, true, true, false, true].map((over, i) => ({ ...newPiece(`${i}`, 's'), over }))
  const of = (id: string) => besides(pieces, id).map((p) => p.id).join('')
  expect(['0', '1', '2', '3', '4', 'x'].map(of)).toEqual(['12', '02', '01', '4', '3', ''])
  // The first may say it is on top, from when it was not the first.
  expect(besides([{ ...pieces[1] }, pieces[2]], '2').map((p) => p.id)).toEqual(['1'])
})

describe('two versions side by side', () => {
  const tune = { notes: [{ tick: 0, length: PPQ, pitch: 60 }], beats: [], tempo: 100 }
  const say = (a: Edits, b: Edits, kind: ScrapKind = 'tune') => Object.fromEntries(differences(kind, a, b, C).map((d) => [d.what, d.is]))

  test('only what differs is said, and a setting put back is none', () => {
    expect(say({}, {})).toEqual({})
    expect(say({}, { transpose: 0, speed: 1, grid: 0, capo: 0, beatsPerBar: 4 })).toEqual({})
    expect(say({ transpose: -2, inTune: 0.75 }, { grid: 0.5, inTune: 1, grip: 'hard', speed: 0.9 })).toEqual({
      Transpose: ['−2', '0'], Speed: ['100%', '90%'], 'Pulled to the beat': ['0%', '50%'], 'Pulled into tune': ['75%, gently', '100%, hard'],
    })
  })

  test('chords are named as they sound in each', () => {
    const chords = { chords: [{ tick: 0, root: 0, quality: 'major' as const }, { tick: 4 * PPQ, root: 7, quality: '7' as const }], beats: [], tempo: 100 }
    expect(say({ chords }, { chords, transpose: 2 }).Chords).toEqual(['C G7', 'D A7'])
    expect(say({ chords }, {}).Chords).toEqual(['C G7', 'None'])
    expect(say({}, { chords: { ...chords, chords: [] } }, 'chords').Chords).toEqual(['As heard', 'None'])
    const moved = { ...chords, chords: [chords.chords[0], { ...chords.chords[1], tick: 3 * PPQ }] }
    expect(say({ chords }, { chords: moved }).Chords).toEqual(['C G7', 'C G7, but not the same'])
  })

  test('corrected notes, for a tune only', () => {
    const other = { ...tune, notes: [{ ...tune.notes[0], pitch: 61 }] }
    expect(say({}, { tune }).Notes).toEqual(['As heard', '1, corrected'])
    expect(say({ tune }, { tune: other }).Notes).toEqual(['1, corrected', '1, corrected, but not the same'])
    expect(say({ tune }, { tune: structuredClone(tune) })).toEqual({})
    expect(say({}, { tune, inTune: 1 }, 'chords')).toEqual({})
  })
})
