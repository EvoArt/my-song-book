/** When to sync, and what to say about it. The syncing itself is in `core/sync.ts`. */

import type { Arrangement } from '../core/arrangement'
import type { Scrap, Song } from '../core/model'
import { sync, SyncStopped, type Folder, type Local } from '../core/sync'
import { allRecordings, deleteRecordings, loadRecording, saveRecording } from '../platform/db'
import { chooseFolder, foldersWork, forgetFolder, openFolder, type Chosen } from '../platform/folder'
import { memory } from '../platform/memory'
import { book, onChanged, refresh, swapArrangement, swapScrap, swapSong } from './store.svelte'

const NAME = 'sync-folder'
const HEARD = 'sync-heard'
/** Long enough that a run of edits goes as one. */
const SETTLE = 3000
/** How often to see whether anything has arrived. It only lists the folder, unless something has. */
const ROUTINE = 20_000

export const share = $state({
  /** The name of the folder, or null when sync is off. */
  name: localStorage.getItem(NAME),
  working: false,
  /** The browser wants a click before it will open the folder again. */
  asking: false,
  text: '',
  problem: '',
  last: 0,
  /** When something last came from another device. */
  heard: Number(localStorage.getItem(HEARD)),
  missing: 0,
})

let held = false
let wanted = false
let timer: ReturnType<typeof setTimeout> | undefined

/** While a take is being recorded, nothing else should be using the phone's processor. */
export function holdSync(hold: boolean): void {
  held = hold
  if (!hold && wanted) soon()
}

function soon(delay = SETTLE): void {
  if (share.name === null) return
  wanted = true
  clearTimeout(timer)
  timer = setTimeout(() => void run(() => openFolder(false)), delay)
}

/** Call once, when the songs have been loaded. Returns how to stop. */
export function startSync(): () => void {
  if (!foldersWork) return () => {}
  onChanged(() => soon())
  soon(0)
  const routine = setInterval(() => !document.hidden && !share.asking && soon(0), ROUTINE)
  // Also on the way out: Android may not leave the app running long enough to wait.
  const seen = () => void ((!document.hidden || wanted) && soon(0))
  document.addEventListener('visibilitychange', seen)
  return () => {
    clearTimeout(timer)
    clearInterval(routine)
    document.removeEventListener('visibilitychange', seen)
  }
}

/** These two come from a click, which the browser insists on. */
export const choose = () => run(chooseFolder)
export const syncNow = () => run(() => openFolder(true))

export async function stopSharing(): Promise<void> {
  clearTimeout(timer)
  wanted = false
  localStorage.removeItem(NAME)
  Object.assign(share, { name: null, asking: false, text: '', problem: '', last: 0, missing: 0 })
  await forgetFolder()
}

async function run(open: () => Promise<Chosen | 'ask' | null>): Promise<void> {
  if (share.working || held) return
  share.working = true
  clearTimeout(timer)
  try {
    const chosen = await open()
    share.asking = chosen === 'ask'
    if (chosen === 'ask') {
      share.problem = ''
      return
    }
    if (!chosen) {
      // Either the user backed out of choosing, or Android no longer lets the app in.
      if (share.name !== null && open !== chooseFolder) throw new SyncStopped('The sync folder is no longer open to this app. Choose it again.')
      return
    }
    share.name = chosen.name
    localStorage.setItem(NAME, chosen.name)
    wanted = false
    // Two tabs share one database. The second leaves it to the first.
    await navigator.locks.request('sync', { ifAvailable: true }, async (lock) => {
      if (lock) await work(chosen.folder)
    })
  } catch (e) {
    share.problem = (e as Error).message
    if (!(e instanceof SyncStopped)) console.warn(e)
  } finally {
    share.working = false
    share.text = ''
    if (wanted && !share.asking && !share.problem) soon()
  }
}

async function work(folder: Folder): Promise<void> {
  const { again, news, missing, problems } = await sync(local, folder, memory, (text) => (share.text = text))
  if (news) {
    await refresh()
    book.arrivals++
    share.heard = Date.now()
    localStorage.setItem(HEARD, String(share.heard))
  }
  share.last = Date.now()
  share.missing = missing
  share.problem = [...new Set(problems)].join('. ')
  if (again) wanted = true
}

const local: Local = {
  songs: () => $state.snapshot(book.songs) as Song[],
  scraps: () => $state.snapshot(book.scraps.filter((s) => !s.loose)) as Scrap[],
  arrangements: () => $state.snapshot(book.arrangements) as Arrangement[],
  recordings: allRecordings,
  loadRecording,
  saveRecording,
  deleteRecording: (id) => deleteRecordings([id]),
  swapSong,
  swapScrap,
  swapArrangement,
}
