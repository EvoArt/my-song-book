/**
 * A song, a scrap or an arrangement together with who changed what, so that copies edited on devices that were apart can
 * be put together.
 *
 * Every change is an entry with a number from the device that made it, and a ledger knows how far it has `seen` each
 * device's numbers. So when one ledger lacks an entry that another has, it can tell "taken out here" (its number has
 * been seen) from "not arrived yet" (it has not). `combine` gives the same answer in any order and any number of
 * times, which matters because nothing is promised about when files arrive.
 *
 * The app itself knows nothing of this. `commit` works out what the user did by comparing the item with the ledger.
 */

import type { Arrangement, Item, ItemKind } from './arrangement'
import { withSongSettings, type PartV1, type SongSettings } from './legacy'
import { SCHEMA, type Id, type Scrap, type Song, type Version } from './model'
import { same } from './same'

interface Entry {
  /** The device, and its how-manieth change this was. */
  by: string
  n: number
  /** When, in milliseconds. Only used to choose between changes made without knowledge of each other. */
  at: number
  value: unknown
}

export interface Ledger {
  /** 2 for songs and scraps since scraps stood on their own. 1 for songs before that, and for the takes. */
  format: number
  id: Id
  /** Missing on the takes, and on songs before format 2. */
  of?: ItemKind
  at: number
  seen: Record<string, number>
  /**
   * Keyed by what they are about. A song: `song/title` and its other fields, `deleted`. A scrap: `scrap/name` and its
   * other fields, `tag/<tag>`, `take/<version id>`, `active`, `deleted`, and `legacy/…` for what its song said
   * before scraps stood on their own. An arrangement: `arrangement/layout` and its other fields, `deleted`.
   * More than one entry for a key means it was changed in two places at once.
   */
  entries: Record<string, Entry[]>
}

export const LEDGER_FORMAT = 2
/** The takes ledger has not changed, and devices still on 0.4.0 can go on reading it. */
const TAKES_FORMAT = 1

export const emptyLedger = (id: Id, of?: ItemKind): Ledger =>
  of ? { format: LEDGER_FORMAT, id, of, at: 0, seen: {}, entries: {} } : { format: TAKES_FORMAT, id, at: 0, seen: {}, entries: {} }

const hasSeen = (seen: Record<string, number>, e: Entry) => (seen[e.by] ?? 0) >= e.n
const isSame = (a: Entry, b: Entry) => a.by === b.by && a.n === b.n
const inOrder = (a: Entry, b: Entry) => (a.by < b.by ? -1 : a.by > b.by ? 1 : a.n - b.n)
/** The latest. The device's name settles a tie, so that every device settles it alike. */
const winner = (entries: Entry[] = []) => [...entries].sort((a, b) => a.at - b.at || inOrder(a, b)).at(-1)

export function combine(a: Ledger, b: Ledger): Ledger {
  const entries: Ledger['entries'] = {}
  for (const key of [...new Set([...Object.keys(a.entries), ...Object.keys(b.entries)])].sort()) {
    const [x, y] = [a.entries[key] ?? [], b.entries[key] ?? []]
    const kept = [
      ...x.filter((e) => y.some((f) => isSame(e, f)) || !hasSeen(b.seen, e)),
      ...y.filter((f) => !x.some((e) => isSame(e, f)) && !hasSeen(a.seen, f)),
    ]
    if (kept.length) entries[key] = kept.sort(inOrder)
  }
  const seen = { ...a.seen }
  for (const [device, n] of Object.entries(b.seen)) seen[device] = Math.max(seen[device] ?? 0, n)
  const of = a.of ?? b.of
  return { format: Math.max(a.format, b.format), id: a.id, ...(of && { of }), at: Math.max(a.at, b.at), seen, entries }
}

/** Deleted, and nothing has been done to it since by anybody who did not know. */
export function isDeleted(l: Ledger): boolean {
  const all = Object.entries(l.entries).flatMap(([key, list]) => (key === 'deleted' ? [] : list))
  return (l.entries.deleted ?? []).some((mark) => all.every((e) => hasSeen(mark.value as Record<string, number>, e)))
}

/** Something that is only a set of fields, as it stands. */
function fieldsFrom(l: Ledger, of: ItemKind): Record<string, unknown> {
  const item: Record<string, unknown> = { id: l.id }
  for (const [key, entries] of Object.entries(l.entries)) {
    if (key.startsWith(`${of}/`)) item[key.slice(of.length + 1)] = winner(entries)!.value
  }
  item.updatedAt = l.at
  return item
}

/** The song as it stands, or null if it has been deleted. */
export const songFrom = (l: Ledger): Song | null =>
  isDeleted(l) || !l.entries['song/title'] ? null : (fieldsFrom(l, 'song') as unknown as Song)

const LAYOUT = 'arrangement/layout'

/** The arrangement as it stands, or null if it has been deleted. */
export const arrangementFrom = (l: Ledger): Arrangement | null =>
  isDeleted(l) || !l.entries[LAYOUT] ? null : (fieldsFrom(l, 'arrangement') as unknown as Arrangement)

/**
 * An arrangement changed in two places at once becomes two, as half of one put together with half of the other is what
 * nobody made. The ledger is returned with the disagreement over. `others` are the ones that did not win, each to be
 * given a ledger of its own before this one is remembered, or they would be lost.
 */
export function partArrangement(l: Ledger): { ledger: Ledger; others: Arrangement[] } {
  const entries = l.entries[LAYOUT] ?? []
  const now = arrangementFrom(l)
  if (!now || entries.length < 2) return { ledger: l, others: [] }
  const others: Arrangement[] = []
  for (const { value } of entries) {
    if (same(value, now.layout)) continue
    const id = siblingId(l.id, value)
    if (!others.some((o) => o.id === id)) others.push({ ...now, id, name: now.name && `${now.name} (other device)`, layout: value as Arrangement['layout'] })
  }
  return { ledger: { ...l, entries: { ...l.entries, [LAYOUT]: [winner(entries)!] } }, others }
}

export const itemFrom = (l: Ledger): Item | null => (l.of === 'scrap' ? scrapFrom(l) : l.of === 'arrangement' ? arrangementFrom(l) : songFrom(l))

/** What a scrap is when nothing has been said about it. */
const blank = (id: Id): Omit<Scrap, 'versions' | 'activeVersionId' | 'updatedAt'> => ({
  schema: SCHEMA, id, name: '', words: '', tags: [], kind: 'tune', songId: null,
})

/**
 * A take is a version. One entered before scraps stood on their own is `{ part, version }`, and takes on what its song
 * said, which is kept under `legacy/…`. That is only worked out here, as those settings may change later on a device
 * that has not been updated.
 */
function readTake(l: Ledger): (value: unknown) => Version {
  const settings: SongSettings = {}
  for (const k of ['key', 'transpose', 'beatsPerBar'] as const) {
    const top = winner(l.entries[`legacy/${k}`])
    if (top) Object.assign(settings, { [k]: top.value })
  }
  return (value) => {
    const old = value as { part?: unknown; version: Version }
    return old.part ? { ...old.version, edits: withSongSettings(old.version.edits, settings) } : (value as Version)
  }
}

/** The scrap as it stands, or null if it has been deleted or has no versions left. */
export function scrapFrom(l: Ledger): Scrap | null {
  if (isDeleted(l)) return null
  const take = readTake(l)
  const versions: Version[] = []
  for (const [key, entries] of Object.entries(l.entries)) {
    if (!key.startsWith('take/')) continue
    versions.push(take(winner(entries)!.value))
    for (const spare of setAside(entries, take)) {
      if (!l.entries[`take/${spare.id}`] && !versions.some((v) => v.id === spare.id)) versions.push(spare)
    }
  }
  if (!versions.length) return null
  versions.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))

  const scrap = { ...blank(l.id) } as Scrap & Record<string, unknown>
  for (const [key, entries] of Object.entries(l.entries)) {
    if (key.startsWith('scrap/')) scrap[key.slice(6)] = winner(entries)!.value
  }
  scrap.tags = Object.keys(l.entries).filter((k) => k.startsWith('tag/')).map((k) => k.slice(4)).sort()
  const active = winner(l.entries.active)?.value
  scrap.versions = versions
  scrap.activeVersionId = (versions.find((v) => v.id === active) ?? versions[versions.length - 1]).id
  scrap.updatedAt = l.at
  return scrap
}

/** Where a version was set up differently in two places at once, the ones that did not win, as versions of their own. */
function setAside(entries: Entry[], take: (value: unknown) => Version): Version[] {
  const top = take(winner(entries)!.value)
  const out: Version[] = []
  for (const { value } of entries) {
    const version = take(value)
    // Without any settings it is only what was heard, which can be had again.
    if (same(version.edits, top.edits) || same(version.edits, {})) continue
    const id = siblingId(version.id, version.edits)
    if (!out.some((v) => v.id === id)) out.push({ ...version, id, name: `${version.name} (other device)` })
  }
  return out
}

/** An id for what did not win, the same wherever this is worked out, so that two devices do not each add a copy. */
function siblingId(id: Id, what: unknown): Id {
  let hash = 0x811c9dc5
  for (const c of canonical(what)) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0
  return `${id}-${hash.toString(36)}`
}

function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join()}]`
  if (typeof x !== 'object' || !x) return JSON.stringify(x) ?? 'null'
  return `{${Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join()}}`
}

/** Enters whatever `item` says that the ledger does not yet. Null for one that is not there any more. */
export function commit(ledger: Ledger, item: Item | null, device: string): Ledger {
  const l: Ledger = { ...ledger, seen: { ...ledger.seen }, entries: { ...ledger.entries } }
  let changed = false
  const put = (key: string, value: unknown, at: number) => {
    const n = (l.seen[device] = (l.seen[device] ?? 0) + 1)
    l.entries[key] = [{ by: device, n, at, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) }]
    changed = true
  }
  const drop = (key: string) => {
    if (!(key in l.entries)) return
    delete l.entries[key]
    changed = true
  }

  if (!item) {
    if (isDeleted(ledger) || !Object.keys(ledger.entries).length) return ledger
    put('deleted', ledger.seen, Date.now())
    return l
  }

  drop('deleted')
  const at = item.updatedAt
  if (l.of === 'scrap') {
    const { id: _, updatedAt: __, versions, activeVersionId, tags, loose: ___, ...fields } = item as Scrap
    const now = scrapFrom(l) ?? blank(l.id)
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && !same((now as Record<string, unknown>)[k], v)) put(`scrap/${k}`, v, at)
    }
    for (const key of Object.keys(l.entries)) {
      if (key.startsWith('scrap/') && (fields as Record<string, unknown>)[key.slice(6)] === undefined) drop(key)
      if (key.startsWith('tag/') && !tags.includes(key.slice(4))) drop(key)
    }
    for (const tag of tags) if (!l.entries[`tag/${tag}`]) put(`tag/${tag}`, true, at)

    const take = readTake(l)
    const ids = new Set(versions.map((v) => v.id))
    for (const version of versions) {
      const key = `take/${version.id}`
      const top = winner(l.entries[key])
      if (!top || !same(take(top.value), version)) put(key, version, at)
      // Once what lost has a version of its own, the disagreement is over.
      const entries = l.entries[key]
      if (entries.length > 1 && setAside(entries, take).every((v) => ids.has(v.id))) {
        l.entries[key] = [winner(entries)!]
        changed = true
      }
    }
    for (const key of Object.keys(l.entries)) if (key.startsWith('take/') && !ids.has(key.slice(5))) drop(key)
    if (!same(winner(l.entries.active)?.value, activeVersionId)) put('active', activeVersionId, at)
  } else {
    const { id: _, updatedAt: __, ...fields } = item
    const prefix = `${l.of ?? 'song'}/`
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && !same(winner(l.entries[prefix + k])?.value, v)) put(prefix + k, v, at)
    }
    for (const key of Object.keys(l.entries)) {
      if (key.startsWith(prefix) && (fields as Record<string, unknown>)[key.slice(prefix.length)] === undefined) drop(key)
    }
  }

  if (at > l.at) {
    l.at = at
    changed = true
  }
  return changed ? l : ledger
}

/**
 * A song ledger from before scraps stood on their own, as a song ledger and one ledger for each of its parts. Every
 * entry keeps its device and number, and becomes the same thing wherever this is done, so that devices converting the
 * same song days apart agree without having to enter anything of their own.
 *
 * - `song/title` and the rest stay with the song, apart from what its song said about all its parts: `song/key`,
 *   `song/transpose` and `song/beatsPerBar` go to every part as `legacy/…`.
 * - `take/…` goes to its part. Each one also says the part's name and kind, and that it is in this song.
 * - `active/<part>` becomes the part's `active`. `order` goes: scraps in a song are in the order they were made.
 * - `deleted` goes to the song and to every part. A song deleted by 0.4.0 was deleted with its recordings.
 */
export function convertLedger(old: Ledger): Ledger[] {
  const song: Ledger = { format: LEDGER_FORMAT, id: old.id, of: 'song', at: old.at, seen: { ...old.seen }, entries: {} }
  const scraps = new Map<Id, Ledger>()
  const add = (l: Ledger, key: string, e: Entry) => (l.entries[key] ??= []).push(e)

  for (const [key, list] of Object.entries(old.entries)) {
    if (!key.startsWith('take/')) continue
    for (const e of list) {
      const { part } = e.value as { part: Omit<PartV1, 'versions' | 'activeVersionId'> }
      let scrap = scraps.get(part.id)
      if (!scrap) scraps.set(part.id, (scrap = { format: LEDGER_FORMAT, id: part.id, of: 'scrap', at: old.at, seen: { ...old.seen }, entries: {} }))
      add(scrap, key, e)
      add(scrap, 'scrap/name', { ...e, value: part.name })
      add(scrap, 'scrap/kind', { ...e, value: part.kind })
      add(scrap, 'scrap/songId', { ...e, value: old.id })
    }
  }
  for (const [key, list] of Object.entries(old.entries)) {
    if (key.startsWith('take/') || key === 'order') continue
    if (key.startsWith('active/')) {
      const scrap = scraps.get(key.slice(7))
      for (const e of list) if (scrap) add(scrap, 'active', e)
    } else if (key === 'song/key' || key === 'song/transpose' || key === 'song/beatsPerBar') {
      for (const scrap of scraps.values()) for (const e of list) add(scrap, `legacy/${key.slice(5)}`, e)
    } else if (key === 'song/tempo') {
      // Never set by anything.
    } else {
      for (const e of list) add(song, key, e)
      if (key === 'deleted') for (const scrap of scraps.values()) for (const e of list) add(scrap, key, e)
    }
  }
  const all = [song, ...scraps.values()]
  for (const l of all) for (const list of Object.values(l.entries)) list.sort(inOrder)
  return all
}

/** Which recordings the user has thrown away. Kept the same way as a song, under an id of its own. */
export const TAKES = 'takes'

export const isGone = (takes: Ledger, recordingId: Id): boolean => `gone/${recordingId}` in takes.entries

export function setGone(takes: Ledger, recordingId: Id, gone: boolean, device: string): Ledger {
  if (isGone(takes, recordingId) === gone) return takes
  const { [`gone/${recordingId}`]: _, ...entries } = takes.entries
  if (!gone) return { ...takes, entries }
  const n = (takes.seen[device] ?? 0) + 1
  return { ...takes, seen: { ...takes.seen, [device]: n }, entries: { ...entries, [`gone/${recordingId}`]: [{ by: device, n, at: 0, value: true }] } }
}
