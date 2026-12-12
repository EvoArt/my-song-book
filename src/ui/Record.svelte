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
  {#if problem}
    <p class="problem" role="alert">{problem}</p>
    <button class="primary" onclick={() => ondone(null)}>Close</button>
  {:else}
    <p class="time">{clock(seconds)}</p>
    <div class="wave" aria-hidden="true">
      {#each levels as level, i (i)}<i style:height="{4 + level * 96}%"></i>{/each}
    </div>
    <button class="stop" onclick={finish} disabled={phase !== 'recording'} aria-label="Stop recording"><span></span></button>
    <p class="muted">{phase === 'opening' ? 'Opening the microphone…' : phase === 'saving' ? 'Saving…' : 'Tap to stop'}</p>
  {/if}
</div>

<style>
  .screen {
    position: fixed; inset: 0; z-index: 10; background: var(--bg);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 28px; padding: 24px;
  }
  .problem { max-width: 32rem; text-align: center; }
  .time { font-size: 3rem; font-variant-numeric: tabular-nums; }
  .wave { display: flex; align-items: center; gap: 3px; width: min(100%, 420px); height: 110px; }
  .wave i { flex: 1; border-radius: 3px; background: var(--rec); }
  .stop {
    width: 104px; height: 104px; border-radius: 50%; border: 5px solid var(--rec); background: none;
    display: grid; place-items: center;
  }
  .stop span { width: 38px; height: 38px; border-radius: 8px; background: var(--rec); }
</style>
