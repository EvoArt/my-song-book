<script lang="ts">
  import { onMount } from 'svelte'
  import { findLag, knownLag, setLag } from '../platform/lag'
  import { stop } from '../platform/player'
  import { canJam, justThis, onBench, overClick, overTrial, type Session } from './session.svelte'
  import { book, songOf, title } from './store.svelte'
  import { bench } from './trial.svelte'
  import { activeVersion } from '../core/model'

  /** `first` is what is offered: 'click', 'bench', or a scrap's id. */
  let { first, onstart, onclose }: { first: string; onstart: (session: Session) => void; onclose: () => void } = $props()

  const PLACE = 'click'
  const [SLOWEST, FASTEST] = [40, 220]
  function remembered() {
    const usual = { tempo: 90, beatsPerBar: 4, through: true }
    try {
      const { tempo, beatsPerBar, through } = { ...usual, ...JSON.parse(localStorage.getItem(PLACE) ?? '{}') }
      return tempo >= SLOWEST && tempo <= FASTEST && [3, 4].includes(beatsPerBar) ? { tempo, beatsPerBar, through: !!through } : usual
    } catch {
      return usual
    }
  }

  // svelte-ignore state_referenced_locally
  let what = $state(first)
  const click = $state(remembered())
  const here = $derived(book.scraps.filter((s) => book.recordings[activeVersion(s).recordingId]))
  const scrap = $derived(here.find((s) => s.id === what))
  /** Short enough to be a riff. */
  const short = $derived.by(() => {
    const id = what === 'bench' ? here.find((s) => s.id === bench.now.pieces[0]?.scrapId) : scrap
    const r = id && book.recordings[activeVersion(id).recordingId]
    return !!r && r.length / r.sampleRate < 20
  })
  const jammable = $derived(what === 'bench' ? canJam(bench.now) : !!scrap)
  /** Null until the user says. */
  let round = $state<boolean | null>(null)
  const jam = $derived(jammable && (round ?? short))

  let busy = $state<'' | 'ready' | 'measuring'>('')
  let problem = $state('')
  let lag = $state(knownLag())
  let dialog: HTMLDialogElement
  let open = true

  onMount(() => {
    dialog.showModal()
    return () => {
      open = false
    }
  })

  function setTempo(tempo: number) {
    click.tempo = Math.min(FASTEST, Math.max(SLOWEST, Math.round(tempo) || 90))
  }
  let taps: number[] = []
  function tap() {
    const now = performance.now()
    // After a pause it is another tempo.
    taps = [...(now - (taps.at(-1) ?? 0) > 2000 ? [] : taps), now].slice(-8)
    if (taps.length > 2) setTempo((60000 * (taps.length - 1)) / (now - taps[0]))
  }

  async function during(state: typeof busy, work: () => Promise<void>) {
    busy = state
    problem = ''
    try {
      await work()
    } catch (e) {
      problem = (e as Error).message
    }
    busy = ''
  }

  const start = () => during('ready', async () => {
    let session: Session
    if (what === 'click') {
      try {
        localStorage.setItem(PLACE, JSON.stringify(click))
      } catch {
        // It starts at the usual tempo next time.
      }
      session = overClick(click.tempo, click.beatsPerBar, click.through)
    } else {
      session = await overTrial(what === 'bench' ? onBench() : justThis(scrap!), { jam, onto: what === 'bench' })
    }
    // Closed while it was getting ready.
    if (open) onstart(session)
  })

  const measure = () => during('measuring', async () => {
    stop()
    lag = await findLag()
  })
</script>

<dialog bind:this={dialog} {onclose} oncancel={(e) => busy === 'measuring' && e.preventDefault()} aria-labelledby="along-heading">
  <form onsubmit={(e) => { e.preventDefault(); void start() }}>
    <h2 id="along-heading">Play along</h2>

    <label>
      In your headphones
      <select bind:value={what} onchange={() => (round = null)}>
        <option value="click">A click</option>
        {#if bench.now.pieces.length}<option value="bench">What I am trying together</option>{/if}
        {#each here as s (s.id)}<option value={s.id}>{title(s)}{songOf(s) ? `, in ${songOf(s)!.title}` : ''}</option>{/each}
      </select>
    </label>

    {#if what === 'click'}
      <div class="row">
        <button type="button" aria-label="Slower click" onclick={() => setTempo(click.tempo - 2)}>−</button>
        <label class="tempo"><input class="field" type="number" min={SLOWEST} max={FASTEST} aria-label="Beats per minute" value={click.tempo} onchange={(e) => { setTempo(Number(e.currentTarget.value)); e.currentTarget.value = String(click.tempo) }} /> bpm</label>
        <button type="button" aria-label="Faster click" onclick={() => setTempo(click.tempo + 2)}>+</button>
        <button type="button" onclick={tap} title="Tap a few times at the speed you want">Tap it</button>
      </div>
      <div class="row">
        <span class="small muted">Beats in a bar</span>
        {#each [3, 4] as n (n)}<button type="button" aria-pressed={click.beatsPerBar === n} onclick={() => (click.beatsPerBar = n)}>{n}</button>{/each}
      </div>
      <div class="row">
        <button type="button" aria-pressed={click.through} onclick={() => (click.through = true)}>Click all the way</button>
        <button type="button" aria-pressed={!click.through} onclick={() => (click.through = false)}>Only count me in</button>
      </div>
    {:else if jammable}
      <div class="row">
        <button type="button" aria-pressed={jam} onclick={() => (round = true)}>Round and round</button>
        <button type="button" aria-pressed={!jam} onclick={() => (round = false)}>Once through</button>
      </div>
    {/if}

    <p class="small muted">
      {what === 'click' && !click.through
        ? 'You hear one bar, and then nothing, so this works without headphones.'
        : 'Wear headphones, or the microphone hears this as well as you.'}
    </p>

    <details>
      <summary>Sound delay: {lag === null ? 'a guess' : `${Math.round(lag * 1000)} ms, measured`}</summary>
      <p class="small muted">
        Sound takes a moment to reach your ears and to come back through the microphone. Measured once, your takes land just where
        you played them. Turn the sound up, hold an earpiece against the microphone, and wait for eight clicks. Do it again with
        other headphones: wireless ones are much later.
      </p>
      <div class="row">
        <button type="button" onclick={measure} disabled={!!busy}>{busy === 'measuring' ? 'Listening to the clicks…' : 'Measure it'}</button>
        {#if lag !== null}<button type="button" class="quiet" disabled={!!busy} onclick={() => { setLag(null); lag = null }}>Back to a guess</button>{/if}
      </div>
    </details>

    {#if problem}<p class="warn" role="alert">{problem}</p>{/if}

    <div class="row">
      <button class="primary grow" disabled={!!busy || (what !== 'click' && what !== 'bench' && !scrap)}>{busy === 'ready' ? 'Getting ready…' : 'Start'}</button>
      <button type="button" disabled={busy === 'measuring'} onclick={() => dialog.close()}>Cancel</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(460px, calc(100vw - 24px)); padding: 18px; color: var(--ink); background: var(--card);
    border: 1px solid var(--line); border-top: 5px solid var(--accent); border-radius: 7px;
    box-shadow: 0 10px 36px #2b231b55;
  }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  label { display: grid; gap: 4px; font-size: 0.875rem; color: var(--muted); }
  select { width: 100%; font-size: 1rem; color: var(--ink); }
  .tempo { display: flex; align-items: center; gap: 6px; }
  .tempo input { width: 5.2rem; font-size: 1.1rem; color: var(--ink); text-align: center; }
  summary { padding: 4px 0; color: var(--muted); cursor: pointer; font-size: 0.875rem; }
  details p { margin-bottom: 10px; }
</style>
