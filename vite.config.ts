/// <reference types="vitest/config" />
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** `--mode app` is the half that goes inside the Android app. */
export default defineConfig(({ mode }) => ({
  // Relative, so the build works from any folder of any host.
  base: './',
  plugins: [
    svelte(),
    // Inside the app the files are already on the phone, and a service worker would go on serving the old ones after
    // an update.
    mode !== 'app' && VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'capture-worklet.js'],
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,woff2}'],
        // The notation engine is over the default 2 MB limit's comfort zone; it must be there offline too.
        maximumFileSizeToCacheInBytes: 4_000_000,
      },
      manifest: {
        name: 'My Song Book',
        short_name: 'Song Book',
        description: 'Hum it, strum it, write it down.',
        display: 'standalone',
        background_color: '#f3ecde',
        theme_color: '#f3ecde',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
  worker: { format: 'es' },
  build: { chunkSizeWarningLimit: 1500, outDir: mode === 'app' ? 'dist-app' : 'dist' },
  test: { include: ['test/**/*.test.ts'] },
}))
