<div align="center">

# Tock

**UI micro-sounds you can shape, test, and ship.**

[Live demo](https://daydreamingprince.github.io/tock/) · [Studio](https://daydreamingprince.github.io/tock/studio/) · [Run locally](#quick-start)

[![CI](https://github.com/daydreamingprince/tock/actions/workflows/ci.yml/badge.svg)](https://github.com/daydreamingprince/tock/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-191B1A.svg)](LICENSE) [![Zero runtime dependencies](https://img.shields.io/badge/runtime%20dependencies-0-191B1A)](package.json)

</div>

[![Tock demo: the live landing bench scrolling through Arrival, Thud, and Export, then the studio loading Mechanical Click and switching to the Agent prompt export](docs/media/tock-demo.gif)](https://daydreamingprince.github.io/tock/)

## What is Tock?

Tock is a browser-only studio for short UI sounds. Shape oscillator, noise, pitch, amplitude, and filter settings, hear the patch on real controls, then take it with you as a small WAV, pasteable TypeScript, or a ready-to-paste brief for a coding agent.

There are no accounts, audio files, samples, analytics, or runtime dependencies. The code and presets are MIT licensed, and the sounds you make with Tock are yours to use in personal or commercial work without attribution.

## Quick start

Requires Node.js 20 or newer and npm.

```sh
npm install
npm run dev
```

Open `http://localhost:5173/` for the landing bench and `http://localhost:5173/studio/` for the full studio.

```sh
npm run build
npm run preview
```

## Use a sound in your project

The studio under Export generates all of the code below for the active patch. Every format is self-contained and needs no runtime dependency.

### Auto-wire

Add `data-tock` to a control and bind once. Matching elements prewarm on pointerdown and play on click with a 40 ms throttle.

```html
<button type="button" data-tock>Save changes</button>
```

```ts
import { bindTock } from './tock';

const unbind = bindTock();
// Call unbind() when the page or component unmounts.
```

In React, bind in an effect and return the cleanup:

```ts
useEffect(() => bindTock(), []);
```

### Vanilla helper

The Vanilla helper export shares one `AudioContext` and unlocks it on first use. Pass a volume or throttle in milliseconds when you need to.

```ts
import { playTockNow } from './tock';

await playTockNow();
await playTockNow(1, 40);
```

### Pure function

The Function export is `playTock(ctx, when)` for projects that already own an `AudioContext`.

```ts
import { playTock } from './tock';

playTock(ctx, ctx.currentTime);
```

### Agent prompt

Open the [studio](https://daydreamingprince.github.io/tock/studio/), select a sound, choose **Agent prompt** under Export, and copy the brief. Paste it into Claude Code, Codex, Cursor, v0, or another coding agent.

The prompt includes the exact Auto-wire helper for the clamped patch, `data-tock` usage, the React effect note, and wiring guardrails. The embedded TypeScript is compiled in the test suite under strict settings.

## For vibe coders and coding agents

The Agent prompt export carries the wiring rules with the sound itself. It asks the agent to:

- Attach the sound to one meaningful event, not every click.
- Never play sounds on hover, typing, scrolling, or for every streamed token.
- Keep visible text or an icon as the primary signal, with sound as a supplement.
- Start audio only after a user gesture and respect any mute or volume preference.
- Keep the throttle for rapid clicks and clean up listeners on unmount.

## Presets

Sixteen starter presets come in two sets. Search by name or tag, filter by set or category, and pair Toggle On with Toggle Off.

### Bench

| Preset | Use it for |
| --- | --- |
| Soft Tap | Small confirmations and gentle taps. |
| Mechanical Click | Key presses and deliberate button clicks. |
| Toggle On | A switch or setting turning on. |
| Toggle Off | A switch or setting turning off. |
| Success Chime | An action that succeeds or finishes well. |
| Error Thud | A form or action that fails and needs attention. |
| Subtle Pop | Lightweight toggles and quick state flips. |
| Notification Ping | Incoming notifications that are not urgent. |

### Everyday

| Preset | Use it for |
| --- | --- |
| Copy Tick | Text copies to the clipboard. |
| Send Whoosh | A message or form finishes sending. |
| Tab Switch | Switching tabs or views. |
| Checkmark | A task or step is marked complete. |
| Warning Tap | Something needs attention before continuing. |
| Delete Snap | An item is removed or discarded. |
| Focus Tick | A field gains focus or a new step begins. |
| Message Drop | A new message lands in the inbox. |

## Why Tock?

| | Recorded sound packs | Fixed runtime sound libraries | Tock |
| --- | --- | --- | --- |
| Fixed catalog ready now | Yes | Yes | Yes, 16 presets plus editing |
| Design a custom sound | No | Rarely, not a visual patcher | Yes, synthesis controls and Mutate |
| Test on real UI controls | No | Sometimes | Yes, Test in context |
| Exact code or agent export | No | Runtime API only | Function, Vanilla helper, Auto-wire, Agent prompt, JSON |
| Tiny WAV download | Yes | No | Yes, trimmed 16-bit mono |
| Share a patch by URL | No | No | Yes, `#patch=` link |
| Runtime dependencies | Varies | Varies (often zero) | Zero |
| Shipped audio assets | Yes | Sometimes | None |

Fixed libraries are a good choice when you want a ready catalog and nothing else. Tock is for shaping your own sound and shipping it with the code or brief that wires it in.

## Features

- 16 semantic presets in Bench and Everyday sets with search, set and category filters, active blurb, and use-when line.
- Synthesis controls for waveform, oscillator and noise level, pitch drop, filter type and cutoff, Q, attack, decay, release, length, and gain.
- Deterministic noise seed, so live playback, WAV export, and generated code match.
- Live scope with envelope trace and measured length and peak readouts, plus a Test in context panel with real controls, quiet mode, and saved-note state.
- Undo, redo, revert to baseline, and A/B compare.
- Mutate for a nearby variation in safe ranges without playing it for you.
- Preview volume and mute, separate from patch gain, plus a Space-to-play preference.
- Sticky mobile transport for playback and export on small screens, and a full shortcuts dialog.
- Five export formats: Function, Vanilla helper, Auto-wire, Agent prompt, and JSON.

## Audio details

- Signal path: oscillator plus seeded noise into a shared filter, then the amplitude envelope and master gain. Live playback and offline rendering use the same graph.
- WAV export: 44.1 kHz mono 16-bit PCM, trimmed to the last sample above -60 dBFS plus 5 ms, capped at 650 ms.
- Live voices: capped at 6 active voices with cleanup when each ends.
- Gesture and prewarm: the audio context is created only after an explicit gesture, with prewarm on pointerdown or keydown and no audio scheduled until you trigger it.
- Preview mute and volume affect monitoring only. Exported audio keeps the patch gain.
- Storage: saved presets in `localStorage` under `tock.presets.v1` (up to 24), preferences under `tock.prefs.v1`.
- Sharing: base64url-encoded JSON patch in `#patch=...`. Shared links load without autoplay, and no patch data leaves the browser.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play the active patch (when enabled) |
| `1` to `8` | Load Bench presets 1 to 8 |
| `M` | Mutate |
| `R` | Revert to baseline |
| `Cmd/Ctrl+Z` | Undo |
| `Shift+Cmd/Ctrl+Z` | Redo |
| `?` | Open or close the shortcuts sheet |
| `Esc` | Close the shortcuts sheet |

Shortcuts pause while typing in a field or while the shortcuts dialog is open. Space can be turned off under the Play trigger, and that preference is respected on the landing page too.

## Develop and test

```sh
npm run typecheck
npm run build
npm run test:e2e
```

Install browsers once with `npx playwright install chromium webkit`. The suite has 93 tests: 91 in Chromium and 2 focused cross-browser tests in WebKit. They cover the audio engine, export formats and compiled helpers, studio controls, undo and history, hash sharing, landing stations, the `/tock/` base path, launch file and metadata checks, and the WebKit cross-browser flow.

CI runs typecheck, build, and the Chromium plus WebKit suites on pushes to `main` and on pull requests through `.github/workflows/ci.yml`.

Lighthouse local mobile lab run on 2026-12-18: 100 in Performance, Accessibility, Best Practices, and SEO on both `/` and `/studio/`. These are local lab numbers, not field data.

## Deploy on GitHub Pages

The included workflow at `.github/workflows/pages.yml` builds on pushes to `main` and on manual dispatch, then deploys `dist`. In a GitHub repository, open **Settings > Pages** and set **Source** to **GitHub Actions**. The Vite build uses a relative base so both pages resolve under `/tock/`. The live demo URL works once Pages is enabled after the first push.

## Project structure

```text
index.html                  landing entry
studio/index.html           studio entry
src/
  audio/                    patch, presets, engine, analyze, mutate, snippet
  studio/                   main, scope, context-tester, history, hash-sync, render-cache
  landing/                  main and vendored Scroll Craft runtime
  shared/                   dom, clipboard, storage, prefs
  styles/                   tokens, base, landing, studio
public/
  fonts/                    self-hosted WOFF2 files and OFL texts
  favicon.svg
  robots.txt
  social-preview.png
  THIRD_PARTY_NOTICES.md
tests/                      Playwright specs for audio, exports, studio, landing, cross-browser, acceptance
.github/workflows/          ci.yml and pages.yml
docs/media/                 demo GIF
```

## Credits and license

- **License:** MIT for Tock code and presets. See [LICENSE](LICENSE).
- **Your sounds:** sounds you create with Tock can be used in personal or commercial projects without attribution.
- **Fonts:** Instrument Sans and Fragment Mono are self-hosted under the SIL Open Font License 1.1. License texts are in `public/fonts/`.
- **Scroll Craft:** runtime files are vendored unmodified from the Scroll Craft skill engine in `src/landing/vendor/`, MIT License, Copyright (c) 2026 Nate Herk. The license and notice are in `src/landing/vendor/SCROLLCRAFT_LICENSE` and `public/THIRD_PARTY_NOTICES.md`.
- **Original work:** the Tock interface, audio engine, presets, and generated sounds are original. There are no stock audio files, external image assets, or runtime dependencies.

## Limits

- No accounts, cloud sync, or dark theme. The light bench is the product identity.
- Not a DAW or a fixed sound library. It is a studio for short interface sounds.
- Tested in headless Chromium and focused WebKit, not on real phones or with screen readers.
- Audio behavior is verified with measurements and browser tests, not human listening tests for every preset.
- Lighthouse numbers are local lab runs, not field data, and the live demo depends on GitHub Pages being enabled after the first push.

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and PR guidelines and [CHANGELOG.md](CHANGELOG.md) for release history. If Tock saves you time, a star helps other developers find it.
