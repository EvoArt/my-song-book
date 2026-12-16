/**
 * The trial on the bench. It changes no scrap and is never synced, but it is remembered on this device, so that coming
 * back from another page, or from another app, does not lose a good find.
 */

import { newId, type Id, type Scrap } from '../core/model'
import { newPiece, type Piece, type Trial } from '../core/trial'

interface Bench extends Trial {
  /** Whether a scrap added now is fitted to the rest. */
  fitted: boolean
}

const PLACE = 'trial'
const STEPS = 50
const empty = (): Bench => ({ pieces: [], leadId: null, fitted: false })

function remembered(): Bench {
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
    if (Array.isArray(kept?.pieces)) {
      const pieces = kept.pieces.map((p: Piece) => ({ ...newPiece(p.id, p.scrapId), ...p }))
      return { pieces, leadId: kept.leadId ?? null, fitted: !!kept.fitted }
    }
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
export const tryThese = (scraps: Scrap[]) => change((b) => Object.assign(b, { pieces: scraps.map((s) => newPiece(newId(), s.id, b.fitted)), leadId: null }))

export function tryWith(scrap: Scrap): void {
  if (!bench.now.pieces.some((p) => p.scrapId === scrap.id)) add(scrap.id)
}

/** All of the fit, for every piece. */
export const fitAll = () => change((b) => {
  b.fitted = true
  for (const p of b.pieces) p.fit = { key: true, speed: true, start: true }
})

/** As they were recorded, nudges and all. */
export const unfit = () => change((b) => {
  b.fitted = false
  for (const p of b.pieces) Object.assign(p, { fit: { key: false, speed: false, start: false }, semitones: 0, speed: 1, beats: 0, seconds: 0 })
})
