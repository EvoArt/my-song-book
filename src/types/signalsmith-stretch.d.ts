declare module 'signalsmith-stretch' {
  /** The parts of the node this app uses. See the package's README for the rest. */
  export interface StretchNode extends AudioWorkletNode {
    addBuffers(buffers: Float32Array[]): Promise<number>
    dropBuffers(): Promise<{ start: number; end: number }>
    schedule(change: {
      /** Not in its README. Changes from this time on are forgotten, and any before it but the last. `NaN` forgets none. */
      outputTime?: number
      output?: number
      active?: boolean
      input?: number
      rate?: number
      semitones?: number
      formantCompensation?: boolean
    }): Promise<unknown>
    stop(when?: number): Promise<unknown>
    latency(): Promise<number>
  }
  interface Create {
    (context: BaseAudioContext, options?: AudioWorkletNodeOptions): Promise<StretchNode>
    /** Where the worklet loads its code from. Without it the code goes in a blob URL. */
    moduleUrl?: string
  }
  const SignalsmithStretch: Create
  export default SignalsmithStretch
}
