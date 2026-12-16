<script lang="ts">
  import type { Snippet } from 'svelte'
  import { readSpectrum, spectrumBands } from '../platform/player'

  let { label, active = false, compact = false, children }: {
    label: string
    active?: boolean
    compact?: boolean
    children: Snippet
  } = $props()

  let meter: HTMLDivElement
  const levels = new Uint8Array(spectrumBands.length)

  $effect(() => {
    if (!active) return
    const bars = Array.from(meter.children) as HTMLElement[]
    const previous = new Uint8Array(levels.length)
    let frame: number

    function draw() {
      readSpectrum(levels)
      for (let i = 0; i < levels.length; i++) {
        const steps = Math.round(levels[i] / 255 * 12)
        if (steps === previous[i]) continue
        previous[i] = steps
        bars[i].style.setProperty('--lit', `${steps / 12 * 100}%`)
      }
      frame = requestAnimationFrame(draw)
    }

    draw()
    return () => {
      cancelAnimationFrame(frame)
      for (const bar of bars) bar.style.removeProperty('--lit')
    }
  })
</script>

<div class="deck" class:compact>
  <div class="face">
    <div class="tape-well">
      <div class="tape" class:active>
        <span class="screw top-left"></span><span class="screw top-right"></span>
        <div class="sticker">
          <span class="tape-title" title={label}>{label}</span>
          <div class="window" aria-hidden="true">
            <i></i><span></span><i></i>
          </div>
        </div>
        <div class="tape-guide" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <span class="screw bottom-left"></span><span class="screw bottom-right"></span>
      </div>
    </div>
    <div class="readout">
      <div class="readout-title"><span class="lamp" class:active></span><span>Spectrum</span></div>
      <div class="meter" bind:this={meter} style:--bands={spectrumBands.length} aria-hidden="true">
        {#each spectrumBands as band (band)}
          <span class="bar"></span>
        {/each}
      </div>
      <div class="frequencies" aria-hidden="true"><span>63 Hz</span><span>1 kHz</span><span>16 kHz</span></div>
    </div>
  </div>
  <div class="transport">
    {@render children()}
  </div>
</div>

<style>
  .deck {
    color: #f2e8d4;
    border: 1px solid #1c1c18;
    border-radius: 11px;
    padding: 17px;
    background: repeating-linear-gradient(0deg, #ffffff04 0 1px, transparent 1px 4px), linear-gradient(150deg, #454139, #272723 72%);
    box-shadow: inset 0 1px #ffffff38, inset 0 -3px #181814, 0 5px 0 #b7a58c, 0 10px 18px #4e3b2927;
  }
  .face { display: grid; grid-template-columns: minmax(0, 1.22fr) minmax(0, 1fr); gap: 13px; }
  .tape-well, .readout {
    min-width: 0;
    background: #191a17;
    border: 1px solid #161613;
    border-radius: 6px;
    box-shadow: inset 0 2px 5px #000a, 0 1px #ffffff2a;
  }
  .tape-well { display: grid; place-items: center; padding: 14px 13px; }
  .tape {
    position: relative;
    display: grid;
    grid-template-rows: minmax(0, 1fr) 20%;
    width: min(100%, 280px);
    aspect-ratio: 1.67;
    padding: 9% 10% 0;
    border: 1px solid #5a5952;
    border-radius: 7px;
    background: linear-gradient(165deg, #45443e, #292a27 72%);
    box-shadow: inset 0 0 0 3px #302f2a, 0 3px 9px #0009;
  }
  .screw { position: absolute; width: 7px; height: 7px; border-radius: 50%; background: linear-gradient(40deg, #78746a 44%, #33332e 45% 56%, #878477 57%); }
  .top-left { top: 6px; left: 6px; }
  .top-right { top: 6px; right: 6px; }
  .bottom-left { bottom: 6px; left: 6px; }
  .bottom-right { bottom: 6px; right: 6px; }
  .sticker {
    min-width: 0;
    position: relative;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    align-items: center;
    padding: 4% 8% 10%;
    border-radius: 4px 4px 9px 9px;
    background: linear-gradient(to bottom, #e7d6ad 0 32%, #be663d 32% 37%, #a74e32 37% 83%, #703f2c 83% 88%, #e7d6ad 88%);
    box-shadow: 0 1px 3px #0007;
  }
  .tape-title {
    overflow: hidden;
    color: #2c241a;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 700 clamp(0.62rem, 1.45vw, 0.94rem)/1.15 var(--mono);
    margin-bottom: 5%;
  }
  .window {
    display: grid;
    grid-template-columns: 1fr 0.7fr 1fr;
    place-items: center;
    width: 90%;
    max-height: 46px;
    height: 100%;
    margin-inline: auto;
    padding: 2px 8%;
    border: 2px solid #282a25;
    border-radius: 4px;
    background: linear-gradient(#131613 30%, #564836 31% 70%, #181a16 71%);
    box-shadow: inset 0 1px 5px #000b;
  }
  .window span { width: 82%; height: 50%; background: #24251f; border: 1px solid #6e5d43; border-radius: 2px; }
  .window i {
    width: min(88%, 34px); aspect-ratio: 1;
    border-radius: 50%;
    border: 2px solid #998969;
    background: radial-gradient(circle, #22231e 0 34%, transparent 35%),
      repeating-conic-gradient(#d8c79f 0deg 24deg, #665947 24deg 58deg);
  }
  .tape.active .window i { animation: reel 2s linear infinite; }
  @keyframes reel { to { transform: rotate(1turn); } }
  @media (prefers-reduced-motion: reduce) { .tape.active .window i { animation: none; } }
  .tape-guide {
    display: flex; align-items: end; justify-content: space-evenly;
    width: 76%; height: 86%; margin: auto auto 0; padding-bottom: 3%;
    clip-path: polygon(13% 0, 87% 0, 100% 100%, 0 100%);
    background: repeating-linear-gradient(0deg, #35352f 0 2px, #3e3d34 2px 4px);
  }
  .tape-guide i { height: 34%; aspect-ratio: 1; border-radius: 50%; background: #171914; }

  .readout {
    display: grid;
    grid-template-rows: auto minmax(48px, 1fr) auto;
    gap: 8px;
    padding: 11px 12px 8px;
    background: radial-gradient(ellipse at 50% 100%, #29291b, #171b17 75%);
    color: #c6baa0;
    font: 600 0.65rem/1.2 var(--mono);
  }
  .readout-title { display: flex; align-items: center; gap: 6px; text-transform: uppercase; letter-spacing: 0.09em; }
  .lamp { width: 6px; height: 6px; border-radius: 50%; background: #536147; }
  .lamp.active { background: #b7d580; box-shadow: 0 0 7px #b7d580aa; }
  .meter { display: grid; grid-template-columns: repeat(var(--bands), minmax(0, 1fr)); gap: 4px; }
  .bar {
    position: relative;
    display: block;
    --led: linear-gradient(#bf5e3d 0 17%, #d2a14a 17% 42%, #abc273 42%);
    mask-image: repeating-linear-gradient(to top, #000 0 calc(100% / 12 - 2px), transparent calc(100% / 12 - 2px) calc(100% / 12));
  }
  .bar::before, .bar::after { position: absolute; inset: 0; content: ''; background: var(--led); }
  .bar::before { opacity: 0.24; }
  .bar::after { clip-path: inset(calc(100% - var(--lit, 0%)) 0 0 0); }
  .frequencies { display: flex; justify-content: space-between; gap: 3px; white-space: nowrap; font-size: 0.6rem; }

  .transport { margin-top: 13px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .transport :global(button) {
    color: #f7efdc; background: #393831; border-color: #676154;
    box-shadow: inset 0 1px #ffffff1f, 0 2px #1b1b17;
  }
  .transport :global(button:hover:not(:disabled)) { border-color: #e8cba5; }
  .transport :global(button:focus-visible) { outline-color: #f3c973; }
  .transport :global(button[aria-pressed='true']) { color: #28251f; background: #dcc99f; border-color: #d1b981; }
  .transport :global(button.primary) { color: #2c241d; background: #e5d1a9; border-color: #e5d1a9; }
  .transport :global(button.record-key) { color: #fff4e6; background: #913d2d; border-color: #bd7862; }

  .compact .face { grid-template-columns: minmax(0, 155px) minmax(0, 250px); }
  .compact .tape-well { padding: 8px; }
  .compact .readout { padding-block: 7px; gap: 4px; }
  .compact .tape-title { font-size: 0.66rem; }
  .compact .window i { max-width: 19px; }
  .compact .screw { width: 5px; height: 5px; }

  @media (min-width: 950px) {
    .compact { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); align-items: center; gap: 16px; }
    .compact .face { grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr); }
    .compact .tape { max-width: 146px; }
    .compact .transport { margin-top: 0; }
  }

  @media (max-width: 560px) {
    .deck { padding: 10px; }
    .face { gap: 7px; }
    .tape-well { padding: 8px; }
    .readout { padding: 7px; gap: 4px; }
    .meter { gap: 3px; }
    .frequencies { font-size: 0.52rem; }
    .transport { margin-top: 9px; }
  }
</style>
