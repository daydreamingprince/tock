# Tock

Tock is a browser-only UI micro-sound studio with zero backend: every sound is synthesized with the Web Audio API, and you can take it with you as a small WAV file or a dependency-free TypeScript function.

## What is here

Tock ships as two static pages that share one audio engine and one patch model.

- **`/` is the live bench.** Scroll to retune real patches across the Soft Tap, Toggle On, Success Chime, and Error Thud stations. The scope, readouts, and Play button always reflect the patch that Space or Play will sound. The final screen is a working export deck with WAV download, TypeScript copy, and a link into the studio.
- **`/studio/` is the full studio.** It includes the eight starter presets, synth controls for source, pitch, amplitude, noise, and filter, a live scope, a real Test in Context panel, Mutate, saved presets on this device, shareable `#patch=` links, and WAV and TypeScript exports.

## Quick start

Requires Node.js and npm.

```sh
npm install
npm run dev
```

Open the URL Vite prints, then visit `/` and `/studio/`.

```sh
npm run build
npm run preview
npm run typecheck
npm run test:e2e
```

`npm run test:e2e` runs the Playwright suite in Chromium. If Chromium is not installed yet, run `npx playwright install chromium`.

## How it works

### Audio engine

Every patch is a plain versioned object with a waveform, oscillator and noise levels, pitch glide, shared filter, amplitude envelope, length, gain, and a deterministic noise seed. Live playback and offline rendering use the same graph: oscillator plus seeded noise into a shared filter, then the amplitude envelope and master gain.

- Live playback uses `AudioContext` and caps active voices at 6, with cleanup when each voice ends.
- Export renders with `OfflineAudioContext` at 44.1 kHz mono in 16-bit PCM.
- WAV files are trimmed to the last sample above -60 dBFS plus 5 ms, capped at 650 ms.
- Noise comes from the stored seed, so live playback, WAV output, and the generated TypeScript function use the same noise pattern.
- All numeric values are clamped to safe ranges on load, share decode, mutate, and render.

### TypeScript snippet

Copy TypeScript produces a self-contained `export function playTock(ctx, when)` with no imports. The generated function sets up the same seeded noise buffer, oscillator, filter, and envelopes as the live engine. Tests check that it stays concise (15 to 22 non-empty lines) and compiles under strict TypeScript.

### Sharing and saved presets

Patch sharing uses a base64url-encoded JSON patch in the URL hash, formatted as `#patch=...`. Opening a shared link loads that patch without autoplaying. Invalid or outdated hashes fall back to Soft Tap with a visible message.

Saved presets live in `localStorage` under `tock.presets.v1`, with a limit of 24 presets. If browser storage is unavailable or full, the studio shows an error and remains usable. No patch data, analytics, or requests leave the browser.

## Browser notes

Tock needs Web Audio and `OfflineAudioContext`, and targets current versions of Chrome, Firefox, and Safari.

- No autoplay: `AudioContext` is created only after an explicit gesture such as Play, Space, or another control.
- Space ignores focus inside inputs, textareas, selects, buttons, links, switches, and tabs.
- `prefers-reduced-motion` is honored; state changes and controls remain available without movement.
- If Web Audio is unavailable, controls stay inspectable and playback or export shows an error message.

## GitHub Pages

The site is a static Vite multi-page build with `base: './'`, so assets resolve under project subpaths such as `/tock/`. The workflow at `.github/workflows/pages.yml` builds on pushes to `main` and on manual dispatch, then uploads `dist` and deploys it to Pages.

To enable it in a GitHub repository, open **Settings > Pages** and set **Source** to **GitHub Actions**. The build output is `dist`.

## Project structure

```text
index.html                  landing entry
studio/index.html           studio entry
src/
  audio/                    patch model, presets, engine, WAV, snippet, mutate, analyze
  landing/                  landing interactions, scope wiring, vendored Scroll Craft runtime
  studio/                   studio state, controls, presets, context tester, scope, export
  shared/                   DOM helpers, clipboard, storage
  styles/                   tokens, base styles, landing and studio CSS
public/
  fonts/                    self-hosted WOFF2 files and OFL license texts
  favicon.svg
  THIRD_PARTY_NOTICES.md
tests/                      Playwright engine, snippet, studio, landing, smoke, acceptance tests
.github/workflows/          GitHub Pages workflow
```

## Credits and licenses

- **Instrument Sans** and **Fragment Mono** are self-hosted under the SIL Open Font License 1.1. License texts are in `public/fonts/`.
- **Scroll Craft** runtime files are vendored unmodified from the Scroll Craft skill engine in `src/landing/vendor/`, licensed under the MIT License, Copyright (c) 2026 Nate Herk. The license and notice are in `src/landing/vendor/SCROLLCRAFT_LICENSE` and `public/THIRD_PARTY_NOTICES.md`.
- The Tock interface, audio engine, presets, and generated sounds are original to this project. There are no stock audio files, external image assets, or runtime network dependencies.

## Limits

- No backend, accounts, cloud sync, or server-side storage.
- No dark theme in 0.1.0; the light bench is the product identity.
- Mobile Safari has not been verified on a real device.
- Sound timbre is verified through browser rendering and measured duration and peak levels, not human listening tests.
- The studio and landing page keep all work on this device. Clearing browser storage removes saved presets.
