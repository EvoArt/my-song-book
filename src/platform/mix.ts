/**
 * A trial as one piece of sound.
 *
 * Shifted pieces are worked out beforehand rather than as they play. Any number can then sound at once on a phone, all of
 * them start on the sample they should, and trying a different start costs nothing, since the shifted audio is kept.
 */

import { toFloat } from '../core/dsp/wav'
import type { Id } from '../core/model'
import { mixDown, trim, type Placed, type Traits } from '../core/trial'
import { loadRecording } from './db'
import { atRate, isShifted, render } from './player'

/** How loud each recording is made before its own volume, so that a shy hum is not lost under a strum. */
const PEAK = 0.5
const MOST_GAIN = 6

/** Pieces as last worked out. Only those in the latest trial are kept. */
let ready = new Map<string, Promise<Part>>()

interface Part {
  samples: Float32Array<ArrayBuffer>
  /** Seconds into the recording where it begins. */
  from: number
}

export interface Source {
  recordingId: Id
  /** The loudest sample of the recording. */
  peak: number
  voice: boolean
  traits: Traits
}

/** `sources` goes by piece. */
export async function mixTrial(placed: Placed[], sources: ReadonlyMap<Id, Source>, sampleRate: number): Promise<Float32Array<ArrayBuffer>> {
  const kept: typeof ready = new Map()
  const parts = placed.filter((p) => p.piece.volume > 0).map(async (p) => {
    const { recordingId, peak, voice, traits } = sources.get(p.piece.id)!
    const key = [recordingId, p.shift.semitones, p.shift.rate, voice, traits.from, traits.to, sampleRate].join()
    const job = kept.get(key) ?? ready.get(key) ?? prepare(recordingId, traits, p, voice, sampleRate)
    kept.set(key, job)
    const { samples, from } = await job
    const gain = p.piece.volume * Math.min(MOST_GAIN, PEAK / (peak || 1))
    return p.passes.map((zero) => ({ samples, at: zero + from / p.shift.rate, gain }))
  })
  // One that fails is not kept, or it could never be tried again.
  for (const [key, job] of kept) job.catch(() => ready.delete(key))
  ready = kept
  return mixDown((await Promise.all(parts)).flat(), sampleRate)
}

async function prepare(id: Id, traits: Traits, { shift }: Placed, voice: boolean, sampleRate: number): Promise<Part> {
  const r = await loadRecording(id)
  if (!r) throw new Error('A recording is not on this device. If it was made on another one, it may still be on its way.')
  const { samples, from } = trim(toFloat(r.pcm), r.sampleRate, traits.from, traits.to)
  const shifted = isShifted(shift) ? await render({ samples, sampleRate: r.sampleRate, shift, voice }) : samples
  return { samples: await atRate(shifted, r.sampleRate, sampleRate), from }
}
