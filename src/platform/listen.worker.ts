import { correction, retune } from '../core/dsp/retune'
import { toFloat } from '../core/dsp/wav'
import { listen } from '../core/transcribe'
import type { Ask, Reply } from './listener'

const reply = (message: Reply, over: Transferable[] = []) => postMessage(message, { transfer: over })

onmessage = ({ data: { id, pcm, sampleRate, tune } }: MessageEvent<Ask>) => {
  try {
    const samples = toFloat(pcm)
    if (!tune) return reply({ id, done: listen(samples, sampleRate) })
    const done = retune(samples, sampleRate, tune.pitch, correction(tune.pitch, tune.how))
    reply({ id, done }, [done.buffer])
  } catch (e) {
    reply({ id, error: String(e) })
  }
}
