<script lang="ts">
  import * as alphaTab from '@coderline/alphatab/core'
  import bravura from '@coderline/alphatab/font/Bravura.woff2?url'
  import { onMount, untrack } from 'svelte'
  import { PPQ } from '../core/model'

  /** `tick` is where playback has got to, or null when nothing is playing. */
  let { tex, tick = null }: { tex: string; tick?: number | null } = $props()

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

  const cursor = $derived.by(() => {
    void drawn
    const lookup = api?.boundsLookup
    if (tick === null || !lookup || !api?.score) return null
    const at = tick * SCALE
    for (const bar of api.score.tracks[0].staves[0].bars) {
      const start = bar.masterBar.start
      if (at >= start + bar.masterBar.calculateDuration()) continue
      const beat = bar.voices[0].beats.findLast((b) => start + b.playbackStart <= at)
      const bounds = beat && lookup.findBeat(beat)
      if (!bounds) return null
      const box = bounds.barBounds.masterBarBounds.visualBounds
      return { x: bounds.visualBounds.x, y: box.y, w: Math.max(14, bounds.visualBounds.w), h: box.h }
    }
    return null
  })
</script>

<div class="paper">
  <div bind:this={host}></div>
  {#if cursor}
    <div class="cursor" style:left="{cursor.x}px" style:top="{cursor.y}px" style:width="{cursor.w}px" style:height="{cursor.h}px"></div>
  {/if}
</div>
{#if problem}<p class="warn" role="alert">The page could not be drawn: {problem}</p>{/if}

<style>
  /* White in both themes: it is a sheet of paper, and the notation is drawn in black. */
  .paper { position: relative; background: #fff; color: #000; border-radius: 8px; overflow: hidden; }
  .cursor { position: absolute; background: rgb(29 95 134 / 0.22); border-radius: 4px; pointer-events: none; }
</style>
