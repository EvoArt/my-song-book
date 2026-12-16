/** Devices, each with a folder, and something like Syncthing that carries files between the folders, badly. */

import type { Arrangement } from '../../src/core/arrangement'
import { convertSong } from '../../src/core/legacy'
import { recordingsUsed, type Id, type Recording, type Scrap, type Song } from '../../src/core/model'
import { same } from '../../src/core/same'
import { SyncStopped, type Folder, type FolderFile, type Kept, type Local, type Memory } from '../../src/core/sync'
import type * as Old from './v0.4.0/model'
import type * as OldSync from './v0.4.0/sync'

interface Stored {
  bytes: Uint8Array<ArrayBuffer>
  modified: number
}

let time = 1

/** What every device has, whichever version it runs: audio, a folder, and what sync remembers. */
abstract class Base implements Folder {
  audio = new Map<Id, Recording>()
  /** Runs once, the next time something is about to be swapped: the user getting in first. */
  interrupt: (() => void) | null = null

  recordings = async () => [...this.audio.values()].map(({ pcm: _, ...info }) => info)
  loadRecording = async (id: Id) => this.audio.get(id) ?? null
  saveRecording = async (r: Recording) => void this.audio.set(r.id, r)
  deleteRecording = async (id: Id) => void this.audio.delete(id)

  // What sync remembers.
  kept = new Map<Id, Kept>()
  marks = new Map<string, string>()
  known = new Set<Id>()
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

  protected swap<T extends { id: Id }>(list: T[], id: Id, expected: T | null, next: T | null): boolean {
    this.interrupt?.()
    this.interrupt = null
    const at = list.findIndex((s) => s.id === id)
    if (!same(list[at] ?? null, expected)) return false
    if (next && at >= 0) list[at] = structuredClone(next)
    else if (next) list.push(structuredClone(next))
    else if (at >= 0) list.splice(at, 1)
    return true
  }
}

export class Device extends Base implements Local {
  // The app's own storage.
  songList: Song[] = []
  scrapList: Scrap[] = []
  arrangementList: Arrangement[] = []

  songs = () => structuredClone(this.songList)
  scraps = () => structuredClone(this.scrapList)
  arrangements = () => structuredClone(this.arrangementList)
  swapSong = async (id: Id, expected: Song | null, next: Song | null) => this.swap(this.songList, id, expected, next)
  swapScrap = async (id: Id, expected: Scrap | null, next: Scrap | null) => this.swap(this.scrapList, id, expected, next)
  swapArrangement = async (id: Id, expected: Arrangement | null, next: Arrangement | null) => this.swap(this.arrangementList, id, expected, next)

  /** The user deletes a song, as the app does it: its scraps and arrangements go back among the ideas. */
  forgetSong(id: Id, now: number) {
    for (const s of [...this.scrapList, ...this.arrangementList]) if (s.songId === id) Object.assign(s, { songId: null, updatedAt: now })
    this.songList = this.songList.filter((s) => s.id !== id)
  }
  /** The user deletes a scrap, as the app does it: the audio goes too, unless another scrap uses it. */
  forgetScrap(id: Id) {
    const gone = this.scrapList.find((s) => s.id === id)!
    this.scrapList = this.scrapList.filter((s) => s !== gone)
    const still = recordingsUsed(this.scrapList)
    for (const r of recordingsUsed([gone])) if (!still.has(r)) this.audio.delete(r)
  }

  /** A device that was running 0.4.0 is updated: its database is converted, and the rest stays as it was. */
  static updated(old: OldDevice): Device {
    const d = new Device(old.name)
    Object.assign(d, { audio: old.audio, kept: old.kept, marks: old.marks, known: old.known, disk: old.disk, writes: old.writes, trouble: old.trouble })
    for (const song of old.songList) {
      const { song: s, scraps } = convertSong(song)
      d.songList.push(s)
      d.scrapList.push(...scraps)
    }
    return d
  }
}

/** A device still running 0.4.0. Used with 0.4.0's own `sync`. */
export class OldDevice extends Base implements OldSync.Local {
  songList: Old.Song[] = []
  songs = () => structuredClone(this.songList)
  swapSong = async (id: Id, expected: Old.Song | null, next: Old.Song | null) => this.swap(this.songList, id, expected, next)

  /** As 0.4.0 did it: the audio goes too, unless another song uses it. */
  forgetSong(id: Id) {
    const gone = this.songList.find((s) => s.id === id)!
    this.songList = this.songList.filter((s) => s !== gone)
    const still = new Set(this.songList.flatMap((s) => s.parts.flatMap((p) => p.versions.map((v) => v.recordingId))))
    for (const p of gone.parts) for (const v of p.versions) if (!still.has(v.recordingId)) this.audio.delete(v.recordingId)
  }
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
  constructor(public devices: Base[]) {}

  /** One file on one device. Returns whether there was anything to do. */
  private carry(d: Base, name: string): boolean {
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

  private waiting(): [Base, string][] {
    return this.devices.flatMap((d) => [...new Set([...d.disk.keys(), ...this.latest.keys()])].map((name): [Base, string] => [d, name]))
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
