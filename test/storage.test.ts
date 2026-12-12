import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { mergeSongs } from '../src/core/merge'
import { addPart, addTake, newSong, removeVersion, type Recording } from '../src/core/model'
import { deleteSong, loadRecording, loadSongs, looseRecordings, saveRecording, saveSong } from '../src/platform/db'
import { base64Pieces } from '../src/platform/native'
import { faultOf } from '../src/platform/recorder'
import { importSong, packSong, unpackSong } from '../src/platform/songfile'

const recording = (id: string): Recording => ({
  id, createdAt: 1, sampleRate: 48000, length: 3, peak: 0.5, pcm: new Int16Array([1, -2, 32767]),
})

test('a take is loose until filed, and loose again when its version is removed', async () => {
  await saveRecording(recording('r1'))
  expect((await looseRecordings([])).map((r) => r.id)).toEqual(['r1'])
  const song = newSong('x')
  const part = addPart(song, 'tune', 'r1')
  expect(await looseRecordings([song])).toEqual([])
  removeVersion(song, part, part.versions[0].id)
  expect((await looseRecordings([song])).length).toBe(1)
})

test('deleting a song keeps audio another song uses', async () => {
  await saveRecording(recording('shared'))
  await saveRecording(recording('own'))
  const [a, b] = [newSong('a'), newSong('b')]
  addPart(a, 'tune', 'shared')
  addPart(a, 'tune', 'own')
  addPart(b, 'tune', 'shared')
  await saveSong(a)
  await saveSong(b)
  await deleteSong(a)
  expect(await loadRecording('own')).toBeNull()
  expect((await loadRecording('shared'))?.pcm).toEqual(recording('shared').pcm)
  expect((await loadSongs()).map((s) => s.title)).toEqual(['b'])
})

test('a song file carries everything to another device', async () => {
  await saveRecording(recording('r2'))
  const song = newSong('Été / “one”')
  addPart(song, 'chords', 'r2')
  const { song: back, recordings } = unpackSong(await packSong(song))
  expect(back).toEqual(song)
  expect(recordings).toEqual([recording('r2')])
  await importSong(await packSong(song))
  expect((await loadSongs()).some((s) => s.id === song.id)).toBe(true)
  expect(() => unpackSong(new Uint8Array(50))).toThrow('not a song file')
})

test('merging keeps takes from both sides and the newer settings', () => {
  const laptop = newSong('old name')
  const part = addPart(laptop, 'tune', 'r1')
  const phone = structuredClone(laptop)
  addTake(phone, phone.parts[0], 'r-phone', 2_000_000_000_000)
  addTake(laptop, part, 'r-laptop', 2_000_000_000_001)
  laptop.title = 'new name'
  for (const merged of [mergeSongs(laptop, phone), mergeSongs(phone, laptop)]) {
    expect(merged.title).toBe('new name')
    expect(merged.parts[0].versions.map((v) => v.recordingId).sort()).toEqual(['r-laptop', 'r-phone', 'r1'])
    expect(merged.parts[0].activeVersionId).toBe(laptop.parts[0].activeVersionId)
  }
})

test('microphone faults are told apart', () => {
  expect(faultOf(0, 0)).toBe('noAudio')
  expect(faultOf(10, 0)).toBe('silence')
  expect(faultOf(10, 0.001)).toBe('quiet')
  expect(faultOf(10, 0.2)).toBeNull()
})

test('a file crosses to Android in pieces that join up exactly', () => {
  const bytes = Uint8Array.from({ length: 2_000_001 }, (_, i) => (i * 31) % 251)
  const pieces = [...base64Pieces(bytes)]
  expect(pieces.length).toBeGreaterThan(2)
  expect(Buffer.from(pieces.join(''), 'base64').equals(bytes)).toBe(true)
})
