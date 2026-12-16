/** A database left by 0.4.0, opened by this version. In a file of its own, so that it starts with no database. */

import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { newScrap, newSong } from '../src/core/model'
import { allRecordings, closeDatabase, loadArrangements, loadScraps, loadSongs, looseRecordings } from '../src/platform/db'
import * as before from './support/v0.4.0/db'
import * as old from './support/v0.4.0/model'

const recording = (id: string) => ({ id, createdAt: 1, sampleRate: 48000, length: 3, peak: 0.5, pcm: new Int16Array([1, -2, 32767]) })

test('songs made by 0.4.0 are there after the update, as scraps, and nothing is lost', async () => {
  const song = old.newSong('Kept', 10)
  const part = old.addPart(song, 'tune', 'r1', 11)
  old.addTake(song, part, 'r2', 12)
  old.addPart(song, 'beat', 'r3', 13)
  song.transpose = -3
  song.beatsPerBar = 3
  const empty = old.newSong('Empty', 14)
  for (const id of ['r1', 'r2', 'r3', 'loose']) await before.saveRecording(recording(id))
  await before.saveSong(song)
  await before.saveSong(empty)
  await before.close()

  const songs = await loadSongs()
  const scraps = await loadScraps()
  expect(songs.map((s) => s.title).sort()).toEqual(['Empty', 'Kept'])
  expect(scraps.map((s) => [s.name, s.songId, s.versions.length]).sort()).toEqual([['Beat', song.id, 1], ['Tune', song.id, 2]])
  for (const v of scraps.flatMap((s) => s.versions)) expect(v.edits).toEqual({ transpose: -3, beatsPerBar: 3 })
  expect((await allRecordings()).map((r) => r.id).sort()).toEqual(['loose', 'r1', 'r2', 'r3'])
  expect((await looseRecordings(scraps)).map((r) => r.id)).toEqual(['loose'])

  // The songs as they were are still there, untouched, in case the conversion went wrong.
  const { openDB } = await import('idb')
  const raw = await openDB('my-song-book')
  expect(raw.version).toBe(3)
  expect((await raw.getAll('songs')).map((s) => s.parts.length).sort()).toEqual([0, 2])
  raw.close()
})

test('songs and scraps from 0.6.1 are there after the update, beside room for arrangements', async () => {
  const { deleteDB, openDB } = await import('idb')
  closeDatabase()
  await deleteDB('my-song-book')
  const song = newSong('From 0.6.1')
  const scrap = newScrap('tune', 'r1', song.id)
  const raw = await openDB('my-song-book', 2, {
    upgrade(d) {
      for (const name of ['songs', 'songs2', 'scraps', 'recordings']) d.createObjectStore(name, { keyPath: 'id' })
      for (const name of ['audio', 'listenings']) d.createObjectStore(name)
    },
  })
  await raw.put('songs2', song)
  await raw.put('scraps', scrap)
  raw.close()
  expect(await loadSongs()).toEqual([song])
  expect(await loadScraps()).toEqual([scrap])
  expect(await loadArrangements()).toEqual([])
})
