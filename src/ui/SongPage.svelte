<script lang="ts">
  import { onMount } from 'svelte'
  import type { Scrap, Song } from '../core/model'
  import { stop } from '../platform/player'
  import { isApp } from '../platform/native'
  import { giveSong } from '../platform/songfile'
  import type { Arrangement } from '../core/arrangement'
  import Arrangements from './Arrangements.svelte'
  import ScrapCard from './ScrapCard.svelte'
  import { arrangementsIn, attempt, book, forgetSong, save, scrapsIn, songOf, title } from './store.svelte'
  import { tryThese } from './trial.svelte'

  let { song, onrecord, onalong }: { song: Song; onrecord: () => void; onalong: () => void } = $props()

  onMount(() => stop)

  const scraps = $derived(scrapsIn(song.id))
  /** Ideas that could be glued in: those in no song. */
  const ideas = $derived(book.scraps.filter((s) => !songOf(s)).sort((a, b) => b.updatedAt - a.updatedAt))

  const arrangements = $derived(arrangementsIn(song.id))

  const exportSong = () => attempt(() => {
    // An arrangement may use scraps from elsewhere, and is no good without them.
    const used = new Set(arrangements.flatMap((a) => a.layout.pieces.map((p) => p.scrapId)))
    const going = book.scraps.filter((s) => s.songId === song.id || used.has(s.id))
    return giveSong($state.snapshot(song) as Song, $state.snapshot(going) as Scrap[], $state.snapshot(arrangements) as Arrangement[])
  })

  const glue = (id: string) => attempt(async () => {
    const scrap = book.scraps.find((s) => s.id === id)
    if (!scrap) return
    scrap.songId = song.id
    await save(scrap)
  })

  const remove = () => attempt(async () => {
    if (!confirm(`Delete the song “${song.title}”? Its ideas${arrangements.length ? ' and arrangements' : ''} are kept, and go back among the others.`)) return
    await forgetSong(song)
    location.hash = ''
  })
</script>

<main class="detail-page">
  <header class="row detail-header">
    <a class="detail-back" href="#/" aria-label="All ideas">←</a>
    <input class="detail-title grow" aria-label="Song title" bind:value={song.title} onchange={() => attempt(() => save(song))} />
    <button class="detail-rec" onclick={onrecord}><span class="record-dot"></span>Record</button>
  </header>

  {#if arrangements.length}
    <section aria-label="Arrangements">
      <h2>Arrangements</h2>
      <Arrangements list={arrangements} />
    </section>
  {/if}

  {#each scraps as scrap (scrap.id)}
    <ScrapCard {scrap} linked />
  {:else}
    <p class="muted">This song is empty. Record something into it, or glue in an idea.</p>
  {/each}

  {#if ideas.length}
    <select aria-label="Glue in an idea" value="" onchange={(e) => glue(e.currentTarget.value)}>
      <option value="">Glue in an idea…</option>
      {#each ideas as s (s.id)}<option value={s.id}>{title(s)}</option>{/each}
    </select>
  {/if}

  <footer class="row">
    {#if scraps.length > 1}<button onclick={() => { tryThese(scraps); location.hash = '#/try' }}>Try them together</button>{/if}
    <button onclick={onalong} title="Record to a click, or over an idea">Play along</button>
    <button onclick={exportSong}>{isApp ? 'Send song' : 'Save as a file'}</button>
    <button class="quiet danger" onclick={remove}>Delete song</button>
  </footer>
</main>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 11px; }
  select { justify-self: start; max-width: 100%; }
</style>
