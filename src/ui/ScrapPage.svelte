<script lang="ts">
  import { onMount } from 'svelte'
  import { copyScrap, KIND_NAMES, newSong, tidyTag, type Scrap, type ScrapKind } from '../core/model'
  import { stop } from '../platform/player'
  import ScrapCard from './ScrapCard.svelte'
  import { attempt, book, forgetScrap, save, songOf, title } from './store.svelte'
  import { tryWith } from './trial.svelte'

  let { scrap, onrecord }: { scrap: Scrap; onrecord: () => void } = $props()
  let tag = $state('')

  onMount(() => stop)

  const song = $derived(songOf(scrap))
  const back = $derived(song ? `#/song/${song.id}` : '#/')
  const known = $derived([...new Set(book.scraps.flatMap((s) => s.tags))].filter((t) => !scrap.tags.includes(t)).sort())

  const keep = () => attempt(() => save(scrap))

  function addTag() {
    const t = tidyTag(tag)
    tag = ''
    if (!t || scrap.tags.includes(t)) return
    scrap.tags = [...scrap.tags, t].sort()
    void keep()
  }
  function dropTag(t: string) {
    scrap.tags = scrap.tags.filter((x) => x !== t)
    void keep()
  }
  function setKind(kind: ScrapKind) {
    scrap.kind = kind
    void keep()
  }

  const move = (to: string) => attempt(async () => {
    if (to === 'new') {
      const s = newSong(title(scrap))
      await save(s)
      to = s.id
    }
    scrap.songId = to || null
    await save(scrap)
  })

  const copy = () => attempt(async () => {
    const twin = copyScrap($state.snapshot(scrap) as Scrap, `${title(scrap)} (copy)`)
    await save(twin)
    location.hash = `#/scrap/${twin.id}`
  })

  const remove = () => attempt(async () => {
    const others = book.scraps.filter((s) => s !== scrap && s.versions.some((v) => scrap.versions.some((w) => w.recordingId === v.recordingId))).length
    const what = scrap.loose ? 'this recording' : `“${title(scrap)}” and its recordings`
    if (!confirm(`Delete ${what} for good?${others ? ' Recordings another idea uses are kept.' : ''}`)) return
    await forgetScrap(scrap)
    location.hash = back
  })
</script>

<main>
  <header class="row">
    <a class="back" href={back} aria-label={song ? `Back to ${song.title}` : 'All ideas'}>←</a>
    <input class="title grow" aria-label="Name" placeholder={title(scrap)} bind:value={scrap.name} onchange={keep} />
    <button class="rec" onclick={onrecord}><span></span>Record</button>
  </header>

  {#if scrap.loose}
    <p class="small muted">A take that is not filed yet. Give it a name, a tag or a place, and it is kept among your ideas.</p>
  {/if}

  <ScrapCard {scrap} />

  <section class="card about" aria-label="About this idea">
    <label>
      <span>A few words</span>
      <textarea class="field" rows="2" bind:value={scrap.words} onchange={keep} placeholder="What it is, what it might be for"></textarea>
    </label>

    <div class="row">
      <span class="label">What is it?</span>
      {#each Object.entries(KIND_NAMES) as [k, name] (k)}
        <button aria-pressed={scrap.kind === k} onclick={() => setKind(k as ScrapKind)}>{name}</button>
      {/each}
    </div>

    <div class="row">
      <span class="label">Tags</span>
      {#each scrap.tags as t (t)}
        <span class="tag">{t}<button class="quiet" aria-label="Take off the tag {t}" onclick={() => dropTag(t)}>×</button></span>
      {/each}
      <form class="row" onsubmit={(e) => { e.preventDefault(); addTag() }}>
        <input class="field add" aria-label="New tag" placeholder="riff, chorus?, sad…" list="known-tags" bind:value={tag} />
        <datalist id="known-tags">{#each known as t (t)}<option value={t}></option>{/each}</datalist>
        <button disabled={!tag.trim()}>Add</button>
      </form>
    </div>

    <label>
      <span>Where it is</span>
      <select value={song?.id ?? ''} onchange={(e) => move(e.currentTarget.value)}>
        <option value="">With my ideas</option>
        {#each book.songs as s (s.id)}<option value={s.id}>In {s.title}</option>{/each}
        <option value="new">In a new song</option>
      </select>
    </label>

    <div class="row">
      <button onclick={() => { tryWith(scrap); location.hash = '#/try' }}>Try with others</button>
      <button onclick={copy} title="A new idea with the same recording, to change separately">Copy</button>
      <button class="quiet danger" onclick={remove}>Delete</button>
    </div>
  </section>
</main>

<style>
  main { max-width: 1080px; margin: 0 auto; padding: 12px 16px 48px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  header { flex-wrap: nowrap; min-width: 0; position: sticky; top: 0; z-index: 2; padding: 8px 0; background: var(--bg); }
  .back { padding: 6px 10px; font-size: 1.4rem; color: inherit; text-decoration: none; }
  .title { min-width: 0; font-size: 1.35rem; font-weight: 600; padding: 4px 6px; border: 1px solid transparent; border-radius: 8px; background: none; }
  .title:hover, .title:focus { border-color: var(--line); background: var(--card); }
  .rec { display: flex; align-items: center; gap: 8px; }
  .rec span { width: 14px; height: 14px; border-radius: 50%; background: var(--rec); }
  .about { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  label { display: grid; gap: 4px; }
  label span, .label { font-size: 0.875rem; color: var(--muted); }
  .label { min-width: 5.5rem; }
  textarea { width: 100%; resize: vertical; font: inherit; color: var(--ink); }
  select { width: 100%; }
  .tag { display: inline-flex; align-items: center; padding-left: 12px; border: 1px solid var(--accent); border-radius: 17px; color: var(--accent); font-size: 0.875rem; }
  .tag button { min-height: 32px; padding: 0 10px; color: inherit; }
  .add { width: 11rem; }
</style>
