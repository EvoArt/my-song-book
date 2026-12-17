/**
 * Recording along with something: a click, or scraps that are there already.
 *
 * What is in the headphones is made beforehand as one sound, with a bar counted in. The take is everything the microphone
 * heard from before the first click. Once it is known how late sound comes back through this device, each moment of the take
 * belongs to a moment of what was playing. That gives the take its beat, and its place over the others, without any guessing.
 */

import { edges } from './dsp/strum'
import { PPQ, type BeatMark, type Pulse } from './model'
import { heardAt, momentAt } from './music/grid'
import { timeAt } from './music/rhythm'
import { AS_NEEDED, BREATH, lengthOf, type Piece, type Placed, type Traits, type Trial } from './trial'

export interface Click {
  /** Seconds. */
  at: number
  /** The first of a bar. */
  accent: boolean
}

/** What is in the headphones. */
export interface Backing {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
  /** It starts again when it ends, for as long as it is needed. */
  loop: boolean
  /** The clicks that count in, from the start of the sound, and where the music begins. */
  clicks: Click[]
  one: number
}

/** Short, so that one that gets into the microphone is easily told from music, and high, so that small earpieces play it. */
const CLICK_SECONDS = 0.03
const CLICK_HZ = 2000
const CLICK_FADE = 0.006

/** One click: `phase` is a quarter turn for the second half of what it takes to find one, whatever a speaker did to it. */
function clickSound(sampleRate: number, hz = CLICK_HZ, phase = 0): Float32Array {
  return Float32Array.from({ length: Math.round(CLICK_SECONDS * sampleRate) }, (_, i) => {
    const t = i / sampleRate
    return Math.sin(2 * Math.PI * hz * t + phase) * Math.exp(-t / CLICK_FADE)
  })
}

export function renderClicks(clicks: Click[], seconds: number, sampleRate: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.round(seconds * sampleRate))
  const [plain, accent] = [clickSound(sampleRate), clickSound(sampleRate, CLICK_HZ * 1.5)]
  for (const c of clicks) {
    const from = Math.round(c.at * sampleRate)
    const [sound, gain] = c.accent ? [accent, 0.7] : [plain, 0.45]
    for (let i = 0; i < sound.length && from + i < out.length; i++) if (from + i >= 0) out[from + i] += gain * sound[i]
  }
  return out
}

/** A bar of clicks. Going round it clicks all the way; once, it only counts in. */
export function clickBacking(tempo: number, beatsPerBar: number, through: boolean, sampleRate: number): Backing {
  const beat = 60 / tempo
  const clicks = Array.from({ length: beatsPerBar }, (_, i) => ({ at: i * beat, accent: i === 0 }))
  const one = beatsPerBar * beat
  return { samples: renderClicks(clicks, one, sampleRate), sampleRate, loop: through, clicks, one }
}

/** The beat of a click, in a take that begins `zero` seconds after the click's first bar line. */
export const clickPulse = (tempo: number, beatsPerBar: number, zero: number): Pulse => ({ beats: [{ time: round(-zero), tick: 0 }], tempo, beatsPerBar })

/** For counting in where nothing has a beat. */
const COUNT = 0.6

/** A bar of clicks before a trial begins, in seconds of the trial, so all before 0. Longer if it begins with an upbeat. */
export function countIn(placed: Placed[], traits: ReadonlyMap<string, Traits>): Click[] {
  const host = placed.filter((p) => p.tempo !== null).sort((a, b) => a.start - b.start)[0]
  if (!host) return [4, 3, 2, 1].map((n) => ({ at: -n * COUNT, accent: n === 4 }))
  const { beatsPerBar } = traits.get(host.piece.id)!
  const time = timeline(host, traits.get(host.piece.id)!)
  let beat = Math.ceil((placeAt(host, traits.get(host.piece.id)!, 0)) / PPQ) + 2
  // A click on the first note would be in its way.
  while (time(beat) > -0.1 * (60 / host.tempo!)) beat--
  const clicks: Click[] = []
  for (; ; beat--) {
    const accent = ((beat % beatsPerBar) + beatsPerBar) % beatsPerBar === 0
    clicks.unshift({ at: time(beat), accent })
    if (accent && clicks.length >= beatsPerBar) return clicks
  }
}

/** When a beat of a piece's page is heard in the trial, the first time round. */
const timeline = (p: Placed, t: Traits) => (beat: number) => p.passes[0] + heardAt(p.warps[0], momentAt(t.warp, timeAt(t.beats, t.tempo!, beat * PPQ))) / p.shift.rate

/** Roughly where on its page a piece is at a time in the trial. */
function placeAt(p: Placed, t: Traits, time: number): number {
  const at = timeline(p, t)
  return ((time - at(0)) / (at(1) - at(0))) * PPQ
}

/** A trial with its count. */
export function trialBacking(mix: Float32Array, sampleRate: number, clicks: Click[]): Backing {
  // From a whole sample, so that the mix stays exactly where it is said to be.
  const one = Math.ceil(-clicks[0].at * sampleRate) / sampleRate
  const before = clicks.map((c) => ({ ...c, at: c.at + one }))
  const samples = new Float32Array(Math.round(one * sampleRate) + mix.length)
  samples.set(renderClicks(before, one, sampleRate))
  samples.set(mix, Math.round(one * sampleRate))
  return { samples, sampleRate, loop: false, clicks: before, one }
}

/** Quieter than this, against the take itself, is only the room. */
const ROOM = 0.05
/** Nobody is late or early for the one by more than this much of a beat. */
const EARLY = 0.3

/**
 * How many samples of a take to leave out before it is stored: those before the one, if there was nothing in them except
 * clicks that got into the microphone. Anything played between the clicks may be an upbeat, and then all of it is kept.
 * `clicks` and `one` are in seconds of the take.
 */
export function beforeTheOne(samples: Float32Array, sampleRate: number, clicks: Click[], one: number): number {
  const loudest = (from: number, to: number) => {
    let most = 0
    for (let i = Math.max(0, Math.round(from * sampleRate)); i < Math.min(samples.length, to * sampleRate); i++) most = Math.max(most, Math.abs(samples[i]))
    return most
  }
  const beat = one - (clicks.at(-1)?.at ?? one)
  const cut = one - EARLY * beat
  if (!clicks.length || cut <= 0) return 0
  const music = loudest(cut, Infinity)
  if (!music) return 0
  const gaps = clicks.map((c, i) => [c.at + 0.4 * beat, (clicks[i + 1]?.at ?? Infinity) - 0.05])
  if (gaps.some(([from, to]) => loudest(from, Math.min(to, cut)) > ROOM * music)) return 0
  return Math.round(cut * sampleRate)
}

/** Where the sound in a take starts and stops, in seconds of the take. */
export const soundIn = (samples: Float32Array, sampleRate: number): { from: number; to: number } => {
  const [from, to] = edges(samples, sampleRate)
  return { from, to }
}

/** How far into a stack a take may begin before it and still belong to it. An upbeat, or an eager start. */
const EAGER = 0.6

/**
 * Those that were playing together when a take was played, and whether the take was over before the next ones came in. A take
 * that was not belongs with the last of them all, as it would push the next ones back. `slack` is how much may hang over.
 */
function company(placed: Placed[], from: number, to: number, slack: number): { stack: Placed[]; within: boolean } {
  const stacks: Placed[][] = []
  for (const p of placed) {
    if (p.piece.over && stacks.length) stacks[stacks.length - 1].push(p)
    else stacks.push([p])
  }
  const starts = stacks.map((s) => Math.min(...s.map((p) => p.start)))
  const at = Math.max(0, starts.findLastIndex((s) => s <= from + EAGER))
  const within = at === stacks.length - 1 || to <= starts[at + 1] + slack
  return { stack: within ? stacks[at] : stacks[stacks.length - 1], within }
}

const round = (seconds: number) => Math.round(seconds * 1e4) / 1e4

/**
 * The beat of what a take was played over, in seconds of the take, or null if that had none, or several. The take begins at
 * `zero` in the trial, and has its sound between `from` and `to`, from its own start.
 */
export function pulseUnder(placed: Placed[], traits: ReadonlyMap<string, Traits>, zero: number, { from, to }: { from: number; to: number }): Pulse | null {
  const { stack, within } = company(placed, zero + from, zero + to, EAGER)
  const p = stack.find((x) => x.tempo !== null)
  if (!within || !p) return null
  const t = traits.get(p.piece.id)!
  const marks: BeatMark[] = []
  p.passes.forEach((start, pass) => {
    for (const b of t.beats) {
      const time = round(start + heardAt(p.warps[pass], momentAt(t.warp, b.time)) / p.shift.rate - zero)
      const tick = b.tick + pass * (p.round ?? 0) * PPQ
      const last = marks.at(-1)
      // One for each beat is plenty, and evens out the strokes between them.
      if (!last || (tick - last.tick >= PPQ && time > last.time + 0.1)) marks.push({ time, tick })
    }
  })
  // Only those around the take, as this is stored with it.
  const first = Math.max(0, marks.findLastIndex((m) => m.time <= from))
  const after = marks.findIndex((m) => m.time >= to)
  return { beats: marks.slice(first, after < 0 ? undefined : after + 1), tempo: p.tempo!, beatsPerBar: t.beatsPerBar }
}

/**
 * The trial with a take in it, just where it was played. `piece` is the new one, without its place. With `jam`, the only
 * other piece was going round until the player stopped: rounds before the take came in are left out, and it goes on doing so
 * for as long as the take needs.
 */
export function joinIn(trial: Trial, placed: Placed[], piece: Piece, zero: number, { from, to }: { from: number; to: number }, jam = false): Trial {
  const { stack } = company(placed, zero + from, zero + to, -BREATH)
  const host = stack[0]
  if (jam) zero -= Math.max(0, Math.floor((zero + from - host.start + EAGER) / host.every)) * host.every
  const along = { id: host.piece.id, at: momentAt(host.warps[0], (zero - host.passes[0]) * host.shift.rate), shift: host.shift }
  const pieces = trial.pieces.map((p) => (jam && p.id === host.piece.id ? { ...p, times: AS_NEEDED } : p))
  const after = pieces.findIndex((p) => p.id === stack[stack.length - 1].piece.id) + 1
  // Key and speed are right as they are, and from now on go with the other's. Nothing is moved onto a beat unasked.
  pieces.splice(after, 0, { ...piece, over: true, along, fit: { key: true, speed: true, start: false, beat: false } })
  return { ...trial, pieces }
}

/** As long as anybody plays over one thing, and no more than a phone can hold. */
const JAM_SECONDS = 180
/** How often a scrap goes round, to be played over until the player stops. */
export const roundsToJam = (placed: Placed[]): number => Math.max(1, Math.ceil((JAM_SECONDS - lengthOf(placed)) / placed[0].every) + 1)

/** For measuring how late sound comes back: far enough apart that no device is late by a whole one. */
const APART = 0.7
const LATEST = 0.6
export const lagBacking = (sampleRate: number): Backing => {
  const clicks = Array.from({ length: 8 }, (_, i) => ({ at: 0.3 + i * APART, accent: false }))
  return { samples: renderClicks(clicks, 0.3 + 8 * APART, sampleRate), sampleRate, loop: false, clicks, one: 0.3 + 8 * APART }
}

/** Between one click and the next a buffer may slip, by 10 ms as a rule, and the device is then that much later from there on. */
const SLIP = 0.015

/**
 * How late the clicks are in a recording of them, in seconds, or null if they cannot be made out. `at` is when each would be
 * in it if sound took no time.
 */
export function measureLag(samples: Float32Array, sampleRate: number, at: number[]): number | null {
  const [a, b] = [clickSound(sampleRate), clickSound(sampleRate, CLICK_HZ, Math.PI / 2)]
  const step = Math.max(1, Math.round(sampleRate / 4000))
  const lags = at.flatMap((t) => {
    const start = Math.round(t * sampleRate)
    let [best, most] = [0, 0]
    for (let late = 0; late < LATEST * sampleRate; late += step) {
      let [x, y] = [0, 0]
      for (let i = 0, s = start + late; i < a.length; i++, s++) {
        const v = samples[s] ?? 0
        x += v * a[i]
        y += v * b[i]
      }
      const size = Math.hypot(x, y)
      if (size > most) [best, most] = [late / sampleRate, size]
    }
    return most ? [best] : []
  }).sort((x, y) => x - y)
  // Each click has been looked for by itself. If most do not say much the same, it was only noise.
  const middle = lags[lags.length >> 1]
  return lags.filter((x) => Math.abs(x - middle) <= SLIP).length >= 0.75 * at.length ? middle : null
}
