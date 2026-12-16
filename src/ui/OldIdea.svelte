<script lang="ts">
  import { bornAt, type Scrap } from '../core/model'
  import { ago, anyOther, sameDay } from '../core/recall'
  import { digOut, putAway, recall } from './recall.svelte'
  import { hearScrap, heard, songOf, title } from './store.svelte'
  import { tryThese } from './trial.svelte'

  /** `scraps`: those that can be played here. */
  let { scrap, scraps, onplay }: { scrap: Scrap; scraps: Scrap[]; onplay: () => void } = $props()

  const song = $derived(songOf(scrap))
  const playing = $derived(heard.id === scrap.id)

  const history = $derived.by(() => {
    const [now, born, touched] = [Date.now(), bornAt(scrap), recall.up?.touched ?? scrap.updatedAt]
    const recorded = `Recorded ${ago(born, now)}`
    if (!sameDay(born, touched)) return `${recorded}, last looked at ${ago(touched, now)}`
    return sameDay(born, now) ? recorded : `${recorded}, and not looked at since`
  })

  function another() {
    if (playing) void hearScrap(scrap)
    digOut(scraps)
  }

  function tryIt() {
    const other = anyOther(scraps, [scrap])
    if (!other) return
    tryThese([scrap, other])
    location.hash = '#/try'
  }
</script>

<section class="paper-scrap" aria-labelledby="old-heading">
  <div class="row top">
    <h2 id="old-heading" class="label-type grow">Remember this one?</h2>
    <button class="quiet away" aria-label="Put it away" title="Not today" onclick={putAway}>×</button>
  </div>
  <a class="name" href="#/scrap/{scrap.id}">{title(scrap)}</a>
  {#if scrap.words.trim()}<p class="words">{scrap.words}</p>{/if}
  <p class="small">{scrap.loose ? 'Not filed yet. ' : song ? `In ${song.title}. ` : ''}{history}.</p>
  <div class="row">
    <button class="primary" onclick={onplay}>{playing ? 'Stop it' : 'Play it'}</button>
    {#if anyOther(scraps, [scrap])}<button onclick={tryIt} title="Put it beside any other idea, and hear what happens">Try it with something</button>{/if}
    {#if scraps.length > 1}<button onclick={another}>Another</button>{/if}
  </div>
</section>

<style>
  .paper-scrap { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; margin: 8px 3px 0; }
  .label-type { color: #704a30; }
  .top { flex-wrap: nowrap; }
  .away { min-height: 40px; min-width: 40px; margin: -14px -10px -8px 0; color: inherit; font-size: 1.2rem; }
  .name { justify-self: start; color: inherit; font: 600 1.35rem/1.2 var(--serif); overflow-wrap: anywhere; }
  .words {
    line-height: 28px; font-family: var(--hand); white-space: pre-wrap; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden;
  }
</style>
