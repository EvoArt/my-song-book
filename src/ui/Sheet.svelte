<script lang="ts">
  import * as alphaTab from '@coderline/alphatab/core'
  import bravura from '@coderline/alphatab/font/Bravura.woff2?url'
  import { onMount, untrack } from 'svelte'
  import { PPQ, type WrittenNote } from '../core/model'

  let { tex, tick, chosen, onpick }: {
    tex: string
    /** Where playback has got to, or null when nothing is playing. */
    tick: number | null
    /** The note being corrected. */
    chosen: WrittenNote | null
    /** The place that was clicked, or null for somewhere with no music. */
    onpick: (tick: number | null) => void
  } = $props()

  /** alphaTab counts 960 to a quarter note. */
  const SCALE = 960 / PPQ
  let host: HTMLDivElement
  let api = $state.raw<alphaTab.AlphaTabApi>()
  let problem = $state('')
  let drawn = $state(0)

  onMount(() => {
    const settings = new alphaTab.Settings()
    settings.core.useWorkers = false
    settings.core.enableLazyLoading = false
    settings.core.smuflFontSources = new Map([[alphaTab.FontFileFormat.Woff2, new URL(bravura, document.baseURI).href]])
    settings.player.playerMode = alphaTab.PlayerMode.Disabled
    settings.display.staveProfile = alphaTab.StaveProfile.ScoreTab
    settings.display.scale = matchMedia('(max-width: 600px)').matches ? 0.8 : 1
    for (const hidden of [alphaTab.NotationElement.ScoreTitle, alphaTab.NotationElement.TrackNames, alphaTab.NotationElement.GuitarTuning, alphaTab.NotationElement.EffectDynamics]) {
      settings.notation.elements.set(hidden, false)
    }
    const a = new alphaTab.AlphaTabApi(host, settings)
    a.error.on((e) => {
      console.error(e)
      problem = e.message
    })
    a.postRenderFinished.on(() => drawn++)
    api = a
    return () => a.destroy()
  })

  $effect(() => {
    if (!api) return
    const [a, music] = [api, tex]
    // It draws before returning, and its events write state. Untracked, or this effect would set itself off again.
    untrack(() => {
      problem = ''
      a.tex(music)
    })
  })

  /** Where a stretch of the tune is drawn. A tied note is in several places, perhaps on several lines. */
  function boxesFor(from: number, to: number) {
    void drawn
    const lookup = api?.boundsLookup
    const boxes: { x: number; y: number; w: number; h: number }[] = []
    if (!lookup || !api?.score) return boxes
    for (const bar of api.score.tracks[0].staves[0].bars) {
      for (const beat of bar.voices[0].beats) {
        const start = (bar.masterBar.start + beat.playbackStart) / SCALE
        if (start + beat.playbackDuration / SCALE <= from || start >= to) continue
        const bounds = lookup.findBeat(beat)
        if (!bounds) continue
        const box = bounds.barBounds.masterBarBounds.visualBounds
        boxes.push({ x: bounds.visualBounds.x - 2, y: box.y, w: Math.max(14, bounds.visualBounds.w) + 4, h: box.h })
      }
    }
    return boxes
  }
  const cursor = $derived(tick === null ? [] : boxesFor(tick, tick + 0.01))
  const marked = $derived(chosen && tick === null ? boxesFor(chosen.tick, chosen.tick + chosen.length) : [])

  function pick(e: MouseEvent) {
    const area = host.getBoundingClientRect()
    const beat = api?.boundsLookup?.getBeatAtPos(e.clientX - area.left, e.clientY - area.top)
    onpick(beat ? (beat.voice.bar.masterBar.start + beat.playbackStart) / SCALE : null)
  }
</script>

<!-- The keys are handled in PartCard, so that they also work from the toolbar. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<div class="paper" role="application" aria-label="Music. Left and right choose a note, up and down change its pitch." tabindex="0" onclick={pick}>
  <div bind:this={host}></div>
  {#each marked as m}
    <div class="box chosen" style:left="{m.x}px" style:top="{m.y}px" style:width="{m.w}px" style:height="{m.h}px"></div>
  {/each}
  {#each cursor as c}
    <div class="box cursor" style:left="{c.x}px" style:top="{c.y}px" style:width="{c.w}px" style:height="{c.h}px"></div>
  {/each}
</div>
{#if problem}<p class="warn" role="alert">The page could not be drawn: {problem}</p>{/if}

<style>
  /* White in both themes: it is a sheet of paper, and the notation is drawn in black. */
  .paper { position: relative; background: #fff; color: #000; border-radius: 8px; overflow: hidden; }
  .box { position: absolute; border-radius: 4px; pointer-events: none; }
  .cursor { background: rgb(29 95 134 / 0.22); }
  .chosen { background: rgb(207 47 54 / 0.14); outline: 2px solid #cf2f36; }
</style>
