import type { Part, Song } from './model'

/**
 * Two copies of one song, edited in different places. The newer copy wins wherever both have an opinion, and
 * anything only the older copy has is kept. So a take recorded on the phone is never lost to an edit made on the
 * laptop. The price is that something deleted in one place comes back if the other still had it.
 */
export function mergeSongs(a: Song, b: Song): Song {
  const [newer, older] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a]
  const parts: Part[] = newer.parts.map((part) => {
    const other = older.parts.find((p) => p.id === part.id)
    const extra = other?.versions.filter((v) => !part.versions.some((w) => w.id === v.id)) ?? []
    return { ...part, versions: [...part.versions, ...extra] }
  })
  parts.push(...older.parts.filter((p) => !newer.parts.some((q) => q.id === p.id)))
  return { ...newer, parts }
}
