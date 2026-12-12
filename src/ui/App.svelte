<script lang="ts">
  import { onMount } from 'svelte'
  import type { Id } from '../core/model'
  import { keepStorage } from '../platform/db'
  import { stop } from '../platform/player'
  import FileTake from './FileTake.svelte'
  import Home from './Home.svelte'
  import Record from './Record.svelte'
  import SongPage from './SongPage.svelte'
  import { attempt, book, changed, refresh } from './store.svelte'
  import { holdSync, startSync } from './sync.svelte'

  let hash = $state(location.hash)
  /** Set while the microphone is open. `songId` is where the take is expected to go. */
  let recording = $state<{ songId: Id | null } | null>(null)
  let filing = $state<{ recordingId: Id; songId: Id | null } | null>(null)

  const song = $derived(book.songs.find((s) => hash === `#/song/${s.id}`))

  onMount(() => {
    void keepStorage()
    let stopSync = () => {}
    void attempt(async () => {
      await refresh()
      stopSync = startSync()
    })
    return () => stopSync()
  })

  function record(songId: Id | null) {
    stop()
    holdSync(true)
    recording = { songId }
  }

  async function recorded(recordingId: Id | null) {
    const songId = recording?.songId ?? null
    recording = null
    await attempt(refresh)
    if (recordingId) changed()
    holdSync(false)
    if (recordingId) filing = { recordingId, songId }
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
    <SongPage {song} onrecord={() => record(song.id)} />
  {/key}
{:else}
  <Home onrecord={() => record(null)} onfile={(recordingId) => (filing = { recordingId, songId: null })} />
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
