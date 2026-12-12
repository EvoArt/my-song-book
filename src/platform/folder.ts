/**
 * A folder outside the app that the user has chosen and that something else, such as Syncthing, carries between devices.
 *
 * Chrome and Edge on a computer can be given a folder, but may want a click before using it again another day. Android
 * gives the app the folder for good, through `SyncFolderPlugin.java`.
 */

import { Capacitor, registerPlugin } from '@capacitor/core'
import { SyncStopped, type Folder, type FolderFile } from '../core/sync'
import { keptFolder, newFolder } from './memory'
import { isApp, toCache } from './native'

interface SyncFolderPlugin {
  /** No name if the user backed out. */
  choose(): Promise<{ name?: string }>
  /** No name if none has been chosen, or the permission or the folder has gone. */
  current(): Promise<{ name?: string }>
  forget(): Promise<void>
  list(): Promise<{ files: FolderFile[] }>
  /** Copies a file to where the web side can fetch it, and says where that is. */
  copyOut(options: { name: string }): Promise<{ path: string }>
  /** Puts a file from the app's cache into the folder, over any of the same name. */
  copyIn(options: { path: string; name: string }): Promise<FolderFile>
  remove(options: { name: string }): Promise<void>
}
const SyncFolder = registerPlugin<SyncFolderPlugin>('SyncFolder')

/** Not yet in TypeScript's own list. */
type Handle = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
}
type Picker = (o: { id: string; mode: 'readwrite'; startIn: 'documents' }) => Promise<Handle>

export const foldersWork = isApp || 'showDirectoryPicker' in globalThis

export interface Chosen {
  name: string
  folder: Folder
}

/** Must come straight from a click. Null if the user backed out. */
export async function chooseFolder(): Promise<Chosen | null> {
  if (isApp) {
    const { name } = await SyncFolder.choose()
    if (!name) return null
    await newFolder()
    return { name, folder: appFolder }
  }
  let handle: Handle
  try {
    handle = await (globalThis as unknown as { showDirectoryPicker: Picker }).showDirectoryPicker({ id: 'sync', mode: 'readwrite', startIn: 'documents' })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
  await newFolder(handle)
  return { name: handle.name, folder: browserFolder(handle) }
}

/** The folder in use, `'ask'` if the browser wants a click first, or null if there is none. */
export async function openFolder(clicked: boolean): Promise<Chosen | 'ask' | null> {
  if (isApp) {
    const { name } = await SyncFolder.current()
    return name ? { name, folder: appFolder } : null
  }
  const handle = (await keptFolder()) as Handle | undefined
  if (!handle) return null
  const mode = { mode: 'readwrite' } as const
  let state = await handle.queryPermission(mode)
  if (state === 'prompt' && clicked) state = await handle.requestPermission(mode)
  return state === 'granted' ? { name: handle.name, folder: browserFolder(handle) } : 'ask'
}

export async function forgetFolder(): Promise<void> {
  if (isApp) await SyncFolder.forget()
  await newFolder()
}

const gone = () => new SyncStopped('The sync folder could not be opened. It may have been moved or deleted.')

function browserFolder(handle: Handle): Folder {
  const look = async (file: FileSystemFileHandle): Promise<FolderFile> => {
    const { name, size, lastModified } = await file.getFile()
    return { name, size, modified: lastModified }
  }
  return {
    async list() {
      const files: FolderFile[] = []
      try {
        for await (const entry of handle.values()) {
          // One may go while the list is being read.
          if (entry.kind === 'file') await look(entry).then((f) => files.push(f), () => {})
        }
      } catch {
        throw gone()
      }
      return files
    },
    read: async (name) => new Uint8Array(await (await (await handle.getFileHandle(name)).getFile()).arrayBuffer()),
    async write(name, bytes) {
      const file = await handle.getFileHandle(name, { create: true })
      // The browser writes to the side and puts the whole file in place when it is closed.
      const out = await file.createWritable()
      await out.write(bytes)
      await out.close()
      return look(file)
    },
    async remove(name) {
      await handle.removeEntry(name).catch((e: Error) => {
        if (e.name !== 'NotFoundError') throw e
      })
    },
  }
}

const appFolder: Folder = {
  async list() {
    try {
      return (await SyncFolder.list()).files
    } catch {
      throw gone()
    }
  },
  async read(name) {
    const { path } = await SyncFolder.copyOut({ name })
    const response = await fetch(Capacitor.convertFileSrc(path))
    if (!response.ok) throw new Error('It could not be read')
    return new Uint8Array(await response.arrayBuffer())
  },
  async write(name, bytes) {
    const path = await toCache('sync-out', 'file', bytes)
    return SyncFolder.copyIn({ path, name })
  },
  remove: (name) => SyncFolder.remove({ name }),
}
