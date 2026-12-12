/**
 * The shape of a song.
 *
 * A Recording is raw audio and never changes. A Version is a recording plus settings, so "another go at the
 * strumming" and "the same strumming, edited differently" are the same kind of thing.
 */

export const SCHEMA = 1

/** Ticks per quarter note. Divisible by 3 as well as 4, so triplets will fit later. */
export const PPQ = 480
export const SIXTEENTH = PPQ / 4

export type Id = string
export type Mode = 'major' | 'minor'
export type PartKind = 'tune' | 'chords' | 'beat'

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

/** What a take comes to under its settings. Derived, so it can always be thrown away and recomputed. */
export interface Transcription extends Tune {
  heard: HeardNote[]
  /** The singer's offset from A = 440, in cents. */
  tuning: number
  /** Best first. */
  keys: { key: Key; score: number }[]
}

/** Non-destructive settings on a version. Absent means "let the analysis decide". */
export interface Edits {
  /** Beats per minute to read this take at. */
  tempo?: number
  /** Moves the bar lines: quarter notes added before the first note. */
  barShift?: number
  /** Octaves added to the written pitch. */
  octave?: number
  /**
   * The tune as corrected by hand. Once this is here it is what gets written: the analysis no longer has a say, and
   * `tempo` and `barShift` wait in case the user goes back to what was heard.
   */
  tune?: Tune
  /** The chords the user chose to go with the tune. */
  chords?: Chart
}

export interface Version {
  id: Id
  name: string
  createdAt: number
  recordingId: Id
  edits: Edits
}

export interface Part {
  id: Id
  name: string
  kind: PartKind
  versions: Version[]
  activeVersionId: Id
}

export interface Song {
  schema: number
  id: Id
  title: string
  createdAt: number
  updatedAt: number
  beatsPerBar: number
  /** Set by the user. Absent means "whatever the tune suggests". */
  tempo?: number
  /** Key the tune was sung in, if the user has corrected the guess. */
  key?: Key
  /** Semitones added to everything written. */
  transpose: number
  parts: Part[]
}

export const newId = (): Id => crypto.randomUUID()

export const PART_NAMES: Record<PartKind, string> = { tune: 'Tune', chords: 'Strumming', beat: 'Beat' }

export function newSong(title: string, now = Date.now()): Song {
  return { schema: SCHEMA, id: newId(), title, createdAt: now, updatedAt: now, beatsPerBar: 4, transpose: 0, parts: [] }
}

export function newVersion(recordingId: Id, name: string, edits: Edits = {}, now = Date.now()): Version {
  return { id: newId(), name, createdAt: now, recordingId, edits: { ...edits } }
}

export function activeVersion(part: Part): Version {
  return part.versions.find((v) => v.id === part.activeVersionId) ?? part.versions[0]
}

/** "Take 3": one past the highest number in use, so a deleted take's name is not reused straight away. */
function nextTakeName(part: Part): string {
  const used = part.versions.map((v) => Number(/^Take (\d+)/.exec(v.name)?.[1] ?? 0))
  return `Take ${Math.max(0, ...used) + 1}`
}

/** Files a recording as a new part of the song. Returns the part. */
export function addPart(song: Song, kind: PartKind, recordingId: Id, now = Date.now()): Part {
  const version = newVersion(recordingId, 'Take 1', {}, now)
  const same = song.parts.filter((p) => p.kind === kind).length
  const name = same ? `${PART_NAMES[kind]} ${same + 1}` : PART_NAMES[kind]
  const part: Part = { id: newId(), name, kind, versions: [version], activeVersionId: version.id }
  song.parts.push(part)
  song.updatedAt = now
  return part
}

/** Files a recording as another version of an existing part, and makes it the active one. */
export function addTake(song: Song, part: Part, recordingId: Id, now = Date.now()): Version {
  const version = newVersion(recordingId, nextTakeName(part), {}, now)
  part.versions.push(version)
  part.activeVersionId = version.id
  song.updatedAt = now
  return version
}

/** Another version of the same audio, to be edited separately. */
export function copyVersion(song: Song, part: Part, source: Version, now = Date.now()): Version {
  const base = source.name.replace(/ \(edit( \d+)?\)$/, '')
  const taken = new Set(part.versions.map((v) => v.name))
  let name = `${base} (edit)`
  for (let n = 2; taken.has(name); n++) name = `${base} (edit ${n})`
  const version = newVersion(source.recordingId, name, source.edits, now)
  part.versions.push(version)
  part.activeVersionId = version.id
  song.updatedAt = now
  return version
}

/** Removes a version, and the part with it if it was the last. Audio is left to `recordingsUsed`. */
export function removeVersion(song: Song, part: Part, versionId: Id, now = Date.now()): void {
  const at = part.versions.findIndex((v) => v.id === versionId)
  if (at < 0) return
  part.versions.splice(at, 1)
  if (part.versions.length === 0) song.parts.splice(song.parts.indexOf(part), 1)
  else if (part.activeVersionId === versionId) part.activeVersionId = part.versions[Math.max(0, at - 1)].id
  song.updatedAt = now
}

/** Every recording some version still needs. Audio outside this set may be deleted. */
export function recordingsUsed(songs: Song[]): Set<Id> {
  return new Set(songs.flatMap((s) => s.parts.flatMap((p) => p.versions.map((v) => v.recordingId))))
}
