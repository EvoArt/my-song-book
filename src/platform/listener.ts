/** Listening to a recording, off the main thread, once per recording. */

import { shiftOf, type Id, type ScrapKind, type Version } from '../core/model'
import { renderKit, strokesHeard } from '../core/dsp/kit'
import type { Retune } from '../core/dsp/retune'
import { toFloat } from '../core/dsp/wav'
import type { Warp } from '../core/music/grid'
import { retuneOf, strokesOf, type Listening } from '../core/transcribe'
import { traitsOf } from '../core/trial'
import { cachedListening, cacheListening, loadRecording } from './db'
import type { Layer } from './player'

export type Ask = { id: number; pcm: Int16Array<ArrayBuffer>; sampleRate: number; tune?: { pitch: Float32Array; how: Retune } }
export type Reply = { id: number; done: unknown } | { id: number; error: string }

let worker: Worker | null = null
let asked = 0
const waiting = new Map<number, { resolve: (done: unknown) => void; reject: (e: Error) => void }>()
const running = new Map<Id, Promise<Listening>>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./listen.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const w = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) w?.reject(new Error(data.error))
    else w?.resolve(data.done)
  }
  worker.onerror = (e) => {
    for (const w of waiting.values()) w.reject(new Error(e.message || 'The analysis could not be started'))
    waiting.clear()
    worker = null
  }
  return worker
}

/** Has the worker do something with a recording, whose samples are handed over to it. */
const ask = <T>(what: Omit<Ask, 'id'>) => new Promise<T>((resolve, reject) => {
  const id = asked++
  waiting.set(id, { resolve: resolve as (done: unknown) => void, reject })
  getWorker().postMessage({ ...what, id }, [what.pcm.buffer])
})

export function listenTo(id: Id): Promise<Listening> {
  let job = running.get(id)
  if (!job) {
    job = run(id).finally(() => running.delete(id))
    running.set(id, job)
  }
  return job
}

export interface Sound {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
}

/** Takes pulled into tune lately, as they are played again and again. Not many, as each is as big as a recording. */
const tuned = new Map<string, Promise<Sound>>()
const MOST_TUNED = 3

/** A recording as it is to be heard, at its own speed: as it was made, or pulled into tune. The one that is stored is not touched. */
export function soundOf(id: Id, how: Retune | null): Promise<Sound> {
  if (!how) return recordingOf(id).then(({ pcm, sampleRate }) => ({ samples: toFloat(pcm), sampleRate }))
  const key = JSON.stringify([id, how])
  const job = tuned.get(key) ?? (async () => {
    const { pitch } = await listenTo(id)
    const { pcm, sampleRate } = await recordingOf(id)
    return { samples: await ask<Sound['samples']>({ pcm, sampleRate, tune: { pitch, how } }), sampleRate }
  })()
  tuned.delete(key)
  tuned.set(key, job)
  job.catch(() => tuned.delete(key))
  if (tuned.size > MOST_TUNED) tuned.delete(tuned.keys().next().value!)
  return job
}

/**
 * A version's recording as it is to be heard, and how its sounds are moved in time. Only one pulled to the beat or into tune
 * has to be listened to first.
 */
export async function soundOfVersion(kind: ScrapKind, { recordingId, edits }: Version): Promise<Sound & { warp: Warp }> {
  const listening = edits.grid || (edits.inTune && kind === 'tune') ? await listenTo(recordingId) : null
  const sound = await soundOf(recordingId, listening && retuneOf(kind, edits, listening))
  return { ...sound, warp: listening && edits.grid ? traitsOf(kind, edits, listening).warp : [] }
}

/** A version as it is heard from a list: its recording with its settings, or a kit in place of that, if that was chosen. */
export async function layerOf(kind: ScrapKind, version: Version): Promise<Layer> {
  const { recordingId, edits } = version
  const listening = kind === 'beat' && edits.asDrums ? await listenTo(recordingId) : null
  const strokes = listening && strokesOf(kind, edits, listening)
  if (strokes) {
    const heard = strokesHeard(strokes, traitsOf(kind, edits, listening).warp, shiftOf(edits).rate).strokes
    return { samples: renderKit(heard.map((s) => ({ ...s, at: s.at - heard[0].at })), KIT_RATE), sampleRate: KIT_RATE }
  }
  return { ...(await soundOfVersion(kind, version)), shift: shiftOf(edits), voice: kind === 'tune' }
}
const KIT_RATE = 44100

async function recordingOf(id: Id) {
  const recording = await loadRecording(id)
  if (!recording) throw new Error('That recording is not on this device. If it was made on another one, it may still be on its way.')
  return recording
}

async function run(id: Id): Promise<Listening> {
  const cached = await cachedListening(id)
  if (cached) return cached
  const recording = await loadRecording(id)
  if (!recording) throw new Error('its recording is not on this device. If it was made on another one, it may still be on its way')
  const listening = await ask<Listening>({ pcm: recording.pcm, sampleRate: recording.sampleRate })
  await cacheListening(id, listening)
  return listening
}
