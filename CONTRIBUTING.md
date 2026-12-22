# Contributing to Tock

Issues and pull requests are welcome. Bug reports, preset ideas, and small fixes are all useful.

## Set up locally

```sh
npm install
npm run dev
```

Open `http://localhost:5173/` for the landing page and `http://localhost:5173/studio/` for the studio.

## Checks

```sh
npm run typecheck
npm run build
npm run test:e2e
```

The test suite runs every spec in Chromium and a focused cross-browser spec in WebKit. Install browsers once with `npx playwright install chromium webkit` (add `--with-deps` on Linux if system libraries are missing).

## Guidelines

- Keep Tock at zero runtime dependencies unless a proposal is discussed in an issue first.
- Keep public copy plain. No em dashes, no hype words, no fake metrics or UI.
- Only contribute audio, presets, fonts, and design work that you made or that has a clear compatible license with its notice included.
- Send small, focused pull requests. One change per pull request is easier to review and test.
- Report bugs with steps to reproduce, what you expected, what happened, and your browser and version.
- Include a test when you change audio, export, or UI behavior.
