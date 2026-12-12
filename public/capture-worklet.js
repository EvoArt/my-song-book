// Runs on the audio thread. Batches the microphone into chunks and posts them; nothing else belongs here.
const CHUNK = 2048

class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk = new Float32Array(CHUNK)
    this.filled = 0
    this.port.onmessage = () => {
      this.port.postMessage({ samples: this.chunk.slice(0, this.filled), last: true })
      this.filled = 0
    }
  }

  process([input]) {
    if (!input.length) return true
    const frames = input[0].length
    for (let i = 0; i < frames; i++) {
      // An interface may put the guitar on either channel, so all of them are folded together.
      let sum = 0
      for (const channel of input) sum += channel[i]
      this.chunk[this.filled++] = sum / input.length
      if (this.filled === CHUNK) {
        this.port.postMessage({ samples: this.chunk }, [this.chunk.buffer])
        this.chunk = new Float32Array(CHUNK)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('capture', Capture)
