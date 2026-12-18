# Changelog

All notable changes to Tock are recorded here. Versions use plain semantic versioning.

## [0.2.0] - 2026-12-18

### Added

- Semantic 16-preset library split into Bench and Everyday sets, with search plus set and category filters.
- Undo, redo, revert, and A-B compare in the studio.
- Preview volume and mute controls, plus a stored Space-to-play preference.
- Sticky mobile transport so playback and export stay reachable on small screens.
- Audio prewarm and recovery from Safari interrupted audio contexts.
- Export tabs for Function, Vanilla helper, Auto-wire, Agent prompt, and JSON.
- Shortcuts dialog and keyboard shortcuts for common studio actions.
- Alcove-inspired landing shell with a live bench window, feature stations, close block, and footer.
- Lazy-loaded Scroll Craft runtime for the landing page.
- Hero play control and updated arrival copy.
- Metadata, Open Graph, Twitter, speculation rules, and `robots.txt`.
- Focused WebKit cross-browser test coverage.

### Changed

- Debounced hash writer and render cache reduce redundant work while editing.
- Landing and studio performance and accessibility fixes through the v0.2 QA pass: Lighthouse 100 in performance, accessibility, best practices, and SEO on both pages in local mobile lab runs on 2026-12-18.

### Fixed

- Safari interrupted audio contexts now recover instead of staying silent.
- Rapid hash updates no longer grow browser history.
- Export helper copy now matches the active export format.

## [0.1.0] - 2026-12-17

### Added

- Initial release: browser-only Tock studio with Web Audio synthesis controls, live scope, context tester, WAV export, TypeScript function export, URL patch sharing, and the bench landing page.
