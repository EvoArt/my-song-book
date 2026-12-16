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

<main>
  <header class="row">
    <a class="back" href="#/" aria-label="All ideas">←</a>
    <input class="title grow" aria-label="Song title" bind:value={song.title} onchange={() => attempt(() => save(song))} />
    <button class="rec" onclick={onrecord}><span></span>Record</button>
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
  /* minmax(0, …) so that a wide child is squeezed rather than widening the page. */
  main { max-width: 1080px; margin: 0 auto; padding: 12px 16px 48px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  header { flex-wrap: nowrap; min-width: 0; position: sticky; top: 0; z-index: 2; padding: 8px 0; background: var(--bg); }
  .back { padding: 6px 10px; font-size: 1.4rem; color: inherit; text-decoration: none; }
  .title { min-width: 0; font-size: 1.35rem; font-weight: 600; padding: 4px 6px; border: 1px solid transparent; border-radius: 8px; background: none; }
  .title:hover, .title:focus { border-color: var(--line); background: var(--card); }
  .rec { display: flex; align-items: center; gap: 8px; }
  .rec span { width: 14px; height: 14px; border-radius: 50%; background: var(--rec); }
  select { justify-self: start; max-width: 100%; }
</style>
