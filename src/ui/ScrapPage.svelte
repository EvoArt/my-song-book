<script lang="ts">
  import { onMount } from 'svelte'
  import { usesOf } from '../core/arrangement'
  import { activeVersion, copyScrap, KIND_NAMES, newSong, tidyTag, type Scrap, type ScrapKind, type Version } from '../core/model'
  import { alone, giveMidi, giveMp3, giveScore, giveSound } from '../platform/export'
  import { stop } from '../platform/player'
  import Arrangements from './Arrangements.svelte'
  import { attend } from './recall.svelte'
  import ScrapCard from './ScrapCard.svelte'
  import { arrangementTitle, attempt, book, forgetScrap, save, songOf, title } from './store.svelte'
  import { tryWith } from './trial.svelte'

  let { scrap, onrecord, onalong }: { scrap: Scrap; onrecord: () => void; onalong: () => void } = $props()
  let tag = $state('')

  onMount(() => {
    attend(scrap.id)
    return stop
  })

  const song = $derived(songOf(scrap))
  const back = $derived(song ? `#/song/${song.id}` : '#/')
  const known = $derived([...new Set(book.scraps.flatMap((s) => s.tags))].filter((t) => !scrap.tags.includes(t)).sort())

  const uses = $derived(usesOf(scrap.id, book.arrangements))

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

  /** What is being saved to a file, while it is made. */
  let saving = $state<'sound' | 'mp3' | 'midi' | 'score' | null>(null)
  /** The take in use, with all its settings, as it is heard, or its page as it is shown. */
  const saveAs = (what: 'sound' | 'mp3' | 'midi' | 'score') => attempt(async () => {
    if (saving) return
    saving = what
    try {
      const version = $state.snapshot(activeVersion(scrap)) as Version
      const info = book.recordings[version.recordingId]
      if (!info) throw new Error('That recording is not on this device. If it was made on another one, it may still be on its way.')
      const name = scrap.versions.length > 1 ? `${title(scrap)} - ${version.name}` : title(scrap)
      if (what === 'score') return await giveScore(name, scrap.kind, version)
      const out = await alone(name, scrap.kind, version, info)
      await (what === 'sound' ? giveSound(out) : what === 'mp3' ? giveMp3(out) : giveMidi(out))
    } finally {
      saving = null
    }
  })

  const remove = () => attempt(async () => {
    const others = book.scraps.filter((s) => s !== scrap && s.versions.some((v) => scrap.versions.some((w) => w.recordingId === v.recordingId))).length
    const what = scrap.loose ? 'this recording' : `“${title(scrap)}” and its recordings`
    if (!confirm(`Delete ${what} for good?${others ? ' Recordings another idea uses are kept.' : ''}${uses.length ? ` It will be missing from ${uses.map((a) => `“${arrangementTitle(a)}”`).join(' and ')}.` : ''}`)) return
    await forgetScrap(scrap)
    location.hash = back
  })
</script>

<main class="detail-page">
  <header class="row detail-header">
    <a class="detail-back" href={back} aria-label={song ? `Back to ${song.title}` : 'All ideas'}>←</a>
    <input class="detail-title grow" aria-label="Name" placeholder={title(scrap)} bind:value={scrap.name} onchange={keep} />
    <button class="detail-rec" onclick={onrecord}><span class="record-dot"></span>Record</button>
  </header>

  {#if scrap.loose}
    <p class="small muted">A take that is not filed yet. Give it a name, a tag or a place, and it is kept among your ideas.</p>
  {/if}

  <div class="scrap-layout">
    <ScrapCard {scrap} />

    <div class="scrap-sidebar">
      <label class="paper-scrap lyrics">
        <span class="label-type">A few words</span>
        <textarea rows="4" bind:value={scrap.words} onchange={keep} placeholder="Lyrics, stray lines or notes…"></textarea>
      </label>
      <section class="card about" aria-label="About this idea">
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
          <button onclick={onalong} title="Hear it while you record something to go with it">Record over it</button>
          <button onclick={() => { tryWith(scrap); location.hash = '#/try' }}>Try with others</button>
          <button onclick={copy} title="A new idea with the same recording, to change separately">Copy</button>
          <button class="quiet danger" onclick={remove}>Delete</button>
        </div>

        <div class="row">
          <span class="label">Save it as</span>
          <button onclick={() => saveAs('sound')} disabled={!!saving} title="The take in use as you hear it, with its key, speed and everything else">
            {saving === 'sound' ? 'Making it…' : 'Sound (WAV)'}
          </button>
          <button onclick={() => saveAs('mp3')} disabled={!!saving} title="The same sound, a fifth of the size, for sending and listening to. The WAV is the one to line up with the MIDI file">
            {saving === 'mp3' ? 'Making it…' : 'Sound (MP3)'}
          </button>
          <button onclick={() => saveAs('midi')} disabled={!!saving} title="What is written out for it, to go with the sound file">
            {saving === 'midi' ? 'Writing…' : 'Music (MIDI)'}
          </button>
          <button onclick={() => saveAs('score')} disabled={!!saving} title="The page as it is shown here, bar by bar at one tempo, for a score program">
            {saving === 'score' ? 'Writing…' : 'Score (MusicXML)'}
          </button>
        </div>
      </section>
      {#if uses.length}
        <section class="uses" aria-label="Arrangements it is in">
          <h2>Arrangements it is in</h2>
          <Arrangements list={uses} placed />
        </section>
      {/if}
    </div>
  </div>
</main>

<style>
  .scrap-layout, .scrap-sidebar { display: grid; grid-template-columns: minmax(0, 1fr); gap: 18px; align-items: start; }
  .uses { display: grid; grid-template-columns: minmax(0, 1fr); gap: 11px; }
  .lyrics { margin: 8px 3px 0; }
  .lyrics textarea {
    width: 100%; padding: 0 0 0 2px; border: 0; border-radius: 2px; background: transparent;
    color: inherit; font: 1rem/28px var(--hand); resize: vertical;
  }
  .lyrics textarea::placeholder { color: #6f583d; }
  .about { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  label { display: grid; gap: 4px; }
  .about label span, .label { font-size: 0.875rem; color: var(--muted); }
  .label { min-width: 5.5rem; }
  select { width: 100%; }
  .tag { display: inline-flex; max-width: 100%; align-items: center; padding-left: 10px; border: 1px solid var(--accent); border-radius: 4px; color: var(--accent); font-size: 0.875rem; overflow-wrap: anywhere; }
  .tag button { min-height: 32px; padding: 0 10px; color: inherit; }
  .add { width: 11rem; }
  @media (min-width: 900px) {
    .scrap-layout { grid-template-columns: minmax(0, 1fr) minmax(17rem, 29%); }
  }
</style>
