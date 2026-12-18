<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Stroke } from '../core/dsp/kit'
  import { DRUM_NAMES, DRUMS } from '../core/music/drums'
  import { columnsOf, type BeatLine } from '../core/picture'

  /**
   * A take drawn out, at moments of its recording: how loud it is, where something was heard to start, the beats and bars it is
   * read by, its chords, and any drums. Tapping it says where to play from.
   */
  let { load, length, lines, heard, strokes, chords, now, marked, onpick, children }: {
    /** How loud it is, a peak for each `PEAK_HOP`. Asked for once it is in view. */
    load: () => Promise<Float32Array>
    /** Seconds. */
    length: number
    lines: BeatLine[]
    /** Where a strum, a note or a hit was heard to start. */
    heard: number[]
    strokes: Stroke[]
    chords: { at: number; name: string }[]
    /** Where what is playing has got to, and where it was last tapped. */
    now: number | null
    marked: number | null
    onpick: (moment: number) => void
    children?: Snippet
  } = $props()

  const ZOOMS = [1, 2, 4, 8, 16, 32]
  let zoom = $state(1)
  let box: HTMLDivElement
  let canvas: HTMLCanvasElement
  let wide = $state(0)
  let peaks = $state.raw<Float32Array | null>(null)
  let problem = $state(false)

  /** A row for the bar numbers, and one under it for the chords. */
  const NUMBERS = 13
  const TOP = 30
  const PEAKS = 70
  const LANE = 9
  const lanes = $derived(strokes.length ? DRUMS.length : 0)
  const height = $derived(TOP + PEAKS + (lanes ? 4 + lanes * LANE : 0) + 2)
  /** A canvas wider than this many pixels is not drawn by every browser. */
  const MOST = 30000
  const width = $derived(Math.min(wide * zoom, MOST / (devicePixelRatio || 1)))
  const x = (moment: number) => (moment / length) * width

  // Only once it is in view: a page of ideas need not read every recording.
  $effect(() => {
    let stale = false
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      seen.disconnect()
      load().then((p) => !stale && (peaks = p), () => !stale && (problem = true))
    })
    seen.observe(box)
    return () => {
      stale = true
      seen.disconnect()
    }
  })

  $effect(() => {
    const sizes = new ResizeObserver(() => (wide = box.clientWidth))
    sizes.observe(box)
    return () => sizes.disconnect()
  })

  $effect(() => {
    const w = width
    if (!w || !canvas) return
    const ratio = devicePixelRatio || 1
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(height * ratio)
    const g = canvas.getContext('2d')!
    g.setTransform(ratio, 0, 0, ratio, 0, 0)
    const css = getComputedStyle(canvas)
    const colour = (name: string) => css.getPropertyValue(name).trim()
    const [ink, muted, line, accent, soft] = ['--ink', '--muted', '--line', '--accent', '--soft'].map(colour)
    g.clearRect(0, 0, w, height)

    // Beats under everything, bars darker and numbered.
    g.font = `10px ${colour('--mono') || 'monospace'}`
    g.textBaseline = 'top'
    let label = -Infinity
    for (const b of lines) {
      const at = Math.round(x(b.at)) + 0.5
      g.fillStyle = b.bar === null ? line : muted
      const y = b.bar === null ? TOP + 6 : 0
      g.fillRect(at - 0.5, y, 1, height - y)
      if (b.bar !== null && at > label) {
        g.fillText(String(b.bar), at + 2, 1)
        label = at + g.measureText(String(b.bar)).width + 6
      }
    }

    // How loud it is: a block for each column, from the middle out.
    if (peaks) {
      const n = Math.max(1, Math.floor(w / 2))
      const columns = columnsOf(peaks, 0, length, n)
      const middle = TOP + PEAKS / 2
      g.fillStyle = accent
      for (let c = 0; c < n; c++) {
        const h = Math.round(columns[c] * (PEAKS / 2 - 2))
        if (h) g.fillRect((c * w) / n, middle - h, Math.max(1, w / n - 0.5), 2 * h)
      }
      g.fillStyle = soft
      g.fillRect(0, middle, w, 1)
    }

    // What was heard to start, along the top of the sound.
    g.fillStyle = ink
    for (const t of heard) {
      const at = x(t)
      g.beginPath()
      g.moveTo(at - 3, TOP + 1)
      g.lineTo(at + 3, TOP + 1)
      g.lineTo(at, TOP + 6)
      g.fill()
    }

    // The chords, under the bar numbers, where they start.
    g.font = `600 12px ${css.fontFamily}`
    let said = -Infinity
    for (const c of chords) {
      const at = x(c.at)
      if (at < said) continue
      const left = Math.max(0, at + 2)
      const size = g.measureText(c.name).width
      g.fillStyle = colour('--card') || '#fff'
      g.fillRect(left - 1, NUMBERS, size + 3, TOP - NUMBERS - 1)
      g.fillStyle = ink
      g.fillText(c.name, left, NUMBERS + 1)
      said = left + size + 8
    }

    // Each drum in a lane of its own, hats at the top and the kick at the bottom, as on the page.
    if (lanes) {
      const tones: Record<string, string> = { kick: '#7d2f1c', snare: '#3f5a4a', hat: '#6b5524' }
      DRUMS.forEach((drum, i) => {
        const y = TOP + PEAKS + 4 + i * LANE
        g.fillStyle = tones[drum]
        for (const s of strokes) {
          if (s.drum !== drum) continue
          g.globalAlpha = 0.45 + 0.55 * s.level
          g.fillRect(x(s.at) - 1.5, y, 3, LANE - 2)
        }
        g.globalAlpha = 1
      })
    }
  })

  // Keep what is playing in view, once it is closer in than the whole.
  $effect(() => {
    if (now === null || !box || zoom === 1) return
    const at = x(now)
    if (at < box.scrollLeft || at > box.scrollLeft + box.clientWidth - 20) box.scrollLeft = at - box.clientWidth / 4
  })

  function closer(by: 1 | -1) {
    const i = ZOOMS.indexOf(zoom)
    const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + by))]
    if (next === zoom) return
    // Around what is playing, or what was tapped, or the middle of what is in view.
    const keep = now ?? marked ?? ((box.scrollLeft + box.clientWidth / 2) / width) * length
    const was = x(keep) - box.scrollLeft
    zoom = next
    requestAnimationFrame(() => (box.scrollLeft = x(keep) - was))
  }

  function pick(e: MouseEvent & { currentTarget: HTMLElement }) {
    const rect = e.currentTarget.getBoundingClientRect()
    onpick(Math.max(0, Math.min(length, ((e.clientX - rect.left) / rect.width) * length)))
  }

  const bars = $derived(lines.filter((l) => l.bar !== null).length)
  const says = $derived(
    `${heard.length} ${heard.length === 1 ? 'start' : 'starts'} heard, ${bars} ${bars === 1 ? 'bar' : 'bars'}` +
    (strokes.length ? `, ${DRUMS.toReversed().map((d) => `${strokes.filter((s) => s.drum === d).length} ${DRUM_NAMES[d].toLowerCase()}`).join(', ')}` : ''),
  )
</script>

<section class="picture" aria-label="The take drawn out: {says}">
  <div class="row">
    <button aria-label="Further out" disabled={zoom === ZOOMS[0]} onclick={() => closer(-1)}>−</button>
    <button aria-label="Closer in" disabled={zoom === ZOOMS.at(-1)} onclick={() => closer(1)}>+</button>
    <span class="small muted tip" role="status">{problem ? 'The recording could not be read to draw it.' : !peaks ? 'Drawing it…' : 'Tap it to hear it from there.'}</span>
    {@render children?.()}
  </div>
  <div class="box" bind:this={box}>
    <!-- Play from a moment; the buttons above do the same by ear. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="wide" style:width="{width}px" style:height="{height}px" onclick={pick}>
      <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px" aria-hidden="true" data-peaks={peaks ? peaks.length : 0}></canvas>
      {#if marked !== null}<span class="mark" style:left="{x(marked)}px"></span>{/if}
      {#if now !== null}<span class="head" style:left="{x(now)}px"></span>{/if}
    </div>
  </div>
</section>

<style>
  .picture { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .picture .row { gap: 6px; }
  .picture .row button { min-width: 40px; padding-inline: 10px; }
  .tip { flex: 1 1 10rem; }
  .box { overflow-x: auto; overflow-y: hidden; border: 1px solid var(--line); border-radius: 6px; background: var(--card); }
  .wide { position: relative; cursor: pointer; }
  canvas { display: block; }
  .head, .mark { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; pointer-events: none; }
  .head { background: var(--rec); }
  .mark { border-left: 2px dashed var(--accent); opacity: 0.7; }
</style>
