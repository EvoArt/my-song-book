/** What sets two versions of one take apart, in words. */

import type { Edits, Key, ScrapKind } from './model'
import { chordName } from './music/chords'
import { DRUM_NAMES } from './music/drums'
import { styleName } from './music/groove'
import { transposeChords } from './music/harmony'
import { keyName, transposeKey } from './music/key'
import { distinct } from './music/shapes'

export interface Difference {
  what: string
  /** How it is in each of the two. */
  is: [string, string]
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
const percent = (x: number) => `${Math.round(x * 100)}%`
const GRIP = { gentle: 'gently', quick: 'quickly', hard: 'hard' }
const MOST_CHORDS = 6

/** Everything a version can say about itself. `key` is what the take is guessed to be in, for naming its chords. */
function says(kind: ScrapKind, e: Edits, key: Key | null): Record<string, string> {
  const up = e.transpose ?? 0
  const own = e.key ?? key
  const chords = e.chords && own ? distinct(transposeChords(e.chords.chords, up)).map((c) => chordName(c, transposeKey(own, up))) : null
  const named = chords && (chords.length ? chords.slice(0, MOST_CHORDS).join(' ') + (chords.length > MOST_CHORDS ? ' …' : '') : 'None')
  return {
    Transpose: signed(up),
    Speed: percent(e.speed ?? 1),
    'Pulled to the beat': percent(e.grid ?? 0),
    ...(kind === 'tune' && {
      'Pulled into tune': e.inTune ? `${percent(e.inTune)}, ${GRIP[e.grip ?? 'gentle']}` : percent(0),
      Notes: e.tune ? `${e.tune.notes.length}, corrected` : 'As heard',
    }),
    ...(kind === 'beat' && {
      Drums: e.drums ? `${e.drums.hits.length} strokes, changed` : 'As heard',
      Sounds: e.sounds ? e.sounds.map((d) => (d ? DRUM_NAMES[d] : 'left out')).join(', ') : 'A guess',
      'With others': e.asDrums ? 'As drums' : 'As recorded',
    }),
    ...(kind !== 'beat' && { 'Drums with it': e.backing ? `${styleName(e.backing.style)}${e.backing.drums ? ', changed' : ''}` : 'None' }),
    Chords: named ?? (kind === 'chords' ? 'As heard' : 'None'),
    Key: e.key ? keyName(transposeKey(e.key, up)) : 'A guess',
    Capo: e.capo ? `${e.capo}` : 'None',
    Octave: signed(e.octave ?? 0),
    'Beats in a bar': `${e.beatsPerBar ?? 4}`,
    'Read at': e.tempo ? `${Math.round(e.tempo)} bpm` : 'A guess',
    'Bar line': e.barShift ? `${signed(e.barShift)} beats` : 'A guess',
    'Read by the beat it was played to': e.pulse && !e.pulse.off ? 'Yes' : 'No',
  }
}

/** What differs between two versions, what is heard first. Empty when nothing does. */
export function differences(kind: ScrapKind, a: Edits, b: Edits, key: Key | null): Difference[] {
  const [one, other] = [says(kind, a, key), says(kind, b, key)]
  const out = Object.keys(one).filter((what) => one[what] !== other[what]).map((what): Difference => ({ what, is: [one[what], other[what]] }))
  // These can differ and still be described alike.
  const apart = (what: string, x: unknown, y: unknown) => {
    if (x && y && !out.some((d) => d.what === what) && JSON.stringify(x) !== JSON.stringify(y)) out.push({ what, is: [one[what], `${other[what]}, but not the same`] })
  }
  if (kind === 'tune') apart('Notes', a.tune?.notes, b.tune?.notes)
  if (kind === 'beat') apart('Drums', a.drums?.hits, b.drums?.hits)
  else apart('Drums with it', a.backing?.drums?.hits, b.backing?.drums?.hits)
  apart('Chords', a.chords?.chords, b.chords?.chords)
  return out
}
