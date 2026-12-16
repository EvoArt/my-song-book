<script lang="ts">
  import { onMount } from 'svelte'
  import type { Id } from '../core/model'
  import { keepStorage } from '../platform/db'
  import { stop } from '../platform/player'
  import FileTake from './FileTake.svelte'
  import Home from './Home.svelte'
  import Record from './Record.svelte'
  import ScrapPage from './ScrapPage.svelte'
  import SongPage from './SongPage.svelte'
  import TryPage from './TryPage.svelte'
  import { attempt, book, changed, refresh } from './store.svelte'
  import { holdSync, startSync } from './sync.svelte'

  let hash = $state(location.hash)
  /** Where the microphone was opened from, while it is open: the likely place for the take. */
  type From = { songId: Id | null; scrapId: Id | null }
  let recording = $state<From | null>(null)
  let filing = $state<(From & { recordingId: Id }) | null>(null)

  const song = $derived(book.songs.find((s) => hash === `#/song/${s.id}`))
  const scrap = $derived(book.scraps.find((s) => hash === `#/scrap/${s.id}`))

  onMount(() => {
    void keepStorage()
    let stopSync = () => {}
    void attempt(async () => {
      await refresh()
      stopSync = startSync()
    })
    return () => stopSync()
  })

  function record(from: From) {
    stop()
    holdSync(true)
    recording = from
  }

  async function recorded(recordingId: Id | null) {
    const from = recording ?? { songId: null, scrapId: null }
    recording = null
    await attempt(refresh)
    if (recordingId) changed()
    holdSync(false)
    if (recordingId) filing = { ...from, recordingId }
  }
</script>

<svelte:window onhashchange={() => { stop(); hash = location.hash }} />

{#if book.message}
  <div class="message" role="alert">
    <span class="grow">{book.message}</span>
    <button class="quiet" onclick={() => (book.message = '')}>Close</button>
  </div>
{/if}

{#if !book.ready}
  <p class="muted loading">Opening…</p>
{:else if song}
  {#key song.id}
    <SongPage {song} onrecord={() => record({ songId: song.id, scrapId: null })} />
  {/key}
{:else if scrap}
  {#key scrap.id}
    <ScrapPage {scrap} onrecord={() => record({ songId: scrap.songId, scrapId: scrap.loose ? null : scrap.id })} />
  {/key}
{:else if hash === '#/try'}
  <TryPage />
{:else}
  <Home onrecord={() => record({ songId: null, scrapId: null })} />
{/if}

{#if recording}<Record ondone={recorded} />{/if}
{#if filing}<FileTake {...filing} onclose={() => (filing = null)} />{/if}

<style>
  .loading { padding: 40px 16px; text-align: center; }
  .message {
    position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;
    padding: 8px 16px; background: var(--card); border-bottom: 2px solid var(--rec);
  }
</style>
