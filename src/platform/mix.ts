/**
 * A trial as one piece of sound.
 *
 * Shifted pieces are worked out beforehand rather than as they play. Any number can then sound at once on a phone, all of
 * them start on the sample they should, and trying a different start costs nothing, since the shifted audio is kept.
 */

import { renderKit, strokesHeard, type Stroke } from '../core/dsp/kit'
import type { Retune } from '../core/dsp/retune'
import { activeVersion, type Edits, type Id, type RecordingInfo, type Scrap, type ScrapKind, type Shift } from '../core/model'
import { cutWarp, heardAt, momentAt, type Warp } from '../core/music/grid'
import { retuneOf, strokesOf, strokesUnder, type Listening } from '../core/transcribe'
import { audible, mixTracks, type Stereo, type Track } from '../core/mixer'
import { layOut, traitsOf, trim, whole, type Placed, type Traits, type Trial } from '../core/trial'
import { listenTo, soundOf } from './listener'
import { atRate, isShifted, render } from './player'

/** How loud each recording is made before its own volume, so that a shy hum is not lost under a strum. */
const PEAK = 0.5
const MOST_GAIN = 6
/** Drums made up for a tune or a strum are kept under it. */
const UNDER = 0.6

/** Pieces as last worked out. Only those in the latest trial are kept. */
let ready = new Map<string, Promise<Part>>()

interface Part {
  samples: Float32Array<ArrayBuffer>
  /** Where in the recording it begins, in seconds. */
  from: number
}

/** A phone could not make them all at once. Going round to a beat that wanders, there may be dozens. */
const AT_ONCE = 3
let working = 0
const waiting: (() => void)[] = []

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (working >= AT_ONCE) await new Promise<void>((go) => waiting.push(go))
  else working++
  try {
    return await work()
  } finally {
    const next = waiting.shift()
    if (next) next()
    else working--
  }
}

export interface Source {
  recordingId: Id
  /** The loudest sample of the recording. */
  peak: number
  voice: boolean
  traits: Traits
  /** How it is pulled into tune, if it is. */
  retune: Retune | null
  /** What a kit plays instead of the recording, at moments of that, if it is to be heard so. */
  strokes: Stroke[] | null
  /** What a kit plays with the recording, at moments of that, if drums were made up for it. */
  under: Stroke[] | null
}

export function sourceOf(kind: ScrapKind, edits: Edits, listening: Listening, { id, peak }: Pick<RecordingInfo, 'id' | 'peak'>): Source {
  return {
    recordingId: id, peak, voice: kind === 'tune', traits: traitsOf(kind, edits, listening),
    retune: retuneOf(kind, edits, listening), strokes: strokesOf(kind, edits, listening), under: strokesUnder(kind, edits, listening),
  }
}

/** A kept trial as the bench would lay it out, ready to mix. */
export interface Laid {
  placed: Placed[]
  sources: Map<Id, Source>
  /** That of the first recording in it, as for the bench. */
  sampleRate: number
}

/**
 * Lays out a trial that is not on the bench, such as an arrangement played from a list. Each piece plays the take it names,
 * or the one in use, as on the bench. One whose scrap or sound is not here, or cannot be listened to, is left out, as there.
 */
export async function laidOut(trial: Trial, scraps: readonly Scrap[], recordings: Readonly<Record<Id, RecordingInfo>>): Promise<Laid> {
  const { pieces, leadId } = whole(trial)
  const sources = new Map<Id, Source>()
  await Promise.all(pieces.map(async (p) => {
    const scrap = scraps.find((s) => s.id === p.scrapId)
    const version = scrap && (scrap.versions.find((v) => v.id === p.versionId) ?? activeVersion(scrap))
    const info = version && recordings[version.recordingId]
    if (!scrap || !version || !info) return
    const listening = await listenTo(version.recordingId).catch(() => null)
    if (listening) sources.set(p.id, sourceOf(scrap.kind, version.edits, listening, info))
  }))
  const placed = layOut({ pieces, leadId }, new Map([...sources].map(([id, s]) => [id, s.traits])))
  if (!placed.length) throw new Error('Nothing in it can be played here. Its ideas may have been deleted, or still be on their way from another device.')
  return { placed, sources, sampleRate: recordings[sources.get(placed[0].piece.id)!.recordingId].sampleRate }
}

/**
 * `sources` goes by piece. With `keep`, what is worked out here is what is kept for next time, in place of what was. Without
 * it, as for saving a scrap to a file, what the bench has worked out is used if it can be and left alone.
 */
export async function mixTrial(placed: Placed[], sources: ReadonlyMap<Id, Source>, sampleRate: number, keep = true): Promise<Stereo> {
  const kept: typeof ready = new Map()
  const heard = audible(placed.map((p) => p.piece))
  const tracks = placed.filter((p) => heard(p.piece)).map(async (p): Promise<Track> => {
    const { recordingId, peak, voice, traits, retune, strokes, under } = sources.get(p.piece.id)!
    const mix = p.piece
    // Quick to make, and so made for wherever each stroke is to fall.
    const kit = (strokes: Stroke[], gain: number) => p.passes.map((zero, i) => {
      const { strokes: heard, before } = strokesHeard(strokes, p.warps[i], p.shift.rate)
      return { samples: renderKit(heard, sampleRate), at: zero - before, gain }
    })
    if (strokes) return { parts: kit(strokes, PEAK), drums: [], mix }
    const drums = under ? kit(under, PEAK * UNDER) : []
    const gain = Math.min(MOST_GAIN, PEAK / (peak || 1))
    const [first, last] = [momentAt(traits.warp, traits.from), momentAt(traits.warp, traits.to)]
    // Following a beat that is not steady, it is moved differently each time round. If not, one is made and used again.
    const parts = await Promise.all(p.passes.map(async (zero, i) => {
      const warp = p.warps[i].map(({ from, to }) => ({ from: round(from), to: round(to) }))
      const key = JSON.stringify([recordingId, p.shift, voice, first, last, sampleRate, warp, retune])
      const job = kept.get(key) ?? ready.get(key) ?? inTurn(async () => {
        // Once `ready` is up to date. If the trial has changed again by the time its turn comes, nobody is waiting for it.
        await null
        return !keep || ready.has(key) ? prepare(recordingId, first, last, { shift: p.shift, warp, voice, retune }, sampleRate) : { samples: new Float32Array(0), from: 0 }
      })
      kept.set(key, job)
      const { samples, from } = await job
      return { samples, at: zero + heardAt(warp, from) / p.shift.rate, gain }
    }))
    return { parts, drums, mix }
  })
  if (keep) {
    // One that fails is not kept, or it could never be tried again.
    for (const [key, job] of kept) job.catch(() => ready.delete(key))
    ready = kept
  }
  return mixTracks(await Promise.all(tracks), sampleRate)
}

/** To a tenth of a millisecond, so that two that are the same but for the arithmetic are one. */
const round = (seconds: number) => Math.round(seconds * 1e4) / 1e4

async function prepare(id: Id, first: number, last: number, { retune, ...how }: { shift: Shift; warp: Warp; voice: boolean; retune: Retune | null }, sampleRate: number): Promise<Part> {
  const r = await soundOf(id, retune)
  const { samples, from } = trim(r.samples, r.sampleRate, first, last)
  const layer = { ...how, samples, sampleRate: r.sampleRate, warp: cutWarp(how.warp, from) }
  return { samples: await atRate(isShifted(layer) ? await render(layer) : samples, r.sampleRate, sampleRate), from }
}
