/** Storage on this device. Audio is kept apart from its description so that lists do not load it. */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { recordingsUsed, type Id, type Recording, type RecordingInfo, type Song } from './model'
type Listening = unknown

/** Raise this whenever `listen` changes, so that old results are worked out again. */
const LISTENING_VERSION = 1

interface Schema extends DBSchema {
  songs: { key: Id; value: Song }
  recordings: { key: Id; value: RecordingInfo }
  audio: { key: Id; value: Int16Array<ArrayBuffer> }
  listenings: { key: Id; value: { version: number; listening: Listening } }
}

let opening: Promise<IDBPDatabase<Schema>> | null = null

function db(): Promise<IDBPDatabase<Schema>> {
  return (opening ??= openDB<Schema>('my-song-book', 1, {
    upgrade(d) {
      d.createObjectStore('songs', { keyPath: 'id' })
      d.createObjectStore('recordings', { keyPath: 'id' })
      d.createObjectStore('audio')
      d.createObjectStore('listenings')
    },
  }))
}

/** Asks the browser not to clear our storage when the disk runs low. */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.().catch(() => false)
}

export async function loadSongs(): Promise<Song[]> {
  return (await (await db()).getAll('songs')).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveSong(song: Song): Promise<void> {
  await (await db()).put('songs', song)
}

export async function saveRecording({ pcm, ...info }: Recording): Promise<void> {
  const tx = (await db()).transaction(['recordings', 'audio'], 'readwrite')
  await Promise.all([tx.objectStore('recordings').put(info), tx.objectStore('audio').put(pcm, info.id), tx.done])
}

export async function loadRecording(id: Id): Promise<Recording | null> {
  const d = await db()
  const [info, pcm] = await Promise.all([d.get('recordings', id), d.get('audio', id)])
  return info && pcm ? { ...info, pcm } : null
}

export async function allRecordings(): Promise<RecordingInfo[]> {
  return (await db()).getAll('recordings')
}

/** The song only. Its recordings are left, and are loose unless another song has them. */
export async function removeSong(id: Id): Promise<void> {
  await (await db()).delete('songs', id)
}

/** Recordings that belong to no song: not filed yet, or left behind when a version was removed. */
export async function looseRecordings(songs: Song[]): Promise<RecordingInfo[]> {
  const used = recordingsUsed(songs)
  return (await (await db()).getAll('recordings')).filter((r) => !used.has(r.id)).sort((a, b) => b.createdAt - a.createdAt)
}

export async function deleteRecordings(ids: Iterable<Id>): Promise<void> {
  const tx = (await db()).transaction(['recordings', 'audio', 'listenings'], 'readwrite')
  for (const id of ids) {
    for (const store of ['recordings', 'audio', 'listenings'] as const) void tx.objectStore(store).delete(id)
  }
  await tx.done
}

/** Deletes a song and whatever audio no other song uses. */
export async function deleteSong(song: Song): Promise<void> {
  await (await db()).delete('songs', song.id)
  const stillUsed = recordingsUsed(await loadSongs())
  await deleteRecordings([...recordingsUsed([song])].filter((id) => !stillUsed.has(id)))
}

export async function cachedListening(id: Id): Promise<Listening | null> {
  const hit = await (await db()).get('listenings', id)
  return hit?.version === LISTENING_VERSION ? hit.listening : null
}

export async function cacheListening(id: Id, listening: Listening): Promise<void> {
  await (await db()).put('listenings', { version: LISTENING_VERSION, listening }, id)
}

/** Added for the tests: lets go of the database, as closing the app would. */
export async function close(): Promise<void> {
  ;(await db()).close()
}
