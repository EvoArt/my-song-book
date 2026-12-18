<script lang="ts">
  import { PPQ, SIXTEENTH, type Drum, type DrumHit } from '../core/model'
  import { copyBar, DRUM_NAMES, DRUMS, MOST_KINDS, toggleHit, type Kind } from '../core/music/drums'

  /**
   * A beat to change by hand: a row for each drum and a box for each sixteenth, and, for one that was recorded, what each kind of
   * sound stands for. Drums made up for a tune have no kinds.
   */
  let { beat, beatsPerBar, tick, onuse, onstroke, onhear, onname, onkinds }: {
    beat: { hits: DrumHit[]; end: number; kinds?: Kind[] }
    beatsPerBar: number
    /** Where playback has got to. */
    tick: number | null
    onuse: (hits: DrumHit[]) => unknown
    /** Lets one drum be heard. */
    onstroke: (drum: Drum) => void
    /** Lets the user hear what kind `i` sounded like in the recording. */
    onhear?: (i: number) => void
    onname?: (i: number, drum: Drum | null) => unknown
    /** Sorts the sounds into this many kinds. */
    onkinds?: (many: number) => unknown
  } = $props()

  const bar = $derived(beatsPerBar * PPQ)
  const bars = $derived(beat.end / bar)
  const at = $derived(new Map(beat.hits.map((h) => [`${h.tick} ${h.drum}`, h.level])))
  const step = $derived(tick === null ? -1 : Math.floor(tick / SIXTEENTH) * SIXTEENTH)

  async function tap(place: number, drum: Drum, there: boolean) {
    await onuse(toggleHit(beat.hits, place, drum))
    if (!there) onstroke(drum)
  }
</script>

{#if beat.kinds && onhear && onname && onkinds}
{@const kinds = beat.kinds}
<div class="kinds" role="group" aria-label="What each sound is">
  <span class="small muted">What you hit</span>
  {#each kinds as kind, i (i)}
    <div>
      <button title="Hear one of them" aria-label="Hear sound {i + 1}, which you made {kind.hits.length} times" onclick={() => onhear(i)}>▶ {kind.hits.length}×</button>
      <select aria-label="Sound {i + 1} is the" value={kind.drum ?? ''} onchange={(e) => onname(i, (e.currentTarget.value || null) as Drum | null)}>
        {#each [...DRUMS].reverse() as d (d)}<option value={d}>{DRUM_NAMES[d]}</option>{/each}
        <option value="">Leave it out</option>
      </select>
    </div>
  {/each}
  <div>
    <span class="small muted">Sounds told apart</span>
    <button aria-label="Tell fewer sounds apart" disabled={kinds.length <= 1} onclick={() => onkinds(kinds.length - 1)}>−</button>
    <output aria-label="Sounds told apart">{kinds.length}</output>
    <button aria-label="Tell more sounds apart" disabled={kinds.length >= MOST_KINDS} onclick={() => onkinds(kinds.length + 1)}>+</button>
  </div>
</div>
{/if}

<ol>
  {#each { length: bars }, b (b)}
    <li aria-label="Bar {b + 1}">
      <span class="number" aria-hidden="true">{b + 1}</span>
      {#if b < bars - 1}
        <button class="copy" title="Put this bar in every bar after it" aria-label="Copy bar {b + 1} to the bars after it" onclick={() => onuse(copyBar(beat.hits, b, beatsPerBar, beat.end))}>Repeat →</button>
      {/if}
      {#each { length: beatsPerBar }, k (k)}
        <div class="beat">
          {#each DRUMS as drum (drum)}
            {#each { length: 4 }, s (s)}
              {@const place = b * bar + k * PPQ + s * SIXTEENTH}
              {@const level = at.get(`${place} ${drum}`)}
              <button
                class={drum} class:now={place === step} style:--hard={level} aria-pressed={level !== undefined}
                aria-label="{DRUM_NAMES[drum]}, bar {b + 1}, beat {k + 1}{s ? `, ${['a quarter', 'half', 'three quarters'][s - 1]} in` : ''}"
                onclick={() => tap(place, drum, level !== undefined)}
              >{level === undefined ? '' : DRUM_NAMES[drum][0]}</button>
            {/each}
          {/each}
        </div>
      {/each}
    </li>
  {/each}
</ol>

<style>
  .kinds { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; }
  .kinds div { display: flex; align-items: center; gap: 6px; }
  .kinds output { min-width: 2ch; text-align: center; font-family: var(--mono); }
  ol { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(420px, 100%), 1fr)); gap: 10px 14px; margin: 0; padding: 0; list-style: none; }
  li { position: relative; display: grid; grid-template-columns: repeat(auto-fit, minmax(max(96px, 24%), 1fr)); gap: 5px; padding: 24px 5px 5px; border: 1px solid var(--line); border-radius: 5px; background: var(--card); }
  .number { position: absolute; top: 3px; left: 6px; font: 0.6875rem/15px var(--mono); color: var(--muted); }
  .copy { position: absolute; top: 1px; right: 4px; min-height: 0; padding: 1px 6px; border: 0; background: none; font-size: 0.6875rem; color: var(--muted); }
  .copy:hover { color: var(--accent); }
  .beat { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; }
  .beat button { min-height: 30px; padding: 0; border-radius: 3px; border-color: var(--line); background: none; font-size: 0.75rem; line-height: 1; }
  .beat button:nth-child(4n + 1) { border-color: color-mix(in srgb, var(--muted) 55%, var(--line)); }
  .beat button[aria-pressed='true'] { border-color: transparent; color: var(--on-accent); background: color-mix(in srgb, var(--drum) calc(62% + 38% * var(--hard)), var(--card)); }
  .kick { --drum: #7d2f1c; }
  .snare { --drum: #3f5a4a; }
  .hat { --drum: #6b5524; }
  .beat button.now { box-shadow: 0 0 0 2px var(--accent); }
  /* Two beats to a line, so that a finger can find the right box. */
  @media (max-width: 480px) {
    li { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .beat button { min-height: 36px; }
  }
</style>
