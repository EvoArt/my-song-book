/** Storage on this device. Audio is kept apart from its description so that lists do not load it. */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Arrangement } from '../core/arrangement'
import { convertSong, type SongV1 } from '../core/legacy'
import { recordingsUsed, type Id, type Recording, type RecordingInfo, type Scrap, type Song } from '../core/model'
import type { Listening } from '../core/transcribe'

/** Raise this whenever `listen` changes, so that old results are worked out again. */
const LISTENING_VERSION = 3

interface Schema extends DBSchema {
  /**
   * Songs as 0.4.0 left them, with their parts inside. Copied into `songs2` and `scraps` when this version first opened
   * the database, and since then neither read nor written. Kept for a release or two in case the copying went wrong.
   */
  songs: { key: Id; value: SongV1 }
  songs2: { key: Id; value: Song }
  scraps: { key: Id; value: Scrap }
  arrangements: { key: Id; value: Arrangement }
  recordings: { key: Id; value: RecordingInfo }
  audio: { key: Id; value: Int16Array<ArrayBuffer> }
  listenings: { key: Id; value: { version: number; listening: Listening } }
}

let opening: Promise<IDBPDatabase<Schema>> | null = null

function db(): Promise<IDBPDatabase<Schema>> {
  return (opening ??= open().catch((e) => {
    opening = null
    throw e
  }))
}

const open = () => new Promise<IDBPDatabase<Schema>>((resolve, reject) => {
  // A tab still running an older version holds the database at its old shape until it is closed.
  const blocked = () => reject(new Error('My Song Book is open in another tab or window, from before it was updated. Close that one, then reload this.'))
  openDB<Schema>('my-song-book', 3, {
    blocked,
    // A newer version wants to change the database: let it, and open it again when next needed.
    blocking() {
      void opening?.then((d) => d.close())
      opening = null
    },
    async upgrade(d, old, _, tx) {
      if (old < 1) {
        d.createObjectStore('songs', { keyPath: 'id' })
        d.createObjectStore('recordings', { keyPath: 'id' })
        d.createObjectStore('audio')
        d.createObjectStore('listenings')
      }
      if (old < 2) {
        // In the same transaction: if the database fails here, it stays as 0.4.0 left it. A song that cannot be
        // understood is left out, but stays in `songs`.
        const [songs, scraps] = [d.createObjectStore('songs2', { keyPath: 'id' }), d.createObjectStore('scraps', { keyPath: 'id' })]
        for (const before of await tx.objectStore('songs').getAll()) {
          try {
            const after = convertSong(before)
            void songs.put(after.song)
            for (const scrap of after.scraps) void scraps.put(scrap)
          } catch (e) {
            console.error('A song from before could not be converted', before?.id, e)
          }
        }
      }
      if (old < 3) d.createObjectStore('arrangements', { keyPath: 'id' })
    },
  }).then(resolve, reject)
})

/** Asks the browser not to clear our storage when the disk runs low. */
export async function keepStorage(): Promise<void> {
  await navigator.storage?.persist?.().catch(() => false)
}

export async function loadSongs(): Promise<Song[]> {
  return (await (await db()).getAll('songs2')).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveSong(song: Song): Promise<void> {
  await (await db()).put('songs2', song)
}

/** The song only. Its scraps are left where they are. */
export async function removeSong(id: Id): Promise<void> {
  await (await db()).delete('songs2', id)
}

export async function loadScraps(): Promise<Scrap[]> {
  return (await db()).getAll('scraps')
}

export async function saveScrap({ loose: _, ...scrap }: Scrap): Promise<void> {
  await (await db()).put('scraps', scrap)
}

/** The scrap only. Its recordings are left, and are loose unless another scrap has them. */
export async function removeScrap(id: Id): Promise<void> {
  await (await db()).delete('scraps', id)
}

export async function loadArrangements(): Promise<Arrangement[]> {
  return (await (await db()).getAll('arrangements')).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveArrangement(arrangement: Arrangement): Promise<void> {
  await (await db()).put('arrangements', arrangement)
}

/** The arrangement only. The scraps in it are left. */
export async function removeArrangement(id: Id): Promise<void> {
  await (await db()).delete('arrangements', id)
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

/** Recordings that belong to no scrap: not filed yet, or left behind when a version was removed. */
export async function looseRecordings(scraps: Scrap[]): Promise<RecordingInfo[]> {
  const used = recordingsUsed(scraps)
  return (await allRecordings()).filter((r) => !used.has(r.id)).sort((a, b) => b.createdAt - a.createdAt)
}

export async function deleteRecordings(ids: Iterable<Id>): Promise<void> {
  const tx = (await db()).transaction(['recordings', 'audio', 'listenings'], 'readwrite')
  for (const id of ids) {
    for (const store of ['recordings', 'audio', 'listenings'] as const) void tx.objectStore(store).delete(id)
  }
  await tx.done
}

/** Deletes a scrap and whatever audio no other scrap uses. */
export async function deleteScrap(scrap: Scrap): Promise<void> {
  await removeScrap(scrap.id)
  const stillUsed = recordingsUsed(await loadScraps())
  await deleteRecordings([...recordingsUsed([scrap])].filter((id) => !stillUsed.has(id)))
}

export async function cachedListening(id: Id): Promise<Listening | null> {
  const hit = await (await db()).get('listenings', id)
  return hit?.version === LISTENING_VERSION ? hit.listening : null
}

export async function cacheListening(id: Id, listening: Listening): Promise<void> {
  await (await db()).put('listenings', { version: LISTENING_VERSION, listening }, id)
}

/** For tests: the next call opens the database afresh. */
export function closeDatabase(): void {
  void opening?.then((d) => d.close())
  opening = null
}
