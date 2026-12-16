/**
 * Keeping this device and a shared folder the same. Something else, such as Syncthing, carries the folder between
 * devices, and promises nothing: files come late, in any order, and sometimes half written.
 *
 * What makes that safe:
 * - A device only ever writes ledgers with its own name on them, so two devices never write one file.
 * - A recording's file never changes, and its size says whether all of it is there.
 * - A file that is missing means nothing. Things are deleted because a ledger says so.
 *
 * Songs, scraps and arrangements each have a ledger. Versions before 0.7.0 pass over those of arrangements, whose names
 * they do not know, and go on syncing the rest. A device still on 0.4.0 writes song ledgers of format 1, with the parts
 * inside; those are converted as they are read (`convertLedger`). It ignores scrap ledgers, and leaves alone songs of
 * format 2, saying it needs updating.
 */

import { encodeWav, decodeWav } from './dsp/wav'
import { kindOf, type Arrangement, type Item, type ItemKind } from './arrangement'
import { combine, commit, convertLedger, emptyLedger, isGone, itemFrom, LEDGER_FORMAT, partArrangement, scrapFrom, setGone, TAKES, type Ledger } from './ledger'
import { recordingsUsed, SCHEMA, type Id, type Recording, type RecordingInfo, type Scrap, type Song } from './model'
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
  /** Only the ones stored: not those made up for loose recordings. */
  scraps(): Scrap[]
  arrangements(): Arrangement[]
  recordings(): Promise<RecordingInfo[]>
  loadRecording(id: Id): Promise<Recording | null>
  saveRecording(recording: Recording): Promise<void>
  deleteRecording(id: Id): Promise<void>
  /**
   * Puts `next` in place of `expected`; either may be null, for none. Does nothing and returns false if it is no
   * longer as expected, because the user has just changed it. Leaves the audio alone even when a scrap goes: a take
   * may have been taken out of it, to be kept, before it was deleted.
   */
  swapSong(id: Id, expected: Song | null, next: Song | null): Promise<boolean>
  swapScrap(id: Id, expected: Scrap | null, next: Scrap | null): Promise<boolean>
  swapArrangement(id: Id, expected: Arrangement | null, next: Arrangement | null): Promise<boolean>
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
  /** Recordings that scraps here use and that have not arrived. */
  missing: number
  /** What could not be done, in words for the user. The rest was. */
  problems: string[]
}

/** The folder cannot be used at all, so there is no point in going on. */
export class SyncStopped extends Error {}

const FILE_WORD: Record<ItemKind, string> = { song: 'Song', scrap: 'Scrap', arrangement: 'Arrangement' }
const ledgerFile = (of: ItemKind | undefined, id: Id, device: string) => (of ? `${FILE_WORD[of]} (${id}) (${device}).json` : `Takes (${device}).json`)
const LEDGER_NAME = /^(?:(Song|Scrap|Arrangement) \((.+?)\)|Takes) \(.+\).*\.json$/
const RECORDING_NAME = /^Recording .*\((.+?)\).*\.wav$/

function recordingFile({ id, createdAt }: RecordingInfo): string {
  const d = new Date(createdAt)
  const two = (n: number) => String(n).padStart(2, '0')
  return `Recording ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())} (${id}).wav`
}
const wavSize = (r: RecordingInfo) => 44 + 2 * r.length
const markOf = (f: FolderFile) => `${f.size} ${f.modified}`
const toBytes = (l: Ledger) => new TextEncoder().encode(JSON.stringify(l))
/** The newest schema any change in it was made with. */
const schemaOf = (l: Ledger) => Math.max(0, ...Object.keys(FILE_WORD).flatMap((of) => l.entries[`${of}/schema`] ?? []).map((e) => Number(e.value) || 0))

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
  // Remembered from before scraps stood on their own. Converted and remembered again before anything else, as the
  // song's own ledger is all there is to make its scraps' ledgers from, and it is about to be replaced.
  for (const [id, k] of [...kept]) {
    if (id === TAKES || k.ledger.format > 1) continue
    const all = convertLedger(k.ledger)
    for (const l of all.slice(1)) {
      const there = kept.get(l.id)
      const scrap = { ledger: there && there.ledger.format > 1 ? combine(there.ledger, l) : l, written: false }
      await memory.setLedger(l.id, scrap)
      kept.set(l.id, scrap)
    }
    await memory.setLedger(id, { ledger: all[0], written: false })
    kept.set(id, { ledger: all[0], written: false })
  }

  // Read whatever ledgers have changed.
  const arrived = new Map<Id, { ledger: Ledger; file: FolderFile }[]>()
  /** Something cannot be understood, so do not delete any audio: it may be wanted there. */
  let unclear = false
  for (const file of files) {
    const match = LEDGER_NAME.exec(file.name)
    if (!match || lastMarks.get(file.name) === markOf(file)) continue
    const of = match[1]?.toLowerCase() as ItemKind | undefined
    const id = match[2] ?? TAKES
    try {
      const ledger = JSON.parse(new TextDecoder().decode(await folder.read(file.name))) as Ledger
      if (typeof ledger.format !== 'number' || ledger.id !== id || typeof ledger.entries !== 'object') throw new Error('not a ledger')
      if (ledger.format > LEDGER_FORMAT || schemaOf(ledger) > SCHEMA) {
        unclear = true
        outcome.problems.push('Something was saved by a newer version of the app. Update this one')
        continue
      }
      const all = of === 'song' && ledger.format === 1 ? convertLedger(ledger) : [ledger]
      if (all[0].of !== of) throw new Error('not a ledger')
      for (const l of all) arrived.set(l.id, [...(arrived.get(l.id) ?? []), { ledger: l, file }])
    } catch (e) {
      if (e instanceof SyncStopped) throw e
      // Most likely still arriving. It is not marked as read, so it is looked at again next time.
      unclear = true
    }
  }

  // Work out what every song, scrap and arrangement should be, and from that which recordings are wanted.
  const mine = new Map<Id, Item>([...local.songs(), ...local.scraps(), ...local.arrangements()].map((item) => [item.id, item]))
  const ofId = new Map<Id, ItemKind>()
  for (const [id, item] of mine) ofId.set(id, kindOf(item))
  for (const [id, k] of kept) if (k.ledger.of) ofId.set(id, k.ledger.of)
  for (const [id, list] of arrived) if (list[0].ledger.of) ofId.set(id, list[0].ledger.of)
  const plans: { id: Id; of: ItemKind; before: Item | null; after: Item | null; ledger: Ledger }[] = []
  for (const [id, of] of ofId) {
    const before = mine.get(id) ?? null
    let ledger = commit(kept.get(id)?.ledger ?? emptyLedger(id, of), before, me)
    for (const a of arrived.get(id) ?? []) ledger = combine(ledger, a.ledger)
    if (of === 'arrangement') {
      const { ledger: settled, others } = partArrangement(ledger)
      // Ahead of the one they came from, so that they are remembered first. One known already has been given its
      // ledger here or elsewhere, and may have been deleted since.
      for (const other of others) {
        if (!ofId.has(other.id)) plans.push({ id: other.id, of, before: null, after: other, ledger: commit(emptyLedger(other.id, of), other, me) })
      }
      ledger = settled
    }
    plans.push({ id, of, before, after: itemFrom(ledger), ledger })
  }
  const scrapsOf = (list: (Item | null)[]) => list.filter((x): x is Scrap => !!x && 'versions' in x)
  const used = recordingsUsed(scrapsOf(plans.map((p) => p.after)))

  // Recordings thrown away here since last time, and ones that were and are wanted after all.
  const here = new Map((await local.recordings()).map((r) => [r.id, r]))
  let takes = kept.get(TAKES)?.ledger ?? emptyLedger(TAKES)
  const usedHere = recordingsUsed(scrapsOf([...mine.values()]))
  for (const id of await memory.recordings()) if (!here.has(id) && !usedHere.has(id)) takes = setGone(takes, id, true, me)
  // A version has been removed from a scrap that is still there: its recording is meant to stay, as a loose take.
  const usedBefore = recordingsUsed(scrapsOf([...kept].map(([id, k]) => (k.ledger.of === 'scrap' && mine.has(id) ? scrapFrom(k.ledger) : null))))
  for (const id of usedBefore) if (here.has(id) && !usedHere.has(id)) takes = setGone(takes, id, false, me)
  for (const a of arrived.get(TAKES) ?? []) takes = combine(takes, a.ledger)
  const wanted = (id: Id) => used.has(id) || !isGone(takes, id)

  // Audio first, so that a scrap never turns up before its recordings if they are to be had.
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

  /** Files that fed something that could not be put in place, and so have to be read again. */
  const unread = new Set<string>()
  for (const { id, of, before, after, ledger } of plans) {
    if (!same(before, after)) {
      const swapped = of === 'song' ? await local.swapSong(id, before as Song | null, after as Song | null)
        : of === 'scrap' ? await local.swapScrap(id, before as Scrap | null, after as Scrap | null)
        : await local.swapArrangement(id, before as Arrangement | null, after as Arrangement | null)
      if (!swapped) {
        outcome.again = true
        for (const { file } of arrived.get(id) ?? []) unread.add(file.name)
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
  }
  {
    const last = kept.get(TAKES)
    const written = !!last?.written && same(last.ledger, takes)
    if (!last || !same(last, { ledger: takes, written })) await memory.setLedger(TAKES, { ledger: takes, written })
    kept.set(TAKES, { ledger: takes, written })
  }
  for (const list of arrived.values()) for (const { file } of list) if (!unread.has(file.name)) await memory.setFile(file.name, markOf(file))

  const toSend = [...here.values()].filter((r) => wanted(r.id) && !recordingFiles.get(r.id)?.some((f) => f.size === wavSize(r)))
  for (const [i, info] of toSend.entries()) {
    progress(`Saving recording ${i + 1} of ${toSend.length}`)
    await attempt('A recording', async () => {
      const recording = await local.loadRecording(info.id)
      if (recording) await folder.write(recordingFile(info), encodeWav(recording.pcm, recording.sampleRate))
    })
  }

  for (const [id, { ledger, written }] of kept) {
    // Not yet converted, because it was refused above for something the user did meanwhile.
    if (id !== TAKES && !ledger.of) continue
    const name = ledgerFile(ledger.of, id, me)
    const there = byName.get(name)
    // Also if somebody has been at the file, or it is only half there.
    if (written && there && (lastMarks.get(name) === markOf(there) || arrived.get(id)?.some((a) => a.file === there && same(a.ledger, ledger)))) continue
    if (id === TAKES && !there && !Object.keys(ledger.seen).length) continue
    const item = itemFrom(ledger)
    const what = !item ? 'Something' : 'title' in item ? item.title : item.name || (kindOf(item) === 'scrap' ? 'An idea' : 'An arrangement')
    await attempt(what, async () => {
      const file = await folder.write(name, toBytes(ledger))
      await memory.setFile(name, markOf(file))
      await memory.setLedger(id, { ledger, written: true })
    })
  }

  const stay = new Set(here.keys())
  if (!unclear) {
    // Asked again, because the user may have put one of these into a scrap meanwhile.
    const usedNow = recordingsUsed(local.scraps())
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
