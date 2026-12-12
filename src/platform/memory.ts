/**
 * What sync remembers on this device. Kept apart from the songs, in a database of its own, so that the one holding the
 * songs never has to change shape for it.
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { newId, type Id } from '../core/model'
import type { Kept, Memory } from '../core/sync'

interface Schema extends DBSchema {
  ledgers: { key: Id; value: Kept }
  files: { key: string; value: string }
  settings: { key: string; value: unknown }
}

let opening: Promise<IDBPDatabase<Schema>> | null = null

function db(): Promise<IDBPDatabase<Schema>> {
  return (opening ??= openDB<Schema>('my-song-book-sync', 1, {
    upgrade(d) {
      d.createObjectStore('ledgers')
      d.createObjectStore('files')
      d.createObjectStore('settings')
    },
  }))
}

export const memory: Memory = {
  async device() {
    const d = await db()
    const known = (await d.get('settings', 'device')) as string | undefined
    if (known) return known
    const name = newId().slice(0, 8)
    await d.put('settings', name, 'device')
    return name
  },
  async ledgers() {
    const tx = (await db()).transaction('ledgers')
    const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()])
    return new Map(keys.map((k, i) => [k, values[i]]))
  },
  setLedger: async (id, kept) => void (await (await db()).put('ledgers', kept, id)),
  async files() {
    const tx = (await db()).transaction('files')
    const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()])
    return new Map(keys.map((k, i) => [k, values[i]]))
  },
  setFile: async (name, mark) => void (await (await db()).put('files', mark, name)),
  recordings: async () => ((await (await db()).get('settings', 'recordings')) as Set<Id> | undefined) ?? new Set(),
  setRecordings: async (ids) => void (await (await db()).put('settings', ids, 'recordings')),
}

/** The browser's hold on the folder. The Android app has its own. */
export const keptFolder = async () => (await (await db()).get('settings', 'folder')) as FileSystemDirectoryHandle | undefined

/**
 * Call when a folder has been chosen, or given up. What was read from the last one says nothing about this one. The
 * ledgers do carry over: they are about the songs, not the folder.
 */
export async function newFolder(handle?: FileSystemDirectoryHandle): Promise<void> {
  const tx = (await db()).transaction(['files', 'settings'], 'readwrite')
  void tx.objectStore('files').clear()
  void (handle ? tx.objectStore('settings').put(handle, 'folder') : tx.objectStore('settings').delete('folder'))
  await tx.done
}
