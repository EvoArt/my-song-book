/**
 * Bringing old ideas up again, so that none is forgotten.
 *
 * Whatever has waited longest comes first, and being brought up counts as a turn. So every idea comes round before any
 * comes twice, however small it is, and with few ideas the app falls quiet until they have rested.
 */

import { activeVersion, type Id, type Scrap } from './model'

export const DAY = 24 * 60 * 60 * 1000

/** How long an idea is left in peace before it is brought up without being asked for. */
export const REST = 14 * DAY

/** When each idea was last looked at or played, and last brought up, on this device. Changes to it are on the scrap. */
export interface Attention {
  seen: Record<Id, number>
  shown: Record<Id, number>
}

/** When anybody last did something with an idea. Being brought up is not that. */
export const lastTouched = (s: Scrap, { seen }: Attention): number => Math.max(s.updatedAt, seen[s.id] ?? 0)

/** The idea that has waited longest, if it has waited for `rest`. `besides` is the one on show. */
export function longestWaiting(scraps: Scrap[], attention: Attention, now: number, rest = REST, besides: Id | null = null): Scrap | null {
  const since = (s: Scrap) => Math.max(lastTouched(s, attention), attention.shown[s.id] ?? 0)
  let longest: Scrap | null = null
  for (const s of scraps) {
    if (s.id === besides || now - since(s) < rest) continue
    if (!longest || since(s) < since(longest)) longest = s
  }
  return longest
}

/** Any idea at all to try with these. Not one of them, nor another edit of what one of them plays. */
export function anyOther(scraps: Scrap[], these: Scrap[], random: () => number = Math.random): Scrap | null {
  const heard = new Set(these.map((s) => activeVersion(s).recordingId))
  const others = scraps.filter((s) => !these.some((t) => t.id === s.id) && !heard.has(activeVersion(s).recordingId))
  return others[Math.floor(random() * others.length)] ?? null
}

/** The day by the user's own clock, which is not always 24 hours after the one before. */
const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0)
export const sameDay = (a: number, b: number): boolean => midnight(a) === midnight(b)

/** "3 weeks ago", by the calendar: last night is yesterday. */
export function ago(then: number, now: number): string {
  const days = Math.round((midnight(now) - midnight(then)) / DAY)
  if (days < 1) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 61) return `${Math.floor(days / 7)} weeks ago`
  if (days < 731) return `${Math.floor(days / 30.44)} months ago`
  return `${Math.floor(days / 365.25)} years ago`
}
