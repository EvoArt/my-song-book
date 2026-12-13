/**
 * A song together with who changed what, so that copies edited on devices that were apart can be put together.
 *
 * Every change is an entry with a number from the device that made it, and a ledger knows how far it has `seen` each
 * device's numbers. So when one ledger lacks an entry that another has, it can tell "taken out here" (its number has
 * been seen) from "not arrived yet" (it has not). `combine` gives the same answer in any order and any number of
 * times, which matters because nothing is promised about when files arrive.
 *
 * The app itself knows nothing of this. `commit` works out what the user did by comparing the song with the ledger.
 */

import type { Id, Part, Song, Version } from './model'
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
  format: number
  id: Id
  at: number
  seen: Record<string, number>
  /**
   * Keyed by what they are about: `song/title`, `take/<version id>`, `active/<part id>`, `order`, `deleted`. More than
   * one entry for a key means it was changed in two places at once.
   */
  entries: Record<string, Entry[]>
}

/** A version, with enough about its part to put the part back if this is all that is left of it. */
interface Take {
  part: Omit<Part, 'versions' | 'activeVersionId'>
  version: Version
}

export const LEDGER_FORMAT = 1

export const emptyLedger = (id: Id): Ledger => ({ format: LEDGER_FORMAT, id, at: 0, seen: {}, entries: {} })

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
  return { format: LEDGER_FORMAT, id: a.id, at: Math.max(a.at, b.at), seen, entries }
}

/** Deleted, and nothing has been done to it since by anybody who did not know. */
export function isDeleted(l: Ledger): boolean {
  const all = Object.entries(l.entries).flatMap(([key, list]) => (key === 'deleted' ? [] : list))
  return (l.entries.deleted ?? []).some((mark) => all.every((e) => hasSeen(mark.value as Record<string, number>, e)))
}

/** The song as it stands, or null if it has been deleted. */
export function songFrom(l: Ledger): Song | null {
  if (isDeleted(l) || !l.entries['song/title']) return null
  const song = { id: l.id } as unknown as Song & Record<string, unknown>
  for (const [key, entries] of Object.entries(l.entries)) {
    if (key.startsWith('song/')) song[key.slice(5)] = winner(entries)!.value
  }

  const takes: (Take & { at: number })[] = []
  for (const [key, entries] of Object.entries(l.entries)) {
    if (!key.startsWith('take/')) continue
    const top = winner(entries)!
    takes.push({ ...(top.value as Take), at: top.at })
    for (const spare of setAside(entries)) {
      if (!l.entries[`take/${spare.version.id}`] && !takes.some((t) => t.version.id === spare.version.id)) takes.push({ ...spare, at: 0 })
    }
  }
  takes.sort((a, b) => a.version.createdAt - b.version.createdAt || (a.version.id < b.version.id ? -1 : 1))

  const parts = new Map<Id, { part: Part; at: number }>()
  for (const { part: about, version, at } of takes) {
    const known = parts.get(about.id)
    if (!known) parts.set(about.id, { part: { ...about, versions: [version], activeVersionId: '' }, at })
    else {
      const versions = [...known.part.versions, version]
      parts.set(about.id, at > known.at ? { part: { ...about, versions, activeVersionId: '' }, at } : { ...known, part: { ...known.part, versions } })
    }
  }
  const order = (winner(l.entries.order)?.value ?? []) as Id[]
  const place = (id: Id) => (order.includes(id) ? order.indexOf(id) : order.length)
  song.parts = [...parts.values()].map(({ part }) => {
    const active = winner(l.entries[`active/${part.id}`])?.value
    return { ...part, activeVersionId: (part.versions.find((v) => v.id === active) ?? part.versions[part.versions.length - 1]).id }
  }).sort((a, b) => place(a.id) - place(b.id))
  song.updatedAt = l.at
  return song
}

/** Where a version was set up differently in two places at once, the ones that did not win, as versions of their own. */
function setAside(entries: Entry[]): Take[] {
  const top = winner(entries)!.value as Take
  const out: Take[] = []
  for (const { value } of entries) {
    const { part, version } = value as Take
    // Without any settings it is only what was heard, which can be had again.
    if (same(version.edits, top.version.edits) || same(version.edits, {})) continue
    // The same id wherever this is worked out, so that two devices do not each add a copy.
    let hash = 0x811c9dc5
    for (const c of canonical(version.edits)) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0
    const id = `${version.id}-${hash.toString(36)}`
    if (!out.some((t) => t.version.id === id)) out.push({ part, version: { ...version, id, name: `${version.name} (other device)` } })
  }
  return out
}

function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join()}]`
  if (typeof x !== 'object' || !x) return JSON.stringify(x) ?? 'null'
  return `{${Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join()}}`
}

/** Enters whatever `song` says that the ledger does not yet. Null for a song that is not there any more. */
export function commit(ledger: Ledger, song: Song | null, device: string): Ledger {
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
  const set = (key: string, value: unknown) => {
    if (!same(winner(l.entries[key])?.value, value)) put(key, value, song!.updatedAt)
  }

  if (!song) {
    if (isDeleted(ledger) || !Object.keys(ledger.entries).length) return ledger
    put('deleted', ledger.seen, Date.now())
    return l
  }

  drop('deleted')
  const { id: _, parts, updatedAt, ...fields } = song
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) set(`song/${k}`, v)
  for (const key of Object.keys(l.entries)) {
    if (key.startsWith('song/') && (fields as Record<string, unknown>)[key.slice(5)] === undefined) drop(key)
  }

  const versions = new Map(parts.flatMap(({ versions, activeVersionId: __, ...part }) => versions.map((v) => [v.id, { part, version: v }])))
  for (const [id, take] of versions) {
    const key = `take/${id}`
    set(key, take)
    // Once what lost has a version of its own, the disagreement is over.
    const entries = l.entries[key]
    if (entries.length > 1 && setAside(entries).every((t) => versions.has(t.version.id))) {
      l.entries[key] = [winner(entries)!]
      changed = true
    }
  }
  for (const key of Object.keys(l.entries)) {
    if (key.startsWith('take/') && !versions.has(key.slice(5))) drop(key)
    if (key.startsWith('active/') && !parts.some((p) => p.id === key.slice(7))) drop(key)
  }
  for (const p of parts) set(`active/${p.id}`, p.activeVersionId)
  const order = parts.map((p) => p.id)
  if (!same(songFrom(l)?.parts.map((p) => p.id), order)) put('order', order, updatedAt)

  if (updatedAt > l.at) {
    l.at = updatedAt
    changed = true
  }
  return changed ? l : ledger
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
