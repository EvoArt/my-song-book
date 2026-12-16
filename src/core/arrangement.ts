/**
 * An arrangement: scraps tried together, and kept. Any number can be kept beside each other, of the same scraps or
 * others. It holds a trial as it was on the bench and changes none of the scraps in it.
 */

import { newId, SCHEMA, type Id, type Scrap, type Song } from './model'
import { whole, type Piece, type Trial } from './trial'

export interface Arrangement {
  schema: number
  id: Id
  /** May be empty: lists then say what is in it. */
  name: string
  /** The song it is kept with, or null for among the ideas. Its scraps may come from anywhere. */
  songId: Id | null
  createdAt: number
  updatedAt: number
  layout: Trial
}

/** What sync and song files carry, apart from audio. */
export type Item = Song | Scrap | Arrangement
export type ItemKind = 'song' | 'scrap' | 'arrangement'
export const kindOf = (item: Item): ItemKind => ('versions' in item ? 'scrap' : 'layout' in item ? 'arrangement' : 'song')

export function newArrangement(layout: Trial, name: string, songId: Id | null, now = Date.now()): Arrangement {
  return { schema: SCHEMA, id: newId(), name, songId, createdAt: now, updatedAt: now, layout }
}

/**
 * A layout as it is to be kept: each piece says which take was heard, so that recording another take of a scrap does not
 * change what was found. Pieces whose scrap is not here are kept too, as it may be on its way.
 */
export function pinned(layout: Trial, takeInUse: (p: Piece) => Id | null): Trial {
  const { pieces, leadId } = whole(layout)
  return { pieces: pieces.map((p) => ({ ...p, versionId: p.versionId ?? takeInUse(p) })), leadId }
}

/** The arrangements a scrap is in. */
export const usesOf = (scrapId: Id, all: Arrangement[]): Arrangement[] => all.filter((a) => a.layout.pieces.some((p) => p.scrapId === scrapId))

/** Usual answers to what a scrap is in an arrangement. Anything else may be typed. */
export const ROLES = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Solo', 'Outro', 'Riff']
