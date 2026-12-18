/**
 * A beat, written out from how it was tapped, beatboxed or strummed on muted strings.
 *
 * Nobody's table sounds like anybody else's, so hits are not compared with any drum. They are sorted into kinds that sound
 * alike within the one take, and the darkest kind is guessed to be the kick. The user can say otherwise.
 */

import { HIT_BANDS, type Hit } from '../dsp/hits'
import { PPQ, SIXTEENTH, type BeatMark, type Drum, type DrumChart, type DrumHit, type Edits, type HeardNote } from '../model'
import { findRhythm, rhythmOptions, tickAt, timeAt, type Rhythm } from './rhythm'

/** From the top of the page down. */
export const DRUMS: Drum[] = ['hat', 'snare', 'kick']
export const DRUM_NAMES: Record<Drum, string> = { kick: 'Kick', snare: 'Snare', hat: 'Hat' }

/** Hits of one take that sound alike. */
export interface Kind {
  /** Which hits, counted from the first in the take. */
  hits: number[]
  /** The one most like all the others, to let the user hear what kind it is. */
  typical: number
  /** Where most of its sound lies, in octaves above 1 Hz. */
  brightness: number
  /** What it stands for, or null if it is left out. */
  drum: Drum | null
}

export interface BeatReading {
  beats: BeatMark[]
  tempo: number
  /** The darkest first. */
  kinds: Kind[]
  /** In order, and from the top down where several fall together. */
  hits: DrumHit[]
  /** Where the last bar with anything in it ends. */
  end: number
}

/** Fewer than this many hits have no beat to speak of. */
const FEWEST = 3
/** More kinds than this are not looked for, but the user may ask for `MOST_KINDS`. */
const USUAL_KINDS = 3
export const MOST_KINDS = 4
/**
 * Two kinds must be this far apart, in decibels over all the bands together, and this many times as far as they are wide, both
 * taken together. One kind cut in two can pass the second, so the first does most of the work. Chosen with `npm run measure:beat`.
 */
const APART = 24
const CLEAR = 0.85
/** Above this many octaves a kind is a hiss, as of a hat, and below the other a thump. About 3.6 kHz and 350 Hz. */
const HISS = 11.8
const THUMP = 8.45

const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]))

/** Sorts them into `k` kinds, trying a few ways to begin and keeping the tidiest. No chance in it, so it always comes out the same. */
function sort(colours: number[][], k: number): { of: number[]; middles: number[][]; loose: number } {
  const bright = colours.map(brightnessOf)
  const order = colours.map((_, i) => i).sort((a, b) => bright[a] - bright[b])
  const spread = Array.from({ length: k }, (_, j) => colours[order[Math.floor(((j + 0.5) * order.length) / k)]])
  const far = [colours[order[0]]]
  while (far.length < k) {
    const gap = colours.map((c) => Math.min(...far.map((m) => distance(c, m))))
    far.push(colours[gap.indexOf(Math.max(...gap))])
  }
  const tries = [spread, far].map((start) => {
    let middles = start
    let of: number[] = []
    for (let round = 0; round < 30; round++) {
      const now = colours.map((c) => {
        const gaps = middles.map((m) => distance(c, m))
        return gaps.indexOf(Math.min(...gaps))
      })
      if (now.every((v, i) => v === of[i])) break
      of = now
      middles = middles.map((m, j) => {
        const mine = colours.filter((_, i) => of[i] === j)
        return mine.length ? m.map((_, b) => mine.reduce((sum, c) => sum + c[b], 0) / mine.length) : m
      })
    }
    return { of, middles, loose: colours.reduce((sum, c, i) => sum + distance(c, middles[of[i]]) ** 2, 0) }
  })
  return tries[0].loose <= tries[1].loose ? tries[0] : tries[1]
}

function brightnessOf(colour: number[]): number {
  const power = colour.map((db) => 10 ** (db / 10))
  return power.reduce((sum, p, b) => sum + p * HIT_BANDS[b], 0) / power.reduce((a, b) => a + b, 0)
}

/** Whether these are kinds anybody would tell apart, and not one kind cut in two. */
function distinct({ of, middles }: ReturnType<typeof sort>, colours: number[][]): boolean {
  const wide = middles.map((m, j) => {
    const mine = colours.filter((_, i) => of[i] === j)
    return { many: mine.length, width: Math.sqrt(mine.reduce((sum, c) => sum + distance(c, m) ** 2, 0) / (mine.length || 1)) }
  })
  // One odd sound in a long take is a knock or a cough.
  if (wide.some((w) => w.many < Math.max(1, colours.length * 0.04))) return false
  return middles.every((a, i) => middles.slice(0, i).every((b, j) => distance(a, b) > Math.max(APART, CLEAR * (wide[i].width + wide[j].width))))
}

/** What the kinds are, if nobody has said: the darkest a kick, unless there is only one and it is nothing like one. */
function guess(brightness: number[]): Drum[] {
  const byEar = (b: number): Drum => (b > HISS ? 'hat' : b < THUMP ? 'kick' : 'snare')
  if (brightness.length === 1) return [byEar(brightness[0])]
  return brightness.map((b, i) => (i === 0 ? 'kick' : brightness.length === 2 ? (b > HISS ? 'hat' : 'snare') : i === 1 ? 'snare' : 'hat'))
}

export function kindsOf(hits: Pick<Hit, 'colour'>[], sounds?: Edits['sounds']): Kind[] {
  if (!hits.length) return []
  const colours = hits.map((h) => h.colour)
  let sorted = sort(colours, 1)
  if (sounds) sorted = sort(colours, Math.min(hits.length, Math.max(1, sounds.length)))
  else {
    for (let k = Math.min(USUAL_KINDS, hits.length); k > 1; k--) {
      const s = sort(colours, k)
      if (distinct(s, colours)) {
        sorted = s
        break
      }
    }
  }
  const kinds = sorted.middles.flatMap((middle, j) => {
    const mine = colours.flatMap((_, i) => (sorted.of[i] === j ? [i] : []))
    if (!mine.length) return []
    const typical = mine.reduce((a, b) => (distance(colours[b], middle) < distance(colours[a], middle) ? b : a))
    return [{ hits: mine, typical, brightness: brightnessOf(middle) }]
  }).sort((a, b) => a.brightness - b.brightness)
  const drums = guess(kinds.map((k) => k.brightness))
  return kinds.map((k, i) => ({ ...k, drum: sounds && i < sounds.length ? sounds[i] : drums[i] }))
}

/** Names for as many kinds as the user says there are, to start from. */
export const soundsFor = (hits: Hit[], many: number): Drum[] => guess(kindsOf(hits, Array<null>(many).fill(null)).map((k) => k.brightness))

/**
 * How likely each drum is on each kind of place in the bar: on the one, on the beats a snare answers on, in the middle of a bar
 * of four, between the beats, and between those. What is left over is silence. Opinions, like those in `harmony.ts`.
 */
const CHANCES: Record<'one' | 'answer' | 'middle' | 'and' | 'between', Record<Drum, number>> = {
  one: { kick: 0.8, snare: 0.02, hat: 0.08 },
  answer: { kick: 0.1, snare: 0.65, hat: 0.1 },
  middle: { kick: 0.45, snare: 0.07, hat: 0.2 },
  and: { kick: 0.2, snare: 0.06, hat: 0.44 },
  between: { kick: 0.06, snare: 0.05, hat: 0.09 },
}
function placeOf(slot: number, beatsPerBar: number): keyof typeof CHANCES {
  if (slot % 4) return slot % 2 ? 'between' : 'and'
  return slot === 0 ? 'one' : beatsPerBar === 4 && slot === 8 ? 'middle' : 'answer'
}
/** What it costs, once, to say that somebody did not start on the one. */
const PICKUP = 3
const USUAL_TEMPO = 100
const TEMPO_SPREAD = 0.45
const TEMPO_WEIGHT = 0.35
const LOOSE = 0.03

/** How odd a beat would be if its first hit were `shift` beats into a bar. */
function oddness({ beats, tempo }: Rhythm, drums: Drum[], shift: number, beatsPerBar: number): number {
  const bar = beatsPerBar * 4
  const slots = beats.map((b) => (b.tick - beats[0].tick) / SIXTEENTH + shift * 4)
  const at = new Map(slots.map((s, i) => [s, drums[i]]))
  const played = new Set(drums)
  let cost = shift ? PICKUP : 0
  for (let s = slots[0]; s <= slots[slots.length - 1]; s++) {
    const chances = CHANCES[placeOf(s % bar, beatsPerBar)]
    const drum = at.get(s)
    const silent = 1 - [...played].reduce((sum, d) => sum + chances[d], 0)
    cost -= Math.log(drum ? chances[drum] : silent)
  }
  for (let i = 1; i < beats.length; i++) {
    const [gap, wanted] = [beats[i].time - beats[i - 1].time, ((slots[i] - slots[i - 1]) * 15) / tempo]
    cost += 0.5 * Math.min(9, ((gap - wanted) / (LOOSE + 0.05 * gap)) ** 2)
  }
  return cost + beats.length * TEMPO_WEIGHT * 0.5 * (Math.log(tempo / USUAL_TEMPO) / TEMPO_SPREAD) ** 2
}

/**
 * When hits come says as much for one speed as for twice that. Which drum answers which settles it, if there are several: a
 * snare mostly falls on the two and the four. With one sound only, the first is taken to be on the one, as for a strum.
 *
 * What the user calls the sounds does not count here. Or renaming one could move every bar line.
 */
function beatRhythm(hits: Hit[], edits: Edits): Pick<Rhythm, 'beats' | 'tempo'> | null {
  if (hits.length < FEWEST) return null
  const heard: HeardNote[] = hits.map(({ time }, i) => ({ start: time, end: hits[i + 1]?.time ?? time + 0.1, pitch: 0, cents: 0, level: 1 }))
  const options = rhythmOptions(edits)
  if (options.pulse) return findRhythm(heard, options)
  const { beatsPerBar, tempo, barShift = 0 } = options
  const told = tempo ? findRhythm(heard, { beatsPerBar, tempo }) : null
  const plain = findRhythm(heard, { beatsPerBar })
  let best = { rhythm: plain, shift: 0 }
  const kinds = kindsOf(hits)
  if (kinds.length > 1) {
    const drums: Drum[] = []
    for (const k of kinds) for (const i of k.hits) drums[i] = k.drum!
    const others = [0.5, 2].map((by) => plain.tempo * by).filter((t) => t > 45 && t < 210)
    const readings = [plain, ...others.map((t) => findRhythm(heard, { beatsPerBar, tempo: t }))]
    const ways = readings.flatMap((rhythm) => Array.from({ length: beatsPerBar }, (_, shift) => ({ rhythm, shift, odd: oddness(rhythm, drums, shift, beatsPerBar) })))
    best = ways.reduce((a, b) => (b.odd < a.odd ? b : a))
  }
  const rhythm = told ?? best.rhythm
  // Told another speed, the first bar line stays at the same moment, as it is only counted differently.
  const shift = Math.round(best.shift * 2 ** Math.round(Math.log2(rhythm.tempo / best.rhythm.tempo))) + barShift
  const first = rhythm.beats[0].tick - (((shift % beatsPerBar) + beatsPerBar) % beatsPerBar) * PPQ
  return { tempo: rhythm.tempo, beats: rhythm.beats.map((b) => ({ ...b, tick: b.tick - first })) }
}

const inOrder = (a: DrumHit, b: DrumHit) => a.tick - b.tick || DRUMS.indexOf(a.drum) - DRUMS.indexOf(b.drum)

/** The hits as they were played, on a beat map of them: each hit has a mark of its own there. */
function heardHits(hits: Hit[], kinds: Kind[], beats: BeatMark[]): DrumHit[] {
  return kinds.flatMap(({ hits: mine, drum }) => {
    if (!drum) return []
    // Against its own kind, as a "ts" is never as loud as a "boom".
    const loudest = Math.max(...mine.map((i) => hits[i].level))
    return mine.map((i) => ({ tick: beats[i].tick, drum, level: Math.round(100 * Math.max(0.2, hits[i].level / loudest)) / 100 }))
  }).sort(inOrder)
}

/** Where hits fall when the beat is read another way. Read slower, two may land on one place, and the louder is kept. */
export function placeHits(chart: DrumChart, { beats, tempo }: Pick<Rhythm, 'beats' | 'tempo'>): DrumHit[] {
  const out = new Map<string, DrumHit>()
  for (const h of chart.hits) {
    const tick = Math.round(tickAt(beats, tempo, timeAt(chart.beats, chart.tempo, h.tick)) / SIXTEENTH) * SIXTEENTH
    const there = out.get(`${tick} ${h.drum}`)
    if (!there || there.level < h.level) out.set(`${tick} ${h.drum}`, { ...h, tick })
  }
  return [...out.values()].sort(inOrder)
}

/** Null when there are too few hits to have a beat. */
export function readBeat(hits: Hit[], edits: Edits = {}): BeatReading | null {
  const rhythm = beatRhythm(hits, edits)
  if (!rhythm) return null
  const kinds = kindsOf(hits, edits.sounds)
  let { beats } = rhythm
  let written = edits.drums ? placeHits(edits.drums, rhythm) : heardHits(hits, kinds, beats)
  const bar = (edits.beatsPerBar ?? 4) * PPQ
  // One put in by hand before the first that was played can end up before the first bar line. The page then starts earlier.
  const early = Math.ceil(Math.max(0, -(written[0]?.tick ?? 0)) / bar) * bar
  if (early) {
    beats = beats.map((b) => ({ ...b, tick: b.tick + early }))
    written = written.map((h) => ({ ...h, tick: h.tick + early }))
  }
  const last = Math.max(beats[beats.length - 1].tick, written.at(-1)?.tick ?? 0)
  return { beats, tempo: rhythm.tempo, kinds, hits: written, end: (Math.floor(last / bar) + 1) * bar }
}

/** How hard one put in by hand is. */
const MIDDLING = 0.8

/** Puts a hit in, or takes it out if it is there. */
export function toggleHit(hits: DrumHit[], tick: number, drum: Drum): DrumHit[] {
  const i = hits.findIndex((h) => h.tick === tick && h.drum === drum)
  return i >= 0 ? hits.toSpliced(i, 1) : [...hits, { tick, drum, level: MIDDLING }].sort(inOrder)
}

/**
 * The hits of bar `from` copied into every bar after it, up to `end`, in place of what was there. The bars before are left
 * alone, so an intro stays.
 */
export function copyBar(hits: DrumHit[], from: number, beatsPerBar: number, end: number): DrumHit[] {
  const bar = beatsPerBar * PPQ
  const start = from * bar
  const mine = hits.filter((h) => h.tick >= start && h.tick < start + bar)
  const kept = hits.filter((h) => h.tick < start + bar)
  const copies = []
  for (let b = from + 1; b * bar < end; b++) copies.push(...mine.map((h) => ({ ...h, tick: h.tick + (b - from) * bar })))
  return [...kept, ...copies].sort(inOrder)
}

/**
 * Settings for other `sounds`. A beat that was changed by hand goes along: what was played and is still there becomes what it is
 * now called, and what was put in or taken out stays so.
 */
export function rename(heard: Hit[], edits: Edits, sounds: Edits['sounds']): Pick<Edits, 'sounds' | 'drums'> {
  const now = edits.drums && readBeat(heard, edits)
  if (!now) return { sounds }
  const names = (kinds: Kind[]) => {
    const of: (Drum | null)[] = []
    for (const k of kinds) for (const i of k.hits) of[i] = k.drum
    return of
  }
  const [before, after] = [names(now.kinds), names(kindsOf(heard, sounds))]
  let { hits } = now
  now.beats.forEach(({ tick }, i) => {
    const [was, is] = [before[i], after[i]]
    if (was === is) return
    const at = hits.findIndex((h) => h.tick === tick && h.drum === was)
    // One that was left out until now was never on the page to be taken off it.
    if (was && at < 0) return
    const level = was ? hits[at].level : Math.max(0.2, heard[i].level)
    if (was) hits = hits.toSpliced(at, 1)
    if (is && !hits.some((h) => h.tick === tick && h.drum === is)) hits = [...hits, { tick, drum: is, level }]
  })
  return { sounds, drums: { hits: [...hits].sort(inOrder), beats: now.beats, tempo: now.tempo } }
}
