/**
 * Trying scraps together: one after another, or on top of each other.
 *
 * Scraps do not have to agree, so a trial plays them as they are unless the user asks for a fit. A fit moves key, speed
 * and start, and then each beat onto the other's. Any of these can be switched off for a piece, and the first three
 * nudged. None of it is written into a scrap.
 */

import { PPQ, shiftOf, type BeatMark, type Edits, type Id, type Key, type ScrapKind, type Shift } from './model'
import { readStrum } from './music/chart'
import { readBeat } from './music/drums'
import { heardAt, momentAt, pull, warpBy, type Warp } from './music/grid'
import { pc, rankChroma, transposeKey } from './music/key'
import { tickAt, timeAt } from './music/rhythm'
import { strokesOf, write, type Listening } from './transcribe'

/** Which parts of a fit are on. */
export interface Fit {
  key: boolean
  speed: boolean
  start: boolean
  /** Keeps to the other's beat all the way, as neither of them is quite steady. Only at the same speed, and on the bar. */
  beat: boolean
}

/** A scrap in a trial. The same scrap may be in it more than once. */
export interface Piece {
  id: Id
  scrapId: Id
  /** Which take of it. Null, or one that is no longer there, means whichever the scrap has in use. */
  versionId: Id | null
  /** What it is here: verse, chorus, anything. The same scrap may be something else in another arrangement. */
  role: string
  /** Plays on top of the one before, rather than after it. */
  over: boolean
  fit: Fit
  /** Nudges by hand, on top of the fit and of the scrap's own settings. */
  semitones: number
  speed: number
  /** Later by this many beats, and this many seconds. */
  beats: number
  seconds: number
  /** 0 is silent, 1 is as loud as the rest. */
  volume: number
  /** Only those soloed are heard, if any are. */
  solo: boolean
  /** Where it is heard, from −1 for the left to 1 for the right. */
  pan: number
  /** Bass, middle and treble, in dB up or down (`Tone`). */
  low: number
  mid: number
  high: number
  /** How far loud and quiet are evened out, from 0 to 1. */
  even: number
  /** How much of it is heard in the room, from 0 to 1. */
  room: number
  /** How loud drums made up for it are, 1 being as they are made. */
  drumLevel: number
  /** How often it plays, one time straight after another. `AS_NEEDED` is for as long as those it plays with. */
  times: number
  /** Beats added to each time round, or taken off, when the guess at how long one is was wrong. */
  roundBeats: number
  /** What it was recorded over, for one that was. It counts for as long as it plays on top of that. */
  along: Along | null
}

/**
 * Where a piece was played over another, so that it can be heard just as it was played. If the other is then moved, in key or
 * speed as well as in time, this one can go with it, and nobody has to guess what fits.
 */
export interface Along {
  /** The other piece. */
  id: Id
  /** The moment of the other's recording at which this one's begins, in seconds. It may be before its start, or after its end. */
  at: number
  /** How the other was being played at the time. */
  shift: Shift
}

export const AS_NEEDED = 0

export interface Trial {
  pieces: Piece[]
  /** The piece the others are fitted to. Null means the first. */
  leadId: Id | null
}

export const newPiece = (id: Id, scrapId: Id, fitted = false): Piece => ({
  id, scrapId, versionId: null, role: '', over: false, fit: { key: fitted, speed: fitted, start: fitted, beat: fitted },
  semitones: 0, speed: 1, beats: 0, seconds: 0, volume: 1, times: 1, roundBeats: 0, along: null,
  solo: false, pan: 0, low: 0, mid: 0, high: 0, even: 0, room: 0, drumLevel: 1,
})

const filled = (p: Piece): Piece => {
  const plain = newPiece(p.id, p.scrapId)
  return { ...plain, ...p, fit: { ...plain.fit, ...p.fit } }
}
/** One kept before pieces could do all they can now, with the rest filled in. */
export const whole = ({ pieces, leadId }: Trial): Trial => ({ pieces: pieces.map(filled), leadId: leadId ?? null })

/**
 * What a fit needs to know of a scrap, as it plays with its own settings. Guesses, apart from what the user has set. Times
 * are in seconds from the start of the recording as `warp` has it heard, before any change of speed.
 */
export interface Traits {
  /** How its sounds are moved by its own settings. Empty when they are not. */
  warp: Warp
  /** Where the sound starts and stops. */
  from: number
  to: number
  /** Where the music is over. A last strum rings on for longer. */
  done: number
  /** After its own transposing. Null when it has no pitch, or none could be told. */
  key: Key | null
  /** Cents from A = 440. */
  tuning: number
  /** Pulled into tune with itself, and so worth tuning to what it was sung over. */
  tuned: boolean
  /** Beats per minute, before its own speed. Null when there is no beat to speak of. */
  tempo: number | null
  beats: BeatMark[]
  beatsPerBar: number
  own: Shift
}

export function traitsOf(kind: ScrapKind, edits: Edits, { heard, tuning, rough, hits }: Omit<Listening, 'pitch'>): Traits {
  const beatsPerBar = edits.beatsPerBar ?? 4
  const own = shiftOf(edits)
  const written = kind === 'tune' && heard.length ? write({ heard, tuning }, edits) : null
  if (written?.notes.length) {
    const { beats, warp } = pull(written.beats, written.tempo, edits.grid)
    const done = heard[heard.length - 1].end
    return {
      warp, from: heardAt(warp, heard[0].start), to: heardAt(warp, Math.max(done, rough.to)), done: heardAt(warp, done),
      key: transposeKey(edits.key ?? written.keys[0].key, own.semitones), tuning, tuned: !!edits.inTune,
      tempo: heard.length > 1 ? written.tempo : null, beats, beatsPerBar, own,
    }
  }
  if (kind === 'beat') return beatTraits(edits, { rough, hits }, { beatsPerBar, own })
  const { from, to, attacks, chroma } = rough
  const pitched = chroma.some((v) => v > 0)
  // The chords say more about the key than the pitch classes do by themselves.
  const strum = readStrum(rough, edits)
  const { beats, warp } = strum ? pull(strum.beats, strum.tempo, edits.grid) : { beats: [], warp: [] }
  return {
    warp, from: heardAt(warp, from), to: heardAt(warp, to),
    // A last strum lasts half a beat at least. If it is on the one, the bar it starts is part of the scrap.
    done: heardAt(warp, strum ? Math.min(to, attacks[attacks.length - 1] + 30 / strum.tempo) : to),
    key: pitched ? transposeKey(edits.key ?? (strum?.keys ?? rankChroma(chroma))[0].key, own.semitones) : null,
    tuning: rough.tuning, tuned: false, tempo: strum?.tempo ?? null, beats, beatsPerBar, own,
  }
}

/** How long the last stroke of a drum is given before it is over. */
const LAST_STROKE = 0.3

function beatTraits(edits: Edits, { rough, hits }: Pick<Listening, 'rough' | 'hits'>, rest: Pick<Traits, 'beatsPerBar' | 'own'>): Traits {
  const beat = readBeat(hits, edits)
  const { beats, warp } = beat ? pull(beat.beats, beat.tempo, edits.grid) : { beats: [], warp: [] }
  // What is written for a kit may start before the first hit in the recording, or go on after the last.
  const strokes = strokesOf('beat', edits, { hits })
  const [from, to] = strokes ? [strokes[0].at, strokes[strokes.length - 1].at + LAST_STROKE] : [Math.min(rough.from, hits[0]?.time ?? Infinity), Math.max(rough.to, (hits.at(-1)?.time ?? 0) + 0.1)]
  const last = strokes ? strokes[strokes.length - 1].at : (hits.at(-1)?.time ?? to)
  return {
    warp, from: heardAt(warp, from), to: heardAt(warp, to), done: heardAt(warp, beat ? (strokes ? last + 30 / beat.tempo : Math.min(to, last + 30 / beat.tempo)) : to),
    key: null, tuning: rough.tuning, tuned: false, tempo: beat?.tempo ?? null, beats, ...rest,
  }
}

/** A piece with everything decided. Times are in seconds of the trial. */
export interface Placed {
  piece: Piece
  /** Where its sound begins, the first time round, and ends, the last. */
  start: number
  end: number
  /** Where the start of its recording falls, each time round. The first may be before the trial begins. */
  passes: number[]
  /** How the sounds of its recording are moved, each time round, by its own settings and to follow the other's beat. */
  warps: Warp[]
  /** Whether it keeps to the beat of another. */
  follows: boolean
  /** How long one time round is, in its own beats. Null when it has no beat. */
  round: number | null
  /** The same in seconds, the first time. */
  every: number
  /** How its recording is to be played: its own settings, the fit and the nudges together. */
  shift: Shift
  /** What it sounds like then. */
  key: Key | null
  tempo: number | null
}

const SLOWEST = 0.4
const FASTEST = 2.5
/** Between pieces that are not lined up, so that they do not run into each other. */
export const BREATH = 0.25
/** For nudging by beats when nothing has a beat. */
const PLAIN_BEAT = 0.5

/** More times than anybody wants, so that a mistake cannot fill the memory. */
const MOST_TIMES = 200

/** A piece while its stack is being worked out, before it is known how often it goes round. */
interface Laid extends Settled {
  piece: Piece
  traits: Traits
  round: number | null
  /** Where its recording starts, the nth time round. */
  zero: (pass: number) => number
  /** Where a place on its page falls, going round for as long as it has to. */
  line: (tick: number) => number
  /** From the start of the recording to its first bar line, or to its sound if it has no beat, as it plays. */
  lead: number
  beat: number
  times: number
  /** How its sounds are moved to follow another's beat, on top of its own warp. Null when it goes its own way. */
  follow: ((pass: number) => Warp) | null
}

/** When a moment of it is heard, the nth time round. */
const placeOf = (l: Laid, moment: number, pass: number) => l.zero(pass) + heardAt(l.follow?.(pass) ?? [], moment) / l.shift.rate
const musicEnd = (l: Laid) => placeOf(l, l.traits.done, l.times - 1)
const startOf = (l: Laid) => placeOf(l, l.traits.from, 0)

/** `traits` goes by piece. Pieces without any, because their recording is not here, are left out. */
export function layOut(trial: Trial, traits: ReadonlyMap<Id, Traits>): Placed[] {
  const pieces = trial.pieces.filter((p) => traits.has(p.id))
  if (!pieces.length) return []
  const lead = pieces.find((p) => p.id === trial.leadId) ?? pieces[0]
  const leader = settle(lead, traits.get(lead.id)!, null)

  // Those playing on top of each other, stack by stack.
  const stacks: Piece[][] = []
  for (const p of pieces) {
    if (p.over && stacks.length) stacks[stacks.length - 1].push(p)
    else stacks.push([p])
  }
  const all: Laid[] = []
  let before: Laid[] = []
  for (const stack of stacks) {
    const now: Laid[] = []
    const over = Math.max(0, ...before.map(musicEnd))
    for (const piece of stack) {
      const t = traits.get(piece.id)!
      now.push(lay(piece, t, piece === lead ? leader : settle(piece, t, leader, besideIn(now, piece)), piece === lead, now, before, over))
    }
    // Only now is it known how long the ones that go round as needed are needed.
    const until = Math.max(-Infinity, ...now.filter((l) => l.piece.times !== AS_NEEDED).map(musicEnd))
    for (const l of now) {
      if (l.piece.times !== AS_NEEDED) continue
      const slack = Math.min(l.beat, (l.zero(1) - l.zero(0)) / 2)
      while (l.times < MOST_TIMES && l.zero(l.times) + l.lead < until - slack) l.times++
    }
    all.push(...now)
    before = now
  }

  const first = Math.min(...all.map(startOf))
  return all.map((l) => {
    const passes = Array.from({ length: l.times }, (_, i) => l.zero(i) - first)
    const { warp, beats } = l.traits
    const warps = passes.map((_, i) => {
      const onto = l.follow?.(i)
      // Both at once, from the recording as it is. Their pins are at the same sounds.
      return onto ? warpBy(beats.map((b) => ({ from: momentAt(warp, b.time), to: heardAt(onto, b.time) }))) : warp
    })
    return {
      piece: l.piece, shift: l.shift, key: l.key, tempo: l.tempo, round: l.round, every: l.zero(1) - l.zero(0), passes, warps,
      follows: !!l.follow, start: startOf(l) - first, end: placeOf(l, l.traits.to, l.times - 1) - first,
    }
  })
}

/** The one it was recorded over, if it is playing on top of that. */
const besideIn = (now: Laid[], { along }: Piece) => (along && now.find((l) => l.piece.id === along.id)) ?? null

/**
 * `now` is what it plays on top of. If that is nothing, it comes after `before`, which is over at `over`. One that `leads`
 * is fitted to nobody, so it keeps its own beat.
 */
function lay(piece: Piece, t: Traits, s: Settled, leads: boolean, now: Laid[], before: Laid[], over: number): Laid {
  const { rate } = s.shift
  // What it lines up with: the first of the stack it joins or comes after that has a beat.
  const grid = (now.length ? now : before).find((l) => l.tempo !== null)
  const beat = 60 / (grid?.tempo ?? s.tempo ?? 60 / PLAIN_BEAT)
  const head = t.from / rate
  const beside = besideIn(now, piece)
  const played = beside && placeOf(beside, heardAt(beside.traits.warp, piece.along!.at), 0) + (momentAt(t.warp, t.from) * piece.along!.shift.rate) / beside.shift.rate
  const begins = played ?? (now.length ? startOf(now[0]) : over)
  const own = s.tempo === null ? head : timeAt(t.beats, t.tempo!, 0) / rate
  const tick = piece.fit.start && grid && s.tempo !== null ? barFor(grid, head - own, now.length ? { near: begins } : { after: over - beat / 2 }) : null
  const nudge = piece.beats * beat + piece.seconds
  const start = (tick !== null ? grid!.line(tick) - own : begins + (!now.length && before.length ? BREATH : 0) - head) + nudge

  const round = s.tempo === null ? null : roundOf(t, piece)
  const every = round === null
    ? Math.max(PLAIN_BEAT / 2, (t.done - t.from) / rate + BREATH + piece.roundBeats * beat)
    : (timeAt(t.beats, t.tempo!, round * PPQ) - timeAt(t.beats, t.tempo!, 0)) / rate
  let zero = (pass: number) => start + pass * every
  let line = (at: number) => {
    const pass = piece.times === 1 || round === null ? 0 : Math.max(0, Math.floor(at / (round * PPQ)))
    return zero(pass) + timeAt(t.beats, t.tempo ?? 60 / PLAIN_BEAT, at - pass * (round ?? 0) * PPQ) / rate
  }
  let follow: Laid['follow'] = null
  if (tick !== null && round !== null) {
    // One may be counted at half the speed of the other.
    const halves = Math.log2(grid!.tempo! / s.tempo!)
    const step = 2 ** Math.round(halves)
    const agree = Math.abs(halves - Math.round(halves)) < 0.01
    if (agree && piece.fit.beat && !leads) {
      // Every sound of it goes to its place on the other's page.
      const [first] = t.beats
      line = (at) => grid!.line(tick + at * step) + nudge
      zero = (pass) => line(first.tick + pass * round * PPQ) - first.time / rate
      follow = (pass) => warpBy(t.beats.map((b) => ({ from: b.time, to: (line(b.tick + pass * round * PPQ) - zero(pass)) * rate })))
    } else if (agree && now.length) {
      // It keeps to the other's beat each time round, as that one may not be quite steady.
      zero = (pass) => grid!.line(tick + pass * round * PPQ * step) - own + nudge
    }
  }
  return { ...s, piece, traits: t, round, zero, line, lead: own, beat, times: piece.times === AS_NEEDED ? 1 : piece.times, follow }
}

/**
 * How many beats until it can start again: whole bars, as many as it has music for. One that ends on the first stroke
 * of another bar, as strumming does, starts again with that stroke.
 */
function roundOf(t: Traits, piece: Piece): number {
  const beats = (tickAt(t.beats, t.tempo!, t.done) - tickAt(t.beats, t.tempo!, t.from)) / PPQ
  return Math.max(1, Math.max(1, Math.ceil(beats / t.beatsPerBar - 0.15)) * t.beatsPerBar + piece.roundBeats)
}

type Settled = Pick<Placed, 'shift' | 'key' | 'tempo'> & { tuning: number }

/** Key and speed. `lead` is null for the piece the others follow, and `beside` is the one this was recorded over. */
function settle(piece: Piece, t: Traits, lead: Settled | null, beside: Settled | null = null): Settled {
  let semitones = 0
  let retune = 0
  if (beside && piece.fit.key) {
    // They fitted when it was played. So it goes wherever the other has gone since.
    const moved = beside.shift.semitones - piece.along!.shift.semitones
    semitones = Math.round(moved)
    retune = Math.abs(moved - semitones) < 1e-6 ? 0 : moved - semitones
    if (t.tuned) {
      // The shortest way, as here nothing depends on which note either of them calls by which name.
      const apart = (beside.tuning - t.tuning) / 100 - retune
      const way = apart - Math.round(apart)
      if (Math.abs(way) >= 0.05) retune += way
    }
  } else if (lead?.key && t.key && piece.fit.key) {
    semitones = nearestShift(t.key, lead.key)
    // Two people, or one on two days, are rarely in tune with each other.
    retune = (lead.tuning - t.tuning) / 100
    // Nobody hears a few cents, and a recording that is not shifted at all sounds better than one that is.
    if (Math.abs(retune) < 0.05) retune = 0
  }
  let rate = 1
  if (beside && piece.fit.speed) rate = beside.shift.rate / piece.along!.shift.rate
  else if (lead?.tempo && t.tempo && piece.fit.speed) rate = nearestSpeed(t.tempo * t.own.rate, lead.tempo)
  semitones += piece.semitones
  rate = Math.min(FASTEST, Math.max(SLOWEST, t.own.rate * rate * piece.speed))
  return {
    shift: { semitones: t.own.semitones + semitones + retune, rate },
    key: t.key && transposeKey(t.key, semitones),
    tempo: t.tempo && t.tempo * rate,
    tuning: t.tuning + retune * 100,
  }
}

/** The major key with the same notes, which for a minor one is its relative. */
const notesOf = ({ tonic, mode }: Key) => (mode === 'major' ? tonic : tonic + 3)

/**
 * The fewest semitones that give one key the notes of another. A minor key fits a major one when they share their notes,
 * so A minor over C major stays where it is. That also makes mistaking a key for its relative harmless.
 */
export const nearestShift = (from: Key, to: Key): number => pc(notesOf(to) - notesOf(from) + 6) - 6

/** How much faster to play so that the beats agree, counting at half or double speed if that is less of a change. */
export function nearestSpeed(from: number, to: number): number {
  const ratio = to / from
  return ratio * 2 ** -Math.round(Math.log2(ratio))
}

/**
 * The bar line of `grid` that another piece's own bar line should fall on: the first that lets its sound begin no earlier
 * than `after`, or the one that brings it closest to `near`. `lag` is how long after its bar line it first sounds. It may
 * come in before the bar or well into it.
 */
function barFor(grid: Laid, lag: number, when: { after: number } | { near: number }): number {
  const bar = grid.traits.beatsPerBar * PPQ
  const want = 'after' in when ? when.after : when.near
  // After one that goes round, bars are counted from the start of its last time round, which need not be whole bars from the
  // first: a round may have been made a beat longer or shorter.
  const base = 'after' in when && grid.round !== null ? (grid.times - 1) * grid.round * PPQ : 0
  const at = (n: number) => grid.line(base + n * bar) + lag
  let n = Math.round((want - at(0)) / (at(1) - at(0)))
  while (at(n) >= want) n--
  while (at(n) < want) n++
  if ('near' in when && want - at(n - 1) <= at(n) - want) n--
  return base + n * bar
}

export const lengthOf = (placed: Placed[]): number => Math.max(0, ...placed.map((p) => p.end))

/** The same moment of the music after a change, so that playing can go on from there. */
export function carryOn(before: Placed[], after: Placed[], at: number): number {
  for (const p of before) {
    if (at < p.start || at > p.end) continue
    const q = after.find((x) => x.piece.id === p.piece.id)
    if (!q) continue
    const head = p.start - p.passes[0]
    const pass = Math.max(0, p.passes.findLastIndex((zero) => zero + head <= at))
    const then = Math.min(pass, q.passes.length - 1)
    const moment = momentAt(p.warps[pass], (at - p.passes[pass]) * p.shift.rate)
    return Math.max(0, q.passes[then] + heardAt(q.warps[then], moment) / q.shift.rate)
  }
  return Math.min(at, lengthOf(after))
}

const FADE = 0.02

/** The stretch of a recording that is worth playing, faded at the ends. A copy: the recording is not touched. */
export function trim(samples: Float32Array, sampleRate: number, from: number, to: number): { samples: Float32Array<ArrayBuffer>; from: number } {
  const a = Math.max(0, Math.round((from - 0.05) * sampleRate))
  const out = new Float32Array(samples.subarray(a, Math.min(samples.length, Math.round((to + 0.1) * sampleRate))))
  const fade = Math.min(out.length >> 1, Math.round(FADE * sampleRate))
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade
    out[out.length - 1 - i] *= i / fade
  }
  return { samples: out, from: a / sampleRate }
}

/** Adds parts together, and turns the whole down if it would be too loud. `at` is in seconds and may be before the start. */
export function mixDown(parts: { samples: Float32Array; at: number; gain: number }[], sampleRate: number): Float32Array<ArrayBuffer> {
  const starts = parts.map((p) => Math.round(p.at * sampleRate))
  const out = new Float32Array(Math.max(0, ...parts.map((p, i) => starts[i] + p.samples.length)))
  parts.forEach(({ samples, gain }, i) => {
    if (!gain) return
    for (let k = Math.max(0, -starts[i]); k < samples.length; k++) out[starts[i] + k] += gain * samples[k]
  })
  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak
  return out
}
