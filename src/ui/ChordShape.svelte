<script lang="ts">
  import type { Shape } from '../core/music/shapes'

  /** A chord box: strings down, frets across, the nut or the capo at the top. */
  let { shape }: { shape: Shape } = $props()

  const FRETS = 4
  const pressed = $derived(shape.frets.filter((f): f is number => !!f))
  /** The fret at the top of the box: the first, unless the shape is out of sight from there. */
  const top = $derived(Math.max(...pressed) <= FRETS ? 1 : Math.min(...pressed))
  const x = (string: number) => 16 + string * 9
  const y = (fret: number) => 15 + (fret - top + 0.5) * 12
  const under = $derived(shape.frets.flatMap((f, i) => (f !== null && f === shape.barre ? [i] : [])))
</script>

<svg viewBox="0 0 70 68" width="70" height="68" aria-hidden="true">
  {#each { length: FRETS + 1 }, i}
    <line x1={x(0)} x2={x(5)} y1={15 + i * 12} y2={15 + i * 12} stroke-width={i === 0 && top === 1 ? 3 : 1} />
  {/each}
  {#each shape.frets as f, i}
    <line x1={x(i)} x2={x(i)} y1="15" y2={15 + FRETS * 12} />
    {#if f === null}
      <path d="M{x(i) - 2.5} 5l5 5m0-5l-5 5" />
    {:else if f === 0}
      <circle class="open" cx={x(i)} cy="7.5" r="2.7" />
    {:else}
      <circle cx={x(i)} cy={y(f)} r="3.8" />
    {/if}
  {/each}
  {#if shape.barre !== null}
    <line class="barre" x1={x(under[0])} x2={x(under.at(-1)!)} y1={y(shape.barre)} y2={y(shape.barre)} />
  {/if}
  {#if top > 1}<text x="9" y={y(top) + 3.5} text-anchor="end">{top}</text>{/if}
</svg>

<style>
  svg { display: block; }
  line, path, .open { stroke: currentColor; fill: none; }
  circle { fill: currentColor; }
  .barre { stroke-width: 7.6; stroke-linecap: round; }
  text { font: 600 10px var(--mono); fill: currentColor; }
</style>
