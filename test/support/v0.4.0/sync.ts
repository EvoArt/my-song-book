/**
 * Keeping this device and a shared folder the same. Something else, such as Syncthing, carries the folder between
 * devices, and promises nothing: files come late, in any order, and sometimes half written.
 *
 * What makes that safe:
 * - A device only ever writes ledgers with its own name on them, so two devices never write one file.
 * - A recording's file never changes, and its size says whether all of it is there.
 * - A file that is missing means nothing. Things are deleted because a ledger says so.
 */

import { encodeWav, decodeWav } from './dsp/wav'
import { combine, commit, emptyLedger, isGone, LEDGER_FORMAT, setGone, songFrom, TAKES, type Ledger } from './ledger'
import { recordingsUsed, SCHEMA, type Id, type Recording, type RecordingInfo, type Song } from './model'
import { same } from './same'

export interface FolderFile {
  name: string
  size: number
  modified: number
}

export interface Folder {
  list(): Promise<FolderFile[]>
  read(name: string): Promise<Uint8Array>
  /** Returns the file as it now is. */
  write(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<FolderFile>
  remove(name: string): Promise<void>
}

export interface Local {
  songs(): Song[]
  recordings(): Promise<RecordingInfo[]>
  loadRecording(id: Id): Promise<Recording | null>
  saveRecording(recording: Recording): Promise<void>
  deleteRecording(id: Id): Promise<void>
  /**
   * Puts `next` in place of `expected`; either may be null, for no song. Does nothing and returns false if the song is
   * no longer as expected, because the user has just changed it. Leaves the audio alone even when the song goes: a take
   * may have been taken out of the song, to be kept, before the song was deleted.
   */
  swapSong(id: Id, expected: Song | null, next: Song | null): Promise<boolean>
}

export interface Kept {
  ledger: Ledger
  /** This device's file in the folder says the same. */
  written: boolean
}

/** What this device remembers between syncs. */
export interface Memory {
  /** This device's name. Must be new if the rest has been lost, or its changes would be taken for old ones. */
  device(): Promise<string>
  ledgers(): Promise<Map<Id, Kept>>
  setLedger(id: Id, kept: Kept): Promise<void>
  /** The size and time of each ledger file when it was last read or written. */
  files(): Promise<Map<string, string>>
  setFile(name: string, mark: string): Promise<void>
  /** The recordings that were here after the last sync. */
  recordings(): Promise<Set<Id>>
  setRecordings(ids: Set<Id>): Promise<void>
}

export interface Outcome {
  /** The user changed something meanwhile: sync again. */
  again: boolean
  /** Another device had something new. */
  news: boolean
  /** Recordings that songs here use and that have not arrived. */
  missing: number
  /** What could not be done, in words for the user. The rest was. */
  problems: string[]
}

/** The folder cannot be used at all, so there is no point in going on. */
export class SyncStopped extends Error {}

const songFile = (id: Id, device: string) => `Song (${id}) (${device}).json`
const takesFile = (device: string) => `Takes (${device}).json`
const LEDGER_NAME = /^(?:Song \((.+?)\)|Takes) \(.+\).*\.json$/
const RECORDING_NAME = /^Recording .*\((.+?)\).*\.wav$/

function recordingFile({ id, createdAt }: RecordingInfo): string {
  const d = new Date(createdAt)
  const two = (n: number) => String(n).padStart(2, '0')
  return `Recording ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())} (${id}).wav`
}
const wavSize = (r: RecordingInfo) => 44 + 2 * r.length
const markOf = (f: FolderFile) => `${f.size} ${f.modified}`
const toBytes = (l: Ledger) => new TextEncoder().encode(JSON.stringify(l))

export async function sync(local: Local, folder: Folder, memory: Memory, progress: (text: string) => void = () => {}): Promise<Outcome> {
  const outcome: Outcome = { again: false, news: false, missing: 0, problems: [] }
  const attempt = async (what: string, work: () => Promise<void>) => {
    try {
      await work()
    } catch (e) {
      if (e instanceof SyncStopped) throw e
      outcome.problems.push(`${what}: ${(e as Error).message}`)
    }
  }

  const me = await memory.device()
  const files = await folder.list()
  const byName = new Map(files.map((f) => [f.name, f]))
  const lastMarks = await memory.files()
  const kept = await memory.ledgers()

  // Read whatever ledgers have changed.
  const arrived = new Map<Id, { ledger: Ledger; file: FolderFile }[]>()
  /** Something cannot be understood, so do not delete any audio: it may be wanted there. */
  let unclear = false
  for (const file of files) {
    const match = LEDGER_NAME.exec(file.name)
    if (!match || lastMarks.get(file.name) === markOf(file)) continue
    const id = match[1] ?? TAKES
    try {
      const ledger = JSON.parse(new TextDecoder().decode(await folder.read(file.name))) as Ledger
      if (typeof ledger.format !== 'number' || ledger.id !== id) throw new Error('not a ledger')
      if (ledger.format > LEDGER_FORMAT || Number(ledger.entries['song/schema']?.at(-1)?.value ?? 0) > SCHEMA) {
        unclear = true
        outcome.problems.push('A song was saved by a newer version of the app. Update this one')
        continue
      }
      arrived.set(id, [...(arrived.get(id) ?? []), { ledger, file }])
    } catch (e) {
      if (e instanceof SyncStopped) throw e
      // Most likely still arriving. It is not marked as read, so it is looked at again next time.
      unclear = true
    }
  }

  // Work out what every song should be, and from that which recordings are wanted.
  const mine = new Map(local.songs().map((s) => [s.id, s]))
  const plans: { id: Id; before: Song | null; after: Song | null; ledger: Ledger }[] = []
  for (const id of new Set([...mine.keys(), ...kept.keys(), ...arrived.keys()])) {
    if (id === TAKES) continue
    const before = mine.get(id) ?? null
    let ledger = commit(kept.get(id)?.ledger ?? emptyLedger(id), before, me)
    for (const a of arrived.get(id) ?? []) ledger = combine(ledger, a.ledger)
    plans.push({ id, before, after: songFrom(ledger), ledger })
  }
  const used = recordingsUsed(plans.flatMap((p) => p.after ?? []))

  // Recordings thrown away here since last time, and ones that were and are wanted after all.
  const here = new Map((await local.recordings()).map((r) => [r.id, r]))
  let takes = kept.get(TAKES)?.ledger ?? emptyLedger(TAKES)
  const usedHere = recordingsUsed([...mine.values()])
  for (const id of await memory.recordings()) if (!here.has(id) && !usedHere.has(id)) takes = setGone(takes, id, true, me)
  // A version has been removed from a song that is still there: its recording is meant to stay, as a loose take.
  const usedBefore = recordingsUsed([...kept].flatMap(([id, k]) => (id !== TAKES && mine.has(id) && songFrom(k.ledger)) || []))
  for (const id of usedBefore) if (here.has(id) && !usedHere.has(id)) takes = setGone(takes, id, false, me)
  for (const a of arrived.get(TAKES) ?? []) takes = combine(takes, a.ledger)
  const wanted = (id: Id) => used.has(id) || !isGone(takes, id)

  // Audio first, so that a song never turns up before its recordings if they are to be had.
  const recordingFiles = new Map<Id, FolderFile[]>()
  for (const f of files) {
    const id = RECORDING_NAME.exec(f.name)?.[1]
    if (id) recordingFiles.set(id, [...(recordingFiles.get(id) ?? []), f])
  }
  const toFetch = [...recordingFiles.keys()].filter((id) => !here.has(id) && wanted(id))
  for (const [i, id] of toFetch.entries()) {
    progress(`Getting recording ${i + 1} of ${toFetch.length}`)
    await attempt('A recording', async () => {
      for (const file of recordingFiles.get(id)!) {
        const recording = readRecording(id, file, await folder.read(file.name))
        if (!recording) continue
        await local.saveRecording(recording)
        here.set(id, recording)
        outcome.news = true
        return
      }
    })
  }
  outcome.missing = [...used].filter((id) => !here.has(id)).length

  for (const { id, before, after, ledger } of plans) {
    if (!same(before, after)) {
      if (!(await local.swapSong(id, before, after))) {
        outcome.again = true
        continue
      }
      outcome.news = true
    }
    const settled = commit(ledger, after, me)
    const last = kept.get(id)
    const written = !!last?.written && same(last.ledger, settled)
    // Remembered before it is written out, so that no number is ever used for two different changes.
    if (!last || !same(last, { ledger: settled, written })) await memory.setLedger(id, { ledger: settled, written })
    kept.set(id, { ledger: settled, written })
    for (const { file } of arrived.get(id) ?? []) await memory.setFile(file.name, markOf(file))
  }
  {
    const last = kept.get(TAKES)
    const written = !!last?.written && same(last.ledger, takes)
    if (!last || !same(last, { ledger: takes, written })) await memory.setLedger(TAKES, { ledger: takes, written })
    kept.set(TAKES, { ledger: takes, written })
    for (const { file } of arrived.get(TAKES) ?? []) await memory.setFile(file.name, markOf(file))
  }

  const toSend = [...here.values()].filter((r) => wanted(r.id) && !recordingFiles.get(r.id)?.some((f) => f.size === wavSize(r)))
  for (const [i, info] of toSend.entries()) {
    progress(`Saving recording ${i + 1} of ${toSend.length}`)
    await attempt('A recording', async () => {
      const recording = await local.loadRecording(info.id)
      if (recording) await folder.write(recordingFile(info), encodeWav(recording.pcm, recording.sampleRate))
    })
  }

  for (const [id, { ledger, written }] of kept) {
    const name = id === TAKES ? takesFile(me) : songFile(id, me)
    const there = byName.get(name)
    // Also if somebody has been at the file, or it is only half there.
    if (written && there && (lastMarks.get(name) === markOf(there) || arrived.get(id)?.some((a) => a.file === there && same(a.ledger, ledger)))) continue
    if (id === TAKES && !there && !Object.keys(ledger.seen).length) continue
    await attempt(songFrom(ledger)?.title ?? 'A song', async () => {
      const file = await folder.write(name, toBytes(ledger))
      await memory.setFile(name, markOf(file))
      await memory.setLedger(id, { ledger, written: true })
    })
  }

  const stay = new Set(here.keys())
  if (!unclear) {
    // Asked again, because the user may have put one of these into a song meanwhile.
    const usedNow = recordingsUsed(local.songs())
    for (const id of new Set([...here.keys(), ...recordingFiles.keys()])) {
      if (wanted(id) || usedNow.has(id)) continue
      await attempt('A recording', async () => {
        if (here.has(id)) await local.deleteRecording(id)
        stay.delete(id)
        for (const f of recordingFiles.get(id) ?? []) await folder.remove(f.name)
      })
    }
  }
  await memory.setRecordings(stay)
  return outcome
}

/** Null if not all of it has arrived. */
function readRecording(id: Id, file: FolderFile, bytes: Uint8Array): Recording | null {
  if (bytes.length < 44) return null
  const expected = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true) + 8
  if (bytes.length < expected) return null
  const { pcm, sampleRate } = decodeWav(bytes)
  const [, y, mo, d, h, mi, s] = /(\d+)-(\d+)-(\d+) (\d+)\.(\d+)\.(\d+)/.exec(file.name)?.map(Number) ?? []
  const createdAt = y ? new Date(y, mo - 1, d, h, mi, s).getTime() : file.modified
  let peak = 0
  for (const x of pcm) peak = Math.max(peak, Math.abs(x) / 32767)
  return { id, createdAt, sampleRate, length: pcm.length, peak, pcm }
}
