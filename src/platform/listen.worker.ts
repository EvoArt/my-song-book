import { toFloat } from '../core/dsp/wav'
import { listen } from '../core/transcribe'

onmessage = ({ data: { id, pcm, sampleRate } }: MessageEvent<{ id: string; pcm: Int16Array; sampleRate: number }>) => {
  try {
    postMessage({ id, listening: listen(toFloat(pcm), sampleRate) })
  } catch (e) {
    postMessage({ id, error: String(e) })
  }
}
