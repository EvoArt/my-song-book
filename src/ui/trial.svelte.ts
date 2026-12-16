/**
 * The trial on the bench. It changes no scrap and is never synced, but it is remembered on this device, so that coming
 * back from another page, or from another app, does not lose a good find. Keeping it makes an arrangement, which is
 * synced. What is done on the bench after that changes the arrangement only when the user says to keep it.
 */

import { newArrangement, pinned, type Arrangement } from '../core/arrangement'
import { activeVersion, newId, type Id, type Scrap } from '../core/model'
import { same } from '../core/same'
import { newPiece, whole, type Trial } from '../core/trial'
import { book, save } from './store.svelte'

interface Bench extends Trial {
  /** Whether a scrap added now is fitted to the rest. */
  fitted: boolean
  /** The arrangement this is, if it has been kept, and how that was when it was last the same as what is here. */
  keptId: Id | null
  kept: Trial | null
}

const PLACE = 'trial'
const STEPS = 50
const empty = (): Bench => ({ pieces: [], leadId: null, fitted: false, keptId: null, kept: null })

function remembered(): Bench {
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
    if (Array.isArray(kept?.pieces)) return { ...whole(kept), fitted: !!kept.fitted, keptId: kept.keptId ?? null, kept: kept.kept ? whole(kept.kept) : null }
  } catch {
    // Unreadable or not allowed: start afresh.
  }
  return empty()
}

export const bench = $state({ now: remembered(), past: [] as Bench[] })

/** Every change goes through here, so that each can be undone. */
export function change(work: (b: Bench) => void): void {
  bench.past = [...bench.past.slice(1 - STEPS), $state.snapshot(bench.now)]
  work(bench.now)
  remember()
}

export function undo(): void {
  const last = bench.past.at(-1)
  if (!last) return
  bench.past = bench.past.slice(0, -1)
  bench.now = last
  remember()
}

function remember(): void {
  try {
    localStorage.setItem(PLACE, JSON.stringify(bench.now))
  } catch {
    // It lasts until the app is closed, then.
  }
}

export const add = (scrapId: Id) => change((b) => void b.pieces.push(newPiece(newId(), scrapId, b.fitted)))

/** Starts afresh with these. What was there can be had back with undo. */
export const tryThese = (scraps: Scrap[]) => change((b) => Object.assign(b, { pieces: scraps.map((s) => newPiece(newId(), s.id, b.fitted)), leadId: null, keptId: null, kept: null }))

export const clear = () => change((b) => Object.assign(b, empty()))

const copy = <T>(x: T): T => $state.snapshot(x) as T
const layout = (): Trial => copy({ pieces: bench.now.pieces, leadId: bench.now.leadId })

/** Puts a kept one on the bench. Undo brings back what was there. */
export function open(a: Arrangement): void {
  const kept = whole(copy(a.layout))
  change((b) => Object.assign(b, { ...copy(kept), fitted: kept.pieces.some((p) => Object.values(p.fit).some(Boolean)), keptId: a.id, kept }))
}

/** The arrangement on the bench, if it is one that is still kept. */
export const keptOne = (): Arrangement | undefined => (bench.now.keptId ? book.arrangements.find((a) => a.id === bench.now.keptId) : undefined)

/**
 * How the bench stands to the arrangement it came from: `same`, `changed` here, changed elsewhere and not here (`older`),
 * or both (`apart`).
 */
export function standing(a: Arrangement): 'same' | 'changed' | 'older' | 'apart' {
  const [here, there] = [layout(), whole(copy(a.layout))]
  if (same(here, there)) return 'same'
  if (same(there, bench.now.kept)) return 'changed'
  return same(here, bench.now.kept) ? 'older' : 'apart'
}

/** Keeps what is on the bench: in `into`, or as a new one. */
export async function keep(into: Arrangement | null, name = '', songId: Id | null = null): Promise<void> {
  const find = (id: Id) => book.scraps.find((s) => s.id === id)
  const kept = pinned(layout(), (p) => {
    const scrap = find(p.scrapId)
    return scrap ? activeVersion(scrap).id : null
  })
  // A take not filed yet becomes an idea, as it may otherwise be filed under another id and go missing from this.
  for (const id of new Set(kept.pieces.map((p) => p.scrapId))) {
    const scrap = find(id)
    if (scrap?.loose) await save(scrap)
  }
  const arrangement = into ?? newArrangement(kept, name.trim(), songId)
  arrangement.layout = kept
  // Not a step to undo: nothing anybody can hear has changed.
  Object.assign(bench.now, { ...structuredClone(kept), keptId: arrangement.id, kept: structuredClone(kept) })
  remember()
  await save(arrangement)
}

export function tryWith(scrap: Scrap): void {
  if (!bench.now.pieces.some((p) => p.scrapId === scrap.id)) add(scrap.id)
}

/** All of the fit, for every piece. */
export const fitAll = () => change((b) => {
  b.fitted = true
  for (const p of b.pieces) p.fit = { key: true, speed: true, start: true, beat: true }
})

/** As they were recorded, nudges and all. */
export const unfit = () => change((b) => {
  b.fitted = false
  for (const p of b.pieces) Object.assign(p, { fit: { key: false, speed: false, start: false, beat: false }, semitones: 0, speed: 1, beats: 0, seconds: 0 })
})
