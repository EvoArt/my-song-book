/**
 * For Playwright's `addInitScript`: a microphone that hears what the page plays, exactly `late` seconds later, as a real one
 * does with an earpiece held against it. It stays within one audio context. Sent from one context to another as a stream, the
 * sound came between 10 and 30 ms earlier or later from one take to the next, which is Edge's doing and hid the app's own error.
 */
export function loopback({ late }) {
  const connect = AudioNode.prototype.connect
  const earOf = (context) => {
    if (!context.ear) {
      context.ear = new DelayNode(context, { maxDelayTime: 2, delayTime: late })
      // It never falls quite silent, as no real one does.
      const hiss = new AudioBufferSourceNode(context, { buffer: context.createBuffer(1, context.sampleRate, context.sampleRate), loop: true })
      hiss.buffer.getChannelData(0).forEach((_, i, all) => (all[i] = 0.0004 * (Math.random() - 0.5)))
      connect.call(hiss, context.ear)
      hiss.start()
    }
    return context.ear
  }
  navigator.mediaDevices.getUserMedia = async () => new AudioContext().createMediaStreamDestination().stream
  AudioContext.prototype.createMediaStreamSource = function () {
    return earOf(this)
  }
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to === this.context.destination && this.context instanceof AudioContext) connect.call(this, earOf(this.context))
    return connect.call(this, to, ...rest)
  }
}
