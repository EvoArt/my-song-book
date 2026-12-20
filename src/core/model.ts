/**
 * The shape of the book.
 *
 * A Recording is raw audio and never changes. A Version is a recording plus settings, so "another go at the
 * strumming" and "the same strumming, edited differently" are the same kind of thing. A Scrap is an idea, with the
 * versions of it. It may be glued into a Song or sit among the ideas, and it does not have to agree with any other
 * scrap about key, speed or metre.
 */

/** 2: scraps stand on their own. 1: parts inside songs, until 0.4.0. See `legacy.ts`. */
export const SCHEMA = 2

/** Ticks per quarter note. Divisible by 3 as well as 4, so triplets will fit later. */
export const PPQ = 480
export const SIXTEENTH = PPQ / 4

export type Id = string
export type Mode = 'major' | 'minor'
export type ScrapKind = 'tune' | 'chords' | 'beat'

export interface Key {
  /** Pitch class, 0 = C. */
  tonic: number
  mode: Mode
}

export interface Recording {
  id: Id
  createdAt: number
  sampleRate: number
  /** Length in samples. */
  length: number
  /** Loudest sample, 0..1. */
  peak: number
  /** The beat it was played to, if there was one. A scrap made from it gets it as a setting, which is what is used. */
  pulse?: Pulse
  /** Mono 16-bit. */
  pcm: Int16Array<ArrayBuffer>
}

/** Everything about a recording except the audio, for lists. */
export type RecordingInfo = Omit<Recording, 'pcm'>

/** A note as performed: seconds, and a fractional MIDI pitch. */
export interface HeardNote {
  start: number
  end: number
  /** MIDI pitch relative to the singer's own tuning, rounded. */
  pitch: number
  /** How far the held pitch sat from `pitch`, in cents, after removing the overall tuning. */
  cents: number
  /** Loudness, 0..1 relative to the loudest note of the take. */
  level: number
}

/** A note as written. */
export interface WrittenNote {
  tick: number
  length: number
  pitch: number
}

/** Ties a moment in the recording to a place in the bar. Between two of these the tempo is constant. */
export interface BeatMark {
  time: number
  tick: number
}

/**
 * The beat that was in the headphones while a take was recorded: a click, or another scrap. Times are in the take itself, so
 * what was played on the beat is on it here too. Nothing has to be guessed about the rhythm then but what the player meant.
 */
export interface Pulse {
  /** At least one. */
  beats: BeatMark[]
  tempo: number
  beatsPerBar: number
}

/** A tune on the page, and how it lines up with the recording. */
export interface Tune {
  notes: WrittenNote[]
  beats: BeatMark[]
  tempo: number
}

export type Quality = 'major' | 'minor' | 'dim' | '7' | 'maj7' | 'm7' | 'm7b5'

/** A chord as written. It lasts until the next one. */
export interface WrittenChord {
  tick: number
  /** Pitch class, 0 = C. */
  root: number
  quality: Quality
}

/**
 * Chords for a tune, and the beat map they were placed on. If the tune is later read at another speed or with its bar
 * lines elsewhere, the two maps together say where each chord went. Pitches are as sung, like the tune's.
 */
export interface Chart {
  chords: WrittenChord[]
  beats: BeatMark[]
  tempo: number
}

export type Drum = 'kick' | 'snare' | 'hat'

/** One stroke of a drum, as written. */
export interface DrumHit {
  tick: number
  drum: Drum
  /** 0..1. How hard, against the hardest of its kind. */
  level: number
}

/** A beat as changed by hand, and the beat map it was written on, which is used as a `Chart`'s is. */
export interface DrumChart {
  hits: DrumHit[]
  beats: BeatMark[]
  tempo: number
}

/** What a take comes to under its settings. Derived, so it can always be thrown away and recomputed. */
export interface Transcription extends Tune {
  heard: HeardNote[]
  /** The singer's offset from A = 440, in cents. */
  tuning: number
  /** Best first. */
  keys: { key: Key; score: number }[]
}

/**
 * Non-destructive settings on a version. Absent means "let the analysis decide", or for numbers, nothing: no
 * transposing, four beats in a bar. Each version has its own, because two takes of one idea may be sung in different
 * keys, and so that undo covers all of them.
 */
export interface Edits {
  /** Beats per minute to read this take at. */
  tempo?: number
  /** Moves the bar lines: quarter notes added before the first note. */
  barShift?: number
  /** The beat it was played to. `tempo` can then only halve or double it. With `off` the take is read as if there had been none. */
  pulse?: Pulse & { off?: true }
  /** Octaves added to the written pitch. */
  octave?: number
  /** The key it was sung in, if the user has corrected the guess. As sung, before transposing. */
  key?: Key
  /** Semitones added to everything written, and to the recording when it plays. */
  transpose?: number
  /**
   * How fast the recording plays, and the written tune with it: 0.5 is half speed. Absent means as it was recorded. The
   * pitch stays where `transpose` puts it. Not the same as `tempo`, which is how the take is read.
   */
  speed?: number
  /**
   * How far each sound is pulled to a steady beat when the recording plays: 1 is all the way. Absent means not at all. The
   * tempo it is pulled to is the take's own, as read.
   */
  grid?: number
  /**
   * How far a voice is pulled into tune when the recording plays: 1 is all the way, to the notes on the page as corrected, in the
   * singer's own tuning. Absent means not at all. Only for a tune.
   */
  inTune?: number
  /** How closely it is then held to each note. Absent means gently, with every slide and wobble left in. */
  grip?: 'quick' | 'hard'
  /** Absent means 4. */
  beatsPerBar?: number
  /** The fret a capo is on, for the tab and the chord shapes. It moves the hands, and neither the key nor the recording. */
  capo?: number
  /**
   * The tune as corrected by hand. Once this is here it is what gets written: the analysis no longer has a say, and
   * `tempo` and `barShift` wait in case the user goes back to what was heard.
   */
  tune?: Tune
  /** The chords the user chose to go with the tune. */
  chords?: Chart
  /**
   * Only for a beat, as are the two below. The drum each kind of hit stands for, the darkest kind first, and null for one to
   * leave out. There are as many kinds as there are names here. Absent means as guessed, and as many as can be told apart.
   */
  sounds?: (Drum | null)[]
  /** The beat as changed by hand. Once this is here it is what gets written, as with `tune`. */
  drums?: DrumChart
  /** Heard as the drums that are written out, wherever it plays with others or from a list. Absent means as it was recorded. */
  asDrums?: true
  /**
   * Drums made up to go with a tune or a strum, in a style from `groove.ts`, on its own beat map. They play with it wherever it
   * plays, from a list, in a trial or saved to a file. Absent means none. `drums` is the pattern as changed by hand, which then
   * wins, as `drums` does on a beat; changing the style throws it away.
   */
  backing?: { style: string; drums?: DrumChart }
}

/** A recording's pitch and speed, changed apart from each other while it plays. The audio itself is never changed. */
export interface Shift {
  semitones: number
  /** 0.5 is half speed. */
  rate: number
}

/** How a version's recording sounds: in the key it is written in, at the speed chosen. */
export const shiftOf = (edits: Edits): Shift => ({ semitones: edits.transpose ?? 0, rate: edits.speed ?? 1 })

/** The settings a recording starts with: none, unless it was played to a beat. */
export const firstEdits = ({ pulse }: Pick<RecordingInfo, 'pulse'>): Edits =>
  pulse ? { pulse, ...(pulse.beatsPerBar !== 4 && { beatsPerBar: pulse.beatsPerBar }) } : {}

export interface Version {
  id: Id
  name: string
  createdAt: number
  recordingId: Id
  edits: Edits
}

export interface Scrap {
  schema: number
  id: Id
  /** May be empty: lists then say what it is and when it was made. */
  name: string
  /** A few words about it. */
  words: string
  /** Lower case, sorted. */
  tags: string[]
  kind: ScrapKind
  /** The song it is glued into, or null for one among the ideas. A song that is not here counts as none. */
  songId: Id | null
  updatedAt: number
  versions: Version[]
  activeVersionId: Id
  /**
   * Never stored. Marks a scrap made up on the spot for a recording that no scrap uses, so that every take can be found
   * and played like any other idea. Saving it makes it a scrap like the rest.
   */
  loose?: true
}

export interface Song {
  schema: number
  id: Id
  title: string
  createdAt: number
  updatedAt: number
  /**
   * The order its scraps are shown in, once the user has changed it. Scraps not in it come after, in the order they were first
   * recorded, as all of them did before. An id may be left over from a scrap that has gone to another song; it means nothing.
   */
  order?: Id[]
}

export const newId = (): Id => crypto.randomUUID()

export const KIND_NAMES: Record<ScrapKind, string> = { tune: 'Tune', chords: 'Strumming', beat: 'Beat' }

export function newSong(title: string, now = Date.now()): Song {
  return { schema: SCHEMA, id: newId(), title, createdAt: now, updatedAt: now }
}

export function newVersion(recordingId: Id, name: string, edits: Edits = {}, now = Date.now()): Version {
  return { id: newId(), name, createdAt: now, recordingId, edits: { ...edits } }
}

export function newScrap(kind: ScrapKind, recordingId: Id, songId: Id | null, name = '', now = Date.now(), edits: Edits = {}): Scrap {
  const version = newVersion(recordingId, 'Take 1', edits, now)
  return { schema: SCHEMA, id: newId(), name, words: '', tags: [], kind, songId, updatedAt: now, versions: [version], activeVersionId: version.id }
}

/**
 * The scrap a recording that no scrap uses is shown as. Its ids are the recording's, so it is the same wherever it is
 * worked out; `taken` is the scrap ids already in use, in case an earlier one was given that id.
 */
export function looseScrap(r: RecordingInfo, taken: Set<Id> = new Set()): Scrap {
  const id = taken.has(r.id) ? newId() : r.id
  return {
    schema: SCHEMA, id, name: '', words: '', tags: [], kind: 'tune', songId: null, updatedAt: r.createdAt,
    versions: [{ id: r.id, name: 'Take 1', createdAt: r.createdAt, recordingId: r.id, edits: firstEdits(r) }], activeVersionId: r.id, loose: true,
  }
}

export function activeVersion(scrap: Scrap): Version {
  return scrap.versions.find((v) => v.id === scrap.activeVersionId) ?? scrap.versions[0]
}

/** When the idea was first recorded. */
export const bornAt = (scrap: Scrap): number => Math.min(...scrap.versions.map((v) => v.createdAt))

/** A song's scraps in its order: those it names first, then the rest as they were first recorded. */
export function inSongOrder(scraps: readonly Scrap[], order: readonly Id[] = []): Scrap[] {
  const place = new Map(order.map((id, i) => [id, i]))
  const at = (s: Scrap) => place.get(s.id) ?? Infinity
  return [...scraps].sort((a, b) => at(a) - at(b) || bornAt(a) - bornAt(b))
}

/** The order after moving one of `shown` up (`by` −1) or down (+1), past its neighbour. Every one shown is named in it. */
export function movedIn(shown: readonly Scrap[], id: Id, by: -1 | 1): Id[] {
  const ids = shown.map((s) => s.id)
  const from = ids.indexOf(id)
  const to = from + by
  if (from < 0 || to < 0 || to >= ids.length) return ids
  ;[ids[from], ids[to]] = [ids[to], ids[from]]
  return ids
}

/** "Take 3": one past the highest number in use, so a deleted take's name is not reused straight away. */
function nextTakeName(scrap: Scrap): string {
  const used = scrap.versions.map((v) => Number(/^Take (\d+)/.exec(v.name)?.[1] ?? 0))
  return `Take ${Math.max(0, ...used) + 1}`
}

/** Files a recording as another version of a scrap, and makes it the active one. */
export function addTake(scrap: Scrap, recordingId: Id, now = Date.now(), edits: Edits = {}): Version {
  const version = newVersion(recordingId, nextTakeName(scrap), edits, now)
  scrap.versions.push(version)
  scrap.activeVersionId = version.id
  scrap.updatedAt = now
  return version
}

/** Another version of the same audio, to be edited separately. */
export function copyVersion(scrap: Scrap, source: Version, now = Date.now()): Version {
  const base = source.name.replace(/ \(edit( \d+)?\)$/, '')
  const taken = new Set(scrap.versions.map((v) => v.name))
  let name = `${base} (edit)`
  for (let n = 2; taken.has(name); n++) name = `${base} (edit ${n})`
  const version = newVersion(source.recordingId, name, source.edits, now)
  scrap.versions.push(version)
  scrap.activeVersionId = version.id
  scrap.updatedAt = now
  return version
}

/** Removes a version. The last one stays: removing that would be deleting the scrap. Audio is left to `recordingsUsed`. */
export function removeVersion(scrap: Scrap, versionId: Id, now = Date.now()): void {
  const at = scrap.versions.findIndex((v) => v.id === versionId)
  if (at < 0 || scrap.versions.length < 2) return
  scrap.versions.splice(at, 1)
  if (scrap.activeVersionId === versionId) scrap.activeVersionId = scrap.versions[Math.max(0, at - 1)].id
  scrap.updatedAt = now
}

/** A new scrap with the version being heard, on the same recording, in the same place. */
export function copyScrap(scrap: Scrap, name: string, now = Date.now()): Scrap {
  const source = activeVersion(scrap)
  const version = newVersion(source.recordingId, source.name, structuredClone(source.edits), now)
  const { loose: _, ...rest } = structuredClone(scrap)
  return { ...rest, id: newId(), name, updatedAt: now, versions: [version], activeVersionId: version.id }
}

/** Every recording some version still needs. Audio outside this set may be deleted. */
export function recordingsUsed(scraps: Scrap[]): Set<Id> {
  return new Set(scraps.flatMap((s) => s.versions.map((v) => v.recordingId)))
}

/** Tags as they are kept: lower case, single spaces. */
export const tidyTag = (tag: string): string => tag.trim().toLowerCase().replace(/\s+/g, ' ')
