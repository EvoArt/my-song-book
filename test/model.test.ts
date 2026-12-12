import { describe, expect, test } from 'vitest'
import { decodeWav, encodeWav, toFloat, toInt16 } from '../src/core/dsp/wav'
import { activeVersion, addPart, addTake, copyVersion, newSong, recordingsUsed, removeVersion } from '../src/core/model'

describe('versions', () => {
  test('another take and another edit are both versions; only the take brings new audio', () => {
    const song = newSong('x')
    const part = addPart(song, 'chords', 'rec1')
    const take2 = addTake(song, part, 'rec2')
    const edit = copyVersion(song, part, take2)
    edit.edits.tempo = 90
    expect(take2.edits.tempo).toBeUndefined()
    expect(part.versions.map((v) => [v.name, v.recordingId])).toEqual([['Take 1', 'rec1'], ['Take 2', 'rec2'], ['Take 2 (edit)', 'rec2']])
    expect(activeVersion(part)).toBe(edit)
    expect(copyVersion(song, part, edit).name).toBe('Take 2 (edit 2)')
  })

  test('audio shared by two versions is still needed when one goes', () => {
    const song = newSong('x')
    const part = addPart(song, 'tune', 'rec1')
    const edit = copyVersion(song, part, part.versions[0])
    removeVersion(song, part, part.versions[0].id)
    expect(recordingsUsed([song])).toEqual(new Set(['rec1']))
    expect(activeVersion(part).id).toBe(edit.id)
    removeVersion(song, part, edit.id)
    expect(song.parts).toEqual([])
    expect(recordingsUsed([song]).size).toBe(0)
  })

  test('parts of the same kind get different names', () => {
    const song = newSong('x')
    addPart(song, 'tune', 'a')
    expect(addPart(song, 'tune', 'b').name).toBe('Tune 2')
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
