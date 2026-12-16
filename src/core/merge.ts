import type { Scrap } from './model'

/**
 * Two copies of one scrap, edited in different places, as when a song file is opened on a device that has the song
 * already. The newer copy wins wherever both have an opinion, and versions only the older copy has are kept. So a
 * take recorded on the phone is never lost to an edit made on the laptop. The price is that something deleted in one
 * place comes back if the other still had it.
 */
export function mergeScraps(a: Scrap, b: Scrap): Scrap {
  const [newer, older] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a]
  const extra = older.versions.filter((v) => !newer.versions.some((w) => w.id === v.id))
  return { ...newer, versions: [...newer.versions, ...extra] }
}

/** Songs and arrangements are only ever one or the other. */
export const newerOf = <T extends { updatedAt: number }>(a: T, b: T): T => (a.updatedAt >= b.updatedAt ? a : b)
