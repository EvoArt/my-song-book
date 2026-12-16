/**
 * The old idea on show, and which ideas have had attention lately. Remembered on this device only: looking at an idea
 * changes nothing in it, so there is nothing to sync.
 */

import type { Id, Scrap } from '../core/model'
import { lastTouched, longestWaiting, sameDay, type Attention } from '../core/recall'

interface Recall extends Attention {
  /** The last one brought up, and when. `touched` is when it was last looked at before that. The id is null once it is put away. */
  up: { id: Id | null; at: number; touched: number } | null
}

const PLACE = 'recall'

function remembered(): Recall {
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
    if (kept) return { seen: kept.seen ?? {}, shown: kept.shown ?? {}, up: kept.up ?? null }
  } catch {
    // Unreadable or not allowed: start afresh.
  }
  return { seen: {}, shown: {}, up: null }
}

export const recall = $state(remembered())

function remember(): void {
  try {
    localStorage.setItem(PLACE, JSON.stringify(recall))
  } catch {
    // It lasts until the app is closed, then.
  }
}

/** Call when the user opens or plays an idea. */
export function attend(...ids: Id[]): void {
  for (const id of ids) recall.seen[id] = Date.now()
  remember()
}

function show(scrap: Scrap | null): void {
  if (!scrap) return
  const now = Date.now()
  recall.up = { id: scrap.id, at: now, touched: lastTouched(scrap, recall) }
  recall.shown[scrap.id] = now
  remember()
}

/** Once a day at most, an idea that has been left alone for a while. The same one stays until the next day. */
export function bringUp(scraps: Scrap[]): void {
  const now = Date.now()
  if (recall.up && sameDay(recall.up.at, now)) return
  // Yesterday's goes, even if there is none for today.
  recall.up = null
  show(longestWaiting(scraps, recall, now))
}

/** Another one, because the user asked. Then it need not have been left alone for long. */
export const digOut = (scraps: Scrap[]) => show(longestWaiting(scraps, recall, Date.now(), 0, recall.up?.id))

/** Out of the way until tomorrow. */
export function putAway(): void {
  if (recall.up) recall.up.id = null
  remember()
}
