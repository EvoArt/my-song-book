/** Listening to a recording, off the main thread, once per recording. */

import type { Id, ScrapKind, Version } from '../core/model'
import type { Warp } from '../core/music/grid'
import type { Listening } from '../core/transcribe'
import { traitsOf } from '../core/trial'
import { cachedListening, cacheListening, loadRecording } from './db'

type Reply = { id: Id; listening: Listening } | { id: Id; error: string }

let worker: Worker | null = null
const waiting = new Map<Id, { resolve: (l: Listening) => void; reject: (e: Error) => void }>()
const running = new Map<Id, Promise<Listening>>()

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('./listen.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    const w = waiting.get(data.id)
    waiting.delete(data.id)
    if ('error' in data) w?.reject(new Error(data.error))
    else w?.resolve(data.listening)
  }
  worker.onerror = (e) => {
    for (const w of waiting.values()) w.reject(new Error(e.message || 'The analysis could not be started'))
    waiting.clear()
    worker = null
  }
  return worker
}

export function listenTo(id: Id): Promise<Listening> {
  let job = running.get(id)
  if (!job) {
    job = run(id).finally(() => running.delete(id))
    running.set(id, job)
  }
  return job
}

/** How the sounds of a version are moved when it plays. Only a take pulled to the beat has to be listened to first. */
export async function warpOf(kind: ScrapKind, { recordingId, edits }: Version): Promise<Warp> {
  return edits.grid ? traitsOf(kind, edits, await listenTo(recordingId)).warp : []
}

async function run(id: Id): Promise<Listening> {
  const cached = await cachedListening(id)
  if (cached) return cached
  const recording = await loadRecording(id)
  if (!recording) throw new Error('its recording is not on this device. If it was made on another one, it may still be on its way')
  const listening = await new Promise<Listening>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    getWorker().postMessage({ id, pcm: recording.pcm, sampleRate: recording.sampleRate }, [recording.pcm.buffer])
  })
  await cacheListening(id, listening)
  return listening
}
