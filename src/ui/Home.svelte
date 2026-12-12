<script lang="ts">
  import type { Id } from '../core/model'
  import { importSong } from '../platform/songfile'
  import { attempt, book, changed, clock, refresh, when } from './store.svelte'
  import SyncBar from './SyncBar.svelte'

  let { onrecord, onfile }: { onrecord: () => void; onfile: (recordingId: Id) => void } = $props()
  let picker: HTMLInputElement

  const bringIn = (files: FileList | null) => attempt(async () => {
    for (const f of files ?? []) await importSong(new Uint8Array(await f.arrayBuffer()))
    picker.value = ''
    await refresh()
    changed()
  })
</script>

<main>
  <header class="row">
    <h1 class="grow">My Song Book</h1>
    <button onclick={() => picker.click()}>Open a song file</button>
    <input bind:this={picker} type="file" accept=".zip,application/zip" multiple hidden onchange={(e) => bringIn(e.currentTarget.files)} />
  </header>

  <div class="capture">
    <button class="record" onclick={onrecord} aria-label="Record"><span></span></button>
    <p class="muted">Hum it, strum it or tap it</p>
  </div>

  {#if book.loose.length}
    <section>
      <h2>Loose takes</h2>
      <p class="muted small">Recordings that are not in a song.</p>
      <ul>
        {#each book.loose as r (r.id)}
          <li><button onclick={() => onfile(r.id)}><span class="grow">{when(r.createdAt)}</span><span class="muted">{clock(r.length / r.sampleRate)}</span></button></li>
        {/each}
      </ul>
    </section>
  {/if}

  <section>
    <h2>Songs</h2>
    {#if book.songs.length}
      <ul>
        {#each book.songs as s (s.id)}
          <li>
            <a href="#/song/{s.id}">
              <span class="grow">{s.title}<br /><span class="muted small">{s.parts.map((p) => p.name).join(', ')}</span></span>
              <span class="muted small">{when(s.updatedAt)}</span>
            </a>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">Nothing yet. Record an idea and it starts a song.</p>
    {/if}
  </section>

  <SyncBar />
</main>

<style>
  main { max-width: 680px; margin: 0 auto; padding: 16px 16px 48px; display: grid; gap: 28px; }
  .capture { display: grid; justify-items: center; gap: 12px; padding: 20px 0 4px; }
  .record { width: 148px; height: 148px; border-radius: 50%; border: 6px solid var(--rec); background: none; display: grid; place-items: center; }
  .record span { width: 108px; height: 108px; border-radius: 50%; background: var(--rec); transition: transform 0.12s; }
  .record:hover:not(:disabled) { border-color: var(--rec); }
  .record:active span { transform: scale(0.92); }
  ul { list-style: none; margin: 8px 0 0; padding: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--card); }
  li + li { border-top: 1px solid var(--line); }
  li a, li button {
    display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 14px;
    color: inherit; text-decoration: none; text-align: left; border: 0; border-radius: 0; background: none;
  }
  li a:hover, li button:hover { background: var(--soft); }
</style>
