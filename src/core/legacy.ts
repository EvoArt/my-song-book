/**
 * Songs as they were until 0.4.0, schema 1: parts inside a song, and one key, transpose and metre for the whole song.
 * They still come from three places: the database of a device that has just been updated, song files, and devices
 * that have not been updated yet. Ledgers in that shape are converted in `ledger.ts`.
 */

import { SCHEMA, type Edits, type Id, type Key, type Scrap, type ScrapKind, type Song, type Version } from './model'

export interface PartV1 {
  id: Id
  name: string
  kind: ScrapKind
  versions: Version[]
  activeVersionId: Id
}

export interface SongV1 {
  schema: number
  id: Id
  title: string
  createdAt: number
  updatedAt: number
  beatsPerBar: number
  /** Never set by anything. */
  tempo?: number
  key?: Key
  transpose: number
  parts: PartV1[]
}

/** What a schema 1 song said about all of its parts. */
export interface SongSettings {
  key?: Key
  transpose?: number
  beatsPerBar?: number
}

/** A version of a part, with what its song said put on it. Only what differs from the default is written. */
export function withSongSettings(edits: Edits, { key, transpose, beatsPerBar }: SongSettings): Edits {
  const out = { ...edits }
  if (key && out.key === undefined) out.key = key
  if (transpose && out.transpose === undefined) out.transpose = transpose
  if (beatsPerBar && beatsPerBar !== 4 && out.beatsPerBar === undefined) out.beatsPerBar = beatsPerBar
  return out
}

/** Each part becomes a scrap glued into the song, with the same id, so that every device converts it alike. */
export function convertSong(old: SongV1): { song: Song; scraps: Scrap[] } {
  const song: Song = { schema: SCHEMA, id: old.id, title: old.title, createdAt: old.createdAt, updatedAt: old.updatedAt }
  const scraps = old.parts.map((part): Scrap => ({
    schema: SCHEMA,
    id: part.id,
    name: part.name,
    words: '',
    tags: [],
    kind: part.kind,
    songId: old.id,
    updatedAt: old.updatedAt,
    versions: part.versions.map((v) => ({ ...v, edits: withSongSettings(v.edits, old) })),
    activeVersionId: part.activeVersionId,
  }))
  return { song, scraps }
}

export const isOldSong = (song: { schema?: number; parts?: unknown }): song is SongV1 => (song.schema ?? 1) < 2 && Array.isArray(song.parts)
