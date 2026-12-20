import { describe, expect, test } from 'vitest'
import { decodeWav, encodeWav, toFloat, toInt16 } from '../src/core/dsp/wav'
import { convertSong, type SongV1 } from '../src/core/legacy'
import { activeVersion, addTake, copyScrap, copyVersion, inSongOrder, looseScrap, movedIn, newScrap, recordingsUsed, removeVersion, shiftOf, tidyTag } from '../src/core/model'
import { sheetFor, type Listening, write } from '../src/core/transcribe'

describe('versions', () => {
  test('another take and another edit are both versions; only the take brings new audio', () => {
    const scrap = newScrap('chords', 'rec1', null)
    const take2 = addTake(scrap, 'rec2')
    const edit = copyVersion(scrap, take2)
    edit.edits.tempo = 90
    expect(take2.edits.tempo).toBeUndefined()
    expect(scrap.versions.map((v) => [v.name, v.recordingId])).toEqual([['Take 1', 'rec1'], ['Take 2', 'rec2'], ['Take 2 (edit)', 'rec2']])
    expect(activeVersion(scrap)).toBe(edit)
    expect(copyVersion(scrap, edit).name).toBe('Take 2 (edit 2)')
  })

  test('audio shared by two versions is still needed when one goes, and the last version stays', () => {
    const scrap = newScrap('tune', 'rec1', null)
    const edit = copyVersion(scrap, scrap.versions[0])
    removeVersion(scrap, scrap.versions[0].id)
    expect(recordingsUsed([scrap])).toEqual(new Set(['rec1']))
    expect(activeVersion(scrap).id).toBe(edit.id)
    removeVersion(scrap, edit.id)
    expect(scrap.versions).toEqual([edit])
  })
})

describe('shifting a recording', () => {
  test('it plays in the key it is written in, at the speed chosen, and nothing set means as recorded', () => {
    expect(shiftOf({})).toEqual({ semitones: 0, rate: 1 })
    expect(shiftOf({ transpose: -3, speed: 0.8, octave: 1 })).toEqual({ semitones: -3, rate: 0.8 })
  })

  test('a copied version keeps its speed, and changing the copy leaves the first alone', () => {
    const scrap = newScrap('tune', 'rec1', null)
    activeVersion(scrap).edits.speed = 0.9
    const copy = copyVersion(scrap, activeVersion(scrap))
    expect(copy.edits.speed).toBe(0.9)
    copy.edits.speed = 1.2
    expect(scrap.versions[0].edits.speed).toBe(0.9)
  })
})

describe('scraps', () => {
  test('a copy uses the same recording and can be changed without touching the first', () => {
    const scrap = newScrap('tune', 'rec1', 'song', 'Verse')
    scrap.tags = ['riff']
    addTake(scrap, 'rec2')
    activeVersion(scrap).edits.transpose = 2
    const twin = copyScrap(scrap, 'Verse (copy)')
    twin.versions[0].edits.transpose = 5
    twin.tags.push('sad')
    expect(twin).toMatchObject({ name: 'Verse (copy)', songId: 'song', tags: ['riff', 'sad'], versions: [{ recordingId: 'rec2' }] })
    expect(twin.id).not.toBe(scrap.id)
    expect(activeVersion(scrap).edits.transpose).toBe(2)
    expect(scrap.tags).toEqual(['riff'])
  })

  test('a loose recording is the same scrap wherever it is worked out, unless its id is taken', () => {
    const r = { id: 'r1', createdAt: 5, sampleRate: 48000, length: 10, peak: 1 }
    expect(looseScrap(r)).toEqual(looseScrap(r))
    expect(looseScrap(r)).toMatchObject({ id: 'r1', songId: null, loose: true, versions: [{ id: 'r1', recordingId: 'r1' }] })
    expect(looseScrap(r, new Set(['r1'])).id).not.toBe('r1')
  })

  test('tags are kept alike however they are typed', () => {
    expect(tidyTag('  Chorus   Maybe ')).toBe('chorus maybe')
  })
})

describe('the order of a song', () => {
  const made = (name: string, at: number) => ({ ...newScrap('tune', name, 'song', name, at), id: name })
  const [a, b, c, d] = [made('a', 1), made('b', 2), made('c', 3), made('d', 4)]
  const names = (x: { id: string }[]) => x.map((s) => s.id)

  test('until it is changed, scraps are in the order they were first recorded', () => {
    expect(names(inSongOrder([c, a, b]))).toEqual(['a', 'b', 'c'])
    expect(names(inSongOrder([c, a, b], []))).toEqual(['a', 'b', 'c'])
  })

  test('once changed, those it names come first, and one glued in later goes at the end', () => {
    expect(names(inSongOrder([a, b, c, d], ['c', 'a', 'b']))).toEqual(['c', 'a', 'b', 'd'])
    // One that has gone to another song is not here to be shown, and what is left keeps its order.
    expect(names(inSongOrder([a, b], ['c', 'b', 'a']))).toEqual(['b', 'a'])
  })

  test('moving one swaps it with its neighbour, and names every one shown', () => {
    const shown = inSongOrder([a, b, c, d], ['c', 'a'])
    expect(movedIn(shown, 'a', -1)).toEqual(['a', 'c', 'b', 'd'])
    expect(movedIn(shown, 'd', -1)).toEqual(['c', 'a', 'd', 'b'])
    expect(movedIn(shown, 'c', -1)).toEqual(['c', 'a', 'b', 'd'])
    expect(movedIn(shown, 'd', 1)).toEqual(['c', 'a', 'b', 'd'])
    expect(names(inSongOrder([a, b, c, d], movedIn(shown, 'b', 1)))).toEqual(['c', 'a', 'd', 'b'])
  })
})

describe('songs from before scraps stood on their own', () => {
  const old: SongV1 = {
    schema: 1, id: 's', title: 'Old', createdAt: 1, updatedAt: 9, beatsPerBar: 3, transpose: 2, key: { tonic: 7, mode: 'major' },
    parts: [
      { id: 'p1', name: 'Tune', kind: 'tune', activeVersionId: 'v2', versions: [
        { id: 'v1', name: 'Take 1', createdAt: 2, recordingId: 'r1', edits: { octave: 1 } },
        { id: 'v2', name: 'Take 2', createdAt: 3, recordingId: 'r2', edits: {} },
      ] },
      { id: 'p2', name: 'Strumming', kind: 'chords', activeVersionId: 'v3', versions: [{ id: 'v3', name: 'Take 1', createdAt: 4, recordingId: 'r2', edits: {} }] },
    ],
  }

  test('each part becomes a scrap in the song, with what the song said on each version', () => {
    const { song, scraps } = convertSong(old)
    expect(song).toEqual({ schema: 2, id: 's', title: 'Old', createdAt: 1, updatedAt: 9 })
    expect(scraps.map((s) => [s.id, s.name, s.kind, s.songId, s.activeVersionId])).toEqual([['p1', 'Tune', 'tune', 's', 'v2'], ['p2', 'Strumming', 'chords', 's', 'v3']])
    const settings = { transpose: 2, beatsPerBar: 3, key: { tonic: 7, mode: 'major' } }
    expect(scraps.flatMap((s) => s.versions.map((v) => v.edits))).toEqual([{ octave: 1, ...settings }, settings, settings])
    expect(old.parts[0].versions[0].edits).toEqual({ octave: 1 })
  })

  test('correcting the key of one scrap leaves the others alone', () => {
    const { scraps } = convertSong(old)
    const [tune, strum] = scraps
    const listening: Listening = { heard: [{ start: 0, end: 0.5, pitch: 60, cents: 0, level: 1 }, { start: 0.5, end: 1, pitch: 64, cents: 0, level: 1 }], tuning: 0, pitch: new Float32Array(0), rough: { from: 0, to: 1, attacks: [], chroma: [], tuning: 0, ringing: { from: 0, chroma: new Float32Array(0), bass: new Float32Array(0) } }, hits: [] }
    const keyOf = (edits: typeof tune.versions[0]['edits']) => sheetFor(edits, write(listening, edits)).key
    activeVersion(tune).edits.key = { tonic: 9, mode: 'minor' }
    activeVersion(tune).edits.transpose = 0
    expect(keyOf(activeVersion(tune).edits)).toEqual({ tonic: 9, mode: 'minor' })
    expect(keyOf(activeVersion(strum).edits)).toEqual({ tonic: 9, mode: 'major' })
    expect(keyOf(tune.versions[0].edits)).toEqual({ tonic: 9, mode: 'major' })
  })
})

describe('wav', () => {
  test('survives a round trip exactly, from any byte offset', () => {
    const pcm = toInt16(Float32Array.from({ length: 1001 }, (_, i) => Math.sin(i / 9)))
    const wav = encodeWav(pcm, 48000)
    const odd = new Uint8Array(wav.length + 1)
    odd.set(wav, 1)
    const back = decodeWav(odd.subarray(1))
    expect(back.sampleRate).toBe(48000)
    expect(back.pcm).toEqual(pcm)
    expect(toInt16(toFloat(pcm))).toEqual(pcm)
  })
  test('refuses what it cannot read', () => {
    expect(() => decodeWav(new Uint8Array(100))).toThrow('Not a WAV')
  })
})
