/** Devices, each with a folder, and something like Syncthing that carries files between the folders, badly. */

import { recordingsUsed, type Id, type Recording, type Song } from '../../src/core/model'
import { same } from '../../src/core/same'
import { SyncStopped, type Folder, type FolderFile, type Kept, type Local, type Memory } from '../../src/core/sync'

interface Stored {
  bytes: Uint8Array<ArrayBuffer>
  modified: number
}

let time = 1

export class Device implements Local, Folder {
  // The app's own storage.
  songList: Song[] = []
  audio = new Map<Id, Recording>()
  /** Runs once, the next time a song is about to be swapped: the user getting in first. */
  interrupt: (() => void) | null = null

  songs = () => structuredClone(this.songList)
  recordings = async () => [...this.audio.values()].map(({ pcm: _, ...info }) => info)
  loadRecording = async (id: Id) => this.audio.get(id) ?? null
  saveRecording = async (r: Recording) => void this.audio.set(r.id, r)
  deleteRecording = async (id: Id) => void this.audio.delete(id)
  swapSong = async (id: Id, expected: Song | null, next: Song | null) => {
    this.interrupt?.()
    this.interrupt = null
    const at = this.songList.findIndex((s) => s.id === id)
    if (!same(this.songList[at] ?? null, expected)) return false
    if (next && at >= 0) this.songList[at] = structuredClone(next)
    else if (next) this.songList.push(structuredClone(next))
    else if (at >= 0) this.songList.splice(at, 1)
    return true
  }
  /** The user deletes a song. As the app does it: the audio goes too, unless another song uses it. */
  forgetSong(id: Id) {
    const gone = this.songList.find((s) => s.id === id)!
    this.songList = this.songList.filter((s) => s !== gone)
    const still = recordingsUsed(this.songList)
    for (const r of recordingsUsed([gone])) if (!still.has(r)) this.audio.delete(r)
  }

  // What sync remembers.
  private kept = new Map<Id, Kept>()
  private marks = new Map<string, string>()
  private known = new Set<Id>()
  constructor(readonly name: string) {}
  device = async () => this.name
  ledgers = async () => structuredClone(this.kept)
  setLedger = async (id: Id, k: Kept) => void this.kept.set(id, structuredClone(k))
  files = async () => new Map(this.marks)
  setFile = async (name: string, mark: string) => void this.marks.set(name, mark)
  rememberedRecordings = async () => new Set(this.known)
  setRecordings = async (ids: Set<Id>) => void (this.known = new Set(ids))

  // Its folder.
  disk = new Map<string, Stored>()
  writes = 0
  /** Called before everything done to the folder. Throw to make it fail. */
  trouble: (what: string) => void = () => {}
  private view = (name: string): FolderFile => {
    const { bytes, modified } = this.disk.get(name)!
    return { name, size: bytes.length, modified }
  }
  list = async () => (this.trouble('list'), [...this.disk.keys()].map(this.view))
  read = async (name: string) => {
    this.trouble('read')
    const f = this.disk.get(name)
    if (!f) throw new Error('no such file')
    return f.bytes
  }
  write = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    this.writes++
    try {
      this.trouble('write')
    } catch (e) {
      // Cut off half way, as when Android closes the app.
      this.disk.set(name, { bytes: bytes.slice(0, bytes.length >> 1), modified: ++time })
      throw e
    }
    this.disk.set(name, { bytes, modified: ++time })
    return this.view(name)
  }
  remove = async (name: string) => (this.trouble('remove'), void this.disk.delete(name))

  /** `Local` and `Memory` both have something called `recordings`. */
  memory = (): Memory => ({
    device: this.device, ledgers: this.ledgers, setLedger: this.setLedger, files: this.files, setFile: this.setFile,
    recordings: this.rememberedRecordings, setRecordings: this.setRecordings,
  })
}

/**
 * Carries files between folders much as Syncthing does. There is one latest version of every file, where null means
 * deleted. A device that has changed a file based on the latest makes the next one. If it was based on an older one,
 * the later change wins and the other is kept beside it, and a change beats a deletion.
 */
export class Carrier {
  private latest = new Map<string, { version: number; file: Stored | null }>()
  /** What each device last had, and which version that was. */
  private had = new Map<string, { version: number; file: Stored | null }>()
  private devices: Device[]
  constructor(devices: Device[]) {
    this.devices = devices
  }

  /** One file on one device. Returns whether there was anything to do. */
  private carry(d: Device, name: string): boolean {
    const key = `${d.name}/${name}`
    const had = this.had.get(key) ?? { version: 0, file: null }
    const now = d.disk.get(name) ?? null
    const latest = this.latest.get(name) ?? { version: 0, file: null }
    if (now !== had.file) {
      const upToDate = had.version === latest.version
      if (upToDate || (now && (!latest.file || now.modified > latest.file.modified))) {
        if (!upToDate && latest.file) d.disk.set(conflictName(name, latest.version), latest.file)
        const next = { version: latest.version + 1, file: now }
        this.latest.set(name, next)
        this.had.set(key, next)
        return true
      }
      if (now && latest.file) d.disk.set(conflictName(name, latest.version), now)
    } else if (had.version === latest.version) return false
    if (latest.file) d.disk.set(name, latest.file)
    else d.disk.delete(name)
    this.had.set(key, latest)
    return true
  }

  private waiting(): [Device, string][] {
    return this.devices.flatMap((d) => [...new Set([...d.disk.keys(), ...this.latest.keys()])].map((name): [Device, string] => [d, name]))
  }

  /** Some of it, in whatever order `random` gives. */
  pass(random: () => number): void {
    for (const [d, name] of this.waiting()) if (random() < 0.4) this.carry(d, name)
  }

  /** Until there is nothing left to carry. */
  finish(): void {
    for (let i = 0; this.waiting().map(([d, name]) => this.carry(d, name)).some(Boolean); i++) if (i > 1000) throw new Error('the files never settle')
  }
}

const conflictName = (name: string, n: number) => name.replace(/(\.\w+)$/, `.sync-conflict-20261212-${n}-ABCDEFG$1`)

export { SyncStopped }
