<script lang="ts">
  import { onMount } from 'svelte'
  import type { Scrap, Song } from '../core/model'
  import { stop } from '../platform/player'
  import { isApp } from '../platform/native'
  import { giveSong } from '../platform/songfile'
  import ScrapCard from './ScrapCard.svelte'
  import { attempt, book, forgetSong, save, scrapsIn, songOf, title } from './store.svelte'
  import { tryThese } from './trial.svelte'

  let { song, onrecord }: { song: Song; onrecord: () => void } = $props()

  onMount(() => stop)

  const scraps = $derived(scrapsIn(song.id))
  /** Ideas that could be glued in: those in no song. */
  const ideas = $derived(book.scraps.filter((s) => !songOf(s)).sort((a, b) => b.updatedAt - a.updatedAt))

  const exportSong = () => attempt(() => giveSong($state.snapshot(song) as Song, $state.snapshot(scraps) as Scrap[]))

  const glue = (id: string) => attempt(async () => {
    const scrap = book.scraps.find((s) => s.id === id)
    if (!scrap) return
    scrap.songId = song.id
    await save(scrap)
  })

  const remove = () => attempt(async () => {
    if (!confirm(`Delete the song “${song.title}”? Its ideas are kept, and go back among the others.`)) return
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
    <button onclick={exportSong}>{isApp ? 'Send song' : 'Save as a file'}</button>
    <button class="quiet danger" onclick={remove}>Delete song</button>
  </footer>
</main>

<style>
  select { justify-self: start; max-width: 100%; }
</style>
