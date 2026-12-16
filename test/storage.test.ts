import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { newArrangement, pinned, usesOf } from '../src/core/arrangement'
import { mergeScraps } from '../src/core/merge'
import { addTake, newScrap, newSong, removeVersion, type Recording } from '../src/core/model'
import { newPiece } from '../src/core/trial'
import { deleteScrap, loadArrangements, loadRecording, loadScraps, looseRecordings, saveRecording, saveScrap } from '../src/platform/db'
import { base64Pieces } from '../src/platform/native'
import { faultOf } from '../src/platform/recorder'
import { importSong, packSong, unpackSong } from '../src/platform/songfile'

const recording = (id: string): Recording => ({
  id, createdAt: 1, sampleRate: 48000, length: 3, peak: 0.5, pcm: new Int16Array([1, -2, 32767]),
})

test('a take is loose until filed, and loose again when its version is removed', async () => {
  await saveRecording(recording('r1'))
  expect((await looseRecordings([])).map((r) => r.id)).toEqual(['r1'])
  const scrap = newScrap('tune', 'r0', null)
  addTake(scrap, 'r1')
  expect(await looseRecordings([scrap])).toEqual([])
  removeVersion(scrap, scrap.versions[1].id)
  expect((await looseRecordings([scrap])).length).toBe(1)
})

test('deleting a scrap keeps audio another scrap uses', async () => {
  await saveRecording(recording('shared'))
  await saveRecording(recording('own'))
  const [a, b] = [newScrap('tune', 'shared', null, 'a'), newScrap('tune', 'shared', null, 'b')]
  addTake(a, 'own')
  await saveScrap(a)
  await saveScrap(b)
  await deleteScrap(a)
  expect(await loadRecording('own')).toBeNull()
  expect((await loadRecording('shared'))?.pcm).toEqual(recording('shared').pcm)
  expect((await loadScraps()).map((s) => s.name)).toEqual(['b'])
})

test('a loose scrap is stored without the mark', async () => {
  await saveScrap({ ...newScrap('tune', 'x', null, 'was loose'), loose: true })
  expect((await loadScraps()).find((s) => s.name === 'was loose')).not.toHaveProperty('loose')
})

test('a song file carries everything to another device', async () => {
  await saveRecording(recording('r2'))
  const song = newSong('Été / “one”')
  const scrap = newScrap('chords', 'r2', song.id)
  const { song: back, scraps, recordings } = unpackSong(await packSong(song, [scrap]))
  expect(back).toEqual(song)
  expect(scraps).toEqual([scrap])
  expect(recordings).toEqual([recording('r2')])
  await importSong(await packSong(song, [scrap]))
  expect((await loadScraps()).some((s) => s.id === scrap.id)).toBe(true)
  expect(() => unpackSong(new Uint8Array(50))).toThrow('not a song file')
})

test('a song file carries its arrangements, and opening an older one does not undo a newer change', async () => {
  const song = newSong('Arranged')
  const scrap = newScrap('tune', 'r2', song.id)
  const made = newArrangement({ pieces: [{ ...newPiece('p', scrap.id), role: 'Verse', times: 0 }], leadId: 'p' }, 'One way', song.id, 10)
  const file = await packSong(song, [scrap], [made])
  expect(unpackSong(file).arrangements).toEqual([made])
  await importSong(file)
  expect(await loadArrangements()).toEqual([made])
  const later = { ...made, name: 'Another way', updatedAt: 20 }
  await importSong(await packSong(song, [scrap], [later]))
  await importSong(file)
  expect(await loadArrangements()).toEqual([later])
})

test('what is kept says which take was heard, and leaves a choice already made', () => {
  const layout = { pieces: [newPiece('a', 's'), { ...newPiece('b', 's'), versionId: 'old' }, newPiece('c', 'elsewhere')], leadId: null }
  const kept = pinned(layout, (p) => (p.scrapId === 's' ? 'in use' : null))
  expect(kept.pieces.map((p) => p.versionId)).toEqual(['in use', 'old', null])
  expect(layout.pieces[0].versionId).toBeNull()
  expect(usesOf('s', [newArrangement(kept, '', null)]).length).toBe(1)
  expect(usesOf('other', [newArrangement(kept, '', null)]).length).toBe(0)
})

test('a song file saved by 0.4.0 opens, with what its song said on each version', () => {
  const { song, scraps, recordings } = unpackSong(readFileSync(new URL('./fixtures/ode-0.4.0.songbook.zip', import.meta.url)))
  expect(song).toMatchObject({ title: 'Ode', schema: 2 })
  expect(song).not.toHaveProperty('parts')
  expect(scraps.map((s) => [s.name, s.songId, s.versions.map((v) => v.name)])).toEqual([['Tune', song.id, ['Take 1', 'Take 1 (edit)']]])
  expect(scraps[0].versions.map((v) => v.edits.transpose)).toEqual([2, 2])
  expect(scraps[0].versions[0].edits.tune?.notes.length).toBe(16)
  expect(scraps[0].versions[0].edits.chords?.chords.length).toBeGreaterThan(2)
  expect(recordings.map((r) => r.id)).toEqual(scraps[0].versions.map((v) => v.recordingId).slice(0, 1))
})

test('merging keeps takes from both sides and the newer settings', () => {
  const laptop = newScrap('tune', 'r1', null, 'old name', 1)
  const phone = structuredClone(laptop)
  addTake(phone, 'r-phone', 2_000_000_000_000)
  addTake(laptop, 'r-laptop', 2_000_000_000_001)
  laptop.name = 'new name'
  for (const merged of [mergeScraps(laptop, phone), mergeScraps(phone, laptop)]) {
    expect(merged.name).toBe('new name')
    expect(merged.versions.map((v) => v.recordingId).sort()).toEqual(['r-laptop', 'r-phone', 'r1'])
    expect(merged.activeVersionId).toBe(laptop.activeVersionId)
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
