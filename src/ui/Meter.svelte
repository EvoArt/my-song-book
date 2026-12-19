<script lang="ts">
  import { untrack } from 'svelte'
  import { decibels, levelAt, type Meter } from '../core/mixer'

  /**
   * How loud the mix is as it plays, side by side, read from the very samples that are playing. `at` is where it is, in seconds
   * of the mix; `playing` says whether it is.
   */
  let { meter, at, playing, turnedDown = 1 }: { meter: Meter; at: number; playing: boolean; turnedDown?: number } = $props()

  const FLOOR = -48
  /** How fast the mark of the loudest falls back, in dB a second. */
  const FALL = 18
  const TICKS = [-36, -24, -12, -6, 0]

  const stereo = $derived(meter.left !== meter.right)
  const now = $derived(playing ? levelAt(meter, at).map((v) => decibels(v, FLOOR)) : [FLOOR, FLOOR])
  let held = $state([FLOOR, FLOOR])
  let then = 0
  $effect(() => {
    const levels = now
    if (!playing) {
      then = 0
      held = [FLOOR, FLOOR]
      return
    }
    const time = performance.now()
    const fell = then ? ((time - then) / 1000) * FALL : 0
    then = time
    held = untrack(() => held).map((h, i) => Math.max(levels[i], h - fell))
  })
  const across = (db: number) => `${((Math.max(FLOOR, db) - FLOOR) / -FLOOR) * 100}%`
  const down = $derived(Math.round(-decibels(turnedDown)))
</script>

<div class="meter">
  <div class="bars" aria-hidden="true">
    {#each stereo ? ['L', 'R'] : [''] as side, i (side)}
      <div class="bar">
        {#if stereo}<span class="side">{side}</span>{/if}
        <div class="track">
          <span class="fill" data-db={Math.round(now[i])} style:clip-path="inset(0 calc(100% - {across(now[i])}) 0 0)"></span>
          {#if held[i] > FLOOR}<span class="held" style:left={across(held[i])}></span>{/if}
          {#each TICKS as t (t)}<i style:left={across(t)}></i>{/each}
        </div>
      </div>
    {/each}
  </div>
  <p class="small muted">
    Loudest {String(Math.round(decibels(meter.peak, FLOOR))).replace('-', '−')} dB{#if down > 0}. All of it turned down {down} dB, as it would have been too loud together{/if}
  </p>
</div>

<style>
  .meter { display: grid; gap: 4px; }
  .bars { display: grid; gap: 3px; }
  .bar { display: flex; align-items: center; gap: 6px; }
  .side { width: 0.8rem; color: var(--muted); font: 0.65rem/1 var(--mono); }
  .track { position: relative; flex: 1; height: 7px; border-radius: 2px; background: var(--bg); overflow: hidden; }
  .fill {
    position: absolute; inset: 0;
    background: linear-gradient(to right, var(--accent) 0 75%, #d9a03b 87.5%, var(--rec) 97%);
  }
  .held { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--ink); }
  i { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--card); opacity: 0.7; }
  p { margin: 0; }
</style>
