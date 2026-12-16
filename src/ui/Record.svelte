<script lang="ts">
  import { onMount } from 'svelte'
  import { toInt16 } from '../core/dsp/wav'
  import { newId, type Id } from '../core/model'
  import { saveRecording } from '../platform/db'
  import { isApp } from '../platform/native'
  import { describeFault, Recorder } from '../platform/recorder'
  import { clock } from './store.svelte'

  let { ondone }: { ondone: (recordingId: Id | null) => void } = $props()

  const BARS = 48
  let levels = $state<number[]>(new Array(BARS).fill(0))
  let seconds = $state(0)
  let problem = $state('')
  let phase = $state<'opening' | 'recording' | 'saving' | 'stopped'>('opening')
  let recorder: Recorder | null = null
  let closed = false

  onMount(() => {
    Recorder.start(
      (peak) => {
        // Log scale: a hum at arm's length is 30 dB below full scale and should still visibly move.
        levels = [...levels.slice(1), Math.max(0, Math.min(1, 1 + (20 * Math.log10(peak + 1e-5)) / 54))]
        seconds = recorder?.seconds ?? 0
      },
      () => void finish(),
    ).then(
      (r) => {
        recorder = r
        if (closed) void r.stop()
        else phase = 'recording'
      },
      (e: Error) => {
        problem = e.message
        phase = 'stopped'
      },
    )
    return () => {
      closed = true
    }
  })

  async function finish() {
    if (phase !== 'recording' || !recorder) return
    phase = 'saving'
    const take = await recorder.stop()
    if (take.fault === 'noAudio' || take.fault === 'silence') {
      problem = describeFault(take.fault)
      phase = 'stopped'
      return
    }
    try {
      const id = newId()
      const pcm = toInt16(take.samples)
      // Before anything else happens to it. See CLAUDE.md, "Save first, analyse second".
      await saveRecording({ id, createdAt: Date.now(), sampleRate: take.sampleRate, length: pcm.length, peak: take.peak, pcm })
      ondone(id)
    } catch (e) {
      problem = `The recording could not be saved: ${(e as Error).message}`
      phase = 'stopped'
    }
  }
</script>

<!-- Android silences the microphone of an app that is not on screen, and may then close it. Keep what there is. A
     laptop is different: looking at the lyrics in another tab must not end the take. -->
<svelte:document onvisibilitychange={() => { if (isApp && document.hidden) void finish() }} />

<div class="screen" role="dialog" aria-modal="true" aria-label="Recording">
  <div class="panel">
    {#if problem}
      <p class="problem" role="alert">{problem}</p>
      <button onclick={() => ondone(null)}>Close</button>
    {:else}
      <div class="display">
        <div class="readout">
          <span class="label-type"><i class:live={phase === 'recording'}></i>Recording</span>
          <time datetime={`PT${Math.floor(seconds)}S`}>{clock(seconds)}</time>
        </div>
        <div class="wave" aria-hidden="true">
          {#each levels as level, i (i)}<i style:height="{4 + level * 96}%"></i>{/each}
        </div>
      </div>
      <button class="stop" onclick={finish} disabled={phase !== 'recording'} aria-label="Stop recording"><span></span>Stop</button>
      <p class="hint">{phase === 'opening' ? 'Opening the microphone…' : phase === 'saving' ? 'Saving…' : 'Tap to stop'}</p>
    {/if}
  </div>
</div>

<style>
  .screen {
    position: fixed; inset: 0; z-index: 10; background: #211c16bf;
    display: grid; place-items: center; padding: 16px; overflow: auto;
  }
  .panel {
    width: min(100%, 470px); padding: 20px; display: grid; gap: 13px; justify-items: center;
    color: #f6ebd8; background: repeating-linear-gradient(0deg, #ffffff04 0 1px, transparent 1px 4px), #35342d;
    border: 1px solid #1c1c18; border-radius: 10px; box-shadow: 0 8px 30px #0006, inset 0 1px #ffffff38;
  }
  .panel button:focus-visible { outline-color: #f3c973; }
  .panel button:not(.stop) { color: var(--ink); }
  .problem { max-width: 32rem; text-align: center; }
  .display {
    width: 100%; padding: 12px; background: #191c16; color: #ced69d;
    border: 1px solid #11130f; border-radius: 5px; box-shadow: inset 0 1px 6px #000a, 0 1px #ffffff2a;
  }
  .readout { display: flex; gap: 8px; align-items: center; justify-content: space-between; }
  .label-type { display: flex; gap: 8px; align-items: center; }
  .label-type i { width: 7px; height: 7px; border-radius: 50%; background: #774437; }
  .label-type i.live { background: #f79072; box-shadow: 0 0 9px #f79072aa; }
  time { font: 1.6rem/1 var(--mono); }
  .wave { display: flex; align-items: center; gap: 2px; height: 79px; }
  .wave i { flex: 1; background: repeating-linear-gradient(#b8c979 0 3px, transparent 3px 5px); }
  .stop {
    width: 116px; min-height: 47px; display: flex; gap: 9px; align-items: center; justify-content: center;
    border-color: #bd7862; background: #913d2d; color: #fff4e6; box-shadow: 0 2px #1b1b17;
  }
  .stop span { width: 11px; height: 11px; background: currentColor; }
  .hint { color: #d8cbb6; font-size: 0.875rem; }
</style>
