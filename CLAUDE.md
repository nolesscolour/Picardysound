# Picardysound — working notes for Claude

Picardysound (formerly Grooveby) is a browser-based "pocket groovebox": a 10-row tile sequencer with 1, 2 or 4 bars of 16 steps, with 18 procedural Web Audio voices, per-row instrument selection, per-row mute, contextual row/tile tuning, a dark console UI, shareable links, autosave, and offline PWA support. Vite + React 19 + TypeScript (strict) + plain CSS.

## Commands

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # tsc --noEmit && vite build (PWA service worker generated)
npm run preview   # http://127.0.0.1:4173 serves dist/
npm test          # vitest run (state/share codec, shuffle, theory helpers)
```

No linter is configured. `npm run build` is the type-check gate.

## Architecture map

- `src/App.tsx` — all orchestration: state/history wiring, audio arming + previews, tile/pointer/keyboard handlers, picker/mute/shuffle/share handlers, global shortcuts, top bar, toast, `ControlDeck`/`InstrumentPicker`/`ToolsDrawer`/`InfoModal` mounting.
- `src/components/Board.tsx` — standard 10×16 board and transposed board (10 columns × 16 steps) with row headers, note pills, `M` mute buttons, row inspector, roving tile focus.
- `src/components/Controls.tsx` — `ControlDeck`: Tempo, Tune (Instrument/Tile scope knob, ± nudge buttons, Reset), Level (volume + master mute), Key (note, scale, stab chord); swing sits under Tempo. Knobs are SVG dials with overlaid native `<input type="range">` for pointer + keyboard accessibility.
- `src/components/InstrumentPicker.tsx` — portal popover anchored to the row (bottom sheet ≤620px), stays open on selection for auditioning, includes mute toggle + Done, arrow/Home/End navigation, Tab trap, Esc close, focus restore. Muted rows do not audition.
- `src/components/ToolsDrawer.tsx` — hamburger drawer: Undo/Redo, Share loop, Headphone cue, Clear tiles, Hover sounds switch, audio status, focus trap.
- `src/components/InfoModal.tsx` — field guide dialog (focus trap, Esc, backdrop close).
- `src/data/instruments.ts` — 18 voices across `house` (kick, clap, hat, ohat, acid, organ, stab), `synth` (kalimba, bells, piano, guitar, pad, breath, drone, bass), `texture` (rain, shaker, rim). `ROWS = 10`, `DEFAULT_ROW_INSTRUMENTS = [kick, clap, hat, acid, organ, stab, kalimba, piano, rain, shaker]`, `DEFAULT_BPM = 106`, `PITCH_RANGE = 12`. Pitched voices use semitones; noise/texture voices treat offsets as filter-cutoff/tone steps.
- `src/data/shuffle.ts` — instrument-aware shuffle generator (`stepsFor(kind)`), `generateShuffleSteps`, `patternFromShuffle`, `SHUFFLE_TEMPOS = [88, 96, 102, 106, 112, 118, 122]`. Shuffle keeps row voices, clears mutes + tuning, replaces tiles.
- `src/audio/engine.ts` — Web Audio graph and all 18 procedural voices; `trigger(kind, offset, when, stepDur, velocity)` and `triggerPreview(kind, offset, stepDur, velocity)` take `InstrumentKind`, not row index. Previews are rate-limited/deduped. Reverb bus → compressor → master gain → analyser.
- `src/audio/theory.ts` — `clamp`, `midiToFreq`, `midiToName`, `formatHz`, `formatSigned`.
- `src/hooks/useSequencer.ts` — look-ahead scheduler (worker ticker from `lib/ticker.ts` + AudioContext clock) and rAF playhead; skips `rowMuted` rows, resolves the instrument per row from `pattern.rowInstruments`.
- `src/hooks/usePatternHistory.ts` — gesture-aware undo/redo (80 entries, coalescing for knob ramps); `patternKey` includes `rowInstruments` and `rowMuted`. Call `endGesture()` before discrete undo/redo.
- `src/hooks/useMediaQuery.ts` — board orientation switch.
- `src/lib/state.ts` — v2 schema, coercion, persistence, binary share codec.
- `src/styles.css` — the entire design system (~3600 lines) and responsive rules.

## State & share invariants (`src/lib/state.ts`)

- `PatternSnapshot = { tiles: boolean[10][16×bars], rowPitch: number[10], cellPitch: (number|null)[10][16×bars], rowInstruments: InstrumentKind[10], rowMuted: boolean[10], bpm, swing (50–75), key (0–11), scale, chord }`. Bars (1, 2, 4) are implied by row length: use `stepsIn`/`barsIn`/`withBars`. `STEPS` means steps per bar.
- Key, scale and chord apply at play time in `resolveNote` (`lib/layers.ts`, theory in `audio/harmony.ts`); stored offsets are never rewritten. Show and play notes through `resolveNote`, not raw offsets. The kick ignores the scale.
- `AppState` adds `volume` (default `0.68`) and `hoverSound` (default `true`).
- `STORAGE_KEY = 'picardy-state-v3'`, falling back to `LEGACY_STORAGE_KEY = 'grooveby-state-v2'` on read. Missing feel fields load as straight swing and scale `free`, so old loops sound unchanged; autosave writes the whole `AppState` via effect in `App.tsx`.
- BPM bounds `BPM_MIN = 50`, `BPM_MAX = 128`; out-of-range values clamp.
- Share codec version `3`; version 2 links still decode. Byte layout: `[version, bpm, swing, key, scaleIndex, chordIndex, bars, rowPitch×10 (offset + 12), tiles (2 bytes per bar)×10, instrumentIndex×10, mute bits (2 bytes LE), overrideCount (2 bytes LE), (row, step, offset+12)×n]`. `SCALES`, `CHORD_MODES` and `INSTRUMENTS` order is part of the format: append only → base64url `#p=…`. Decode rejects wrong version, bad instrument index, invalid mute bits, bad length, missing terminator. Zero tile overrides are normalised away. Share link restores pattern snapshot only; local volume and hover preference stay device-local. On boot the hash is parsed, saved locally, and stripped with `history.replaceState`; a damaged hash shows a toast and keeps the saved loop.
- Deliberately removed from v1: focus timer/session, presets, chime, `formatCountdown`, `useFocusTimer`, `presets.ts`, `MobileDeck`, left tool rail. `coerceAppState` ignores legacy `presetId`/`durationMin`. Do not reintroduce them; tests assert their absence.
- Share links are origin-relative (`window.location.origin + pathname + search + #p=…`).

## Headphone cue (live / draft)

- `engine.ts` has two buses: `live` (room) and `cue` (headphones), each a full mix with its own reverb and limiter. `trigger`/`triggerPreview` take a `bus` argument, default `live`. Master mute affects `live` only.
- `hooks/useCue.ts` owns the state. Cue off: edits go straight to the room. Cue on: the edited pattern (undo history, autosave, share) is the draft, and `live` is a frozen copy until a drop. Drops commit in `onBar`, just before step 0 is scheduled. Both layers run at the live tempo.
- `connectCue` must be called directly in a click and must call `setSinkId` before any `await`; Safari rejects it otherwise.
- Room and headphones may never share a device. If headphones vanish, the cue goes silent; it must never fall through to the room.
- `audio/outputs.ts` handles permission: `selectAudioOutput` in Firefox, a brief mic grant elsewhere (released immediately).
- `lib/layers.ts` decides what each bus plays; `lib/stepClock.ts` advances time and flags steps missed during a stall so they are skipped, not burst. Both are pure and tested in `lib/cue.test.ts`.

## Perform and pads

- `components/Deck.tsx` is a scroll-snap strip with three `.page` children (`ControlDeck`, `PerformPage`, `PadsPage`). At ≤960px `.page` becomes `display: contents`, so each `.mod` is a snap stop. Add a panel by adding a `.mod` to a page.
- `lib/roll.ts`: looping a zone only remaps which step the room plays. The clock never stops, which is what makes release land on the right beat. `useSequencer` exposes `playhead` (true) and `livePlayhead` (remapped).
- `audio/roomFx.ts` sits on the `live` mix before the limiter. The cue mix has none, so headphones stay clean.
- Recording uses `nearestStep()`, corrected for output latency. Playback effects that react to `isPlaying` must check `recordingRef`, because it is set before the `recording` state.
- Outline = placed, fill = sounding. Keep that for any new tile or pad state.

## Audio arming rules

- Browsers require a gesture. `engine.unlock()` runs on the first pointer or key gesture anywhere.
- If every sounding tile disappears or every unmuted row is muted while playing, playback pauses cleanly with a toast (`Loop paused — no unmuted notes left.`).
- Adding a voice: add id to `InstrumentKind`, entry to `INSTRUMENTS`, `stepsFor` case in `shuffle.ts`, engine voice in `audio/engine.ts`, and ensure `describeOffset`/`velocityFor` handle it. Update `theory.test.ts` counts.

## UI & responsive rules

- Look: a near-black console with square edges and light from above. Tokens sit at the top of `src/styles.css`. Neutral bone marks active controls. **Colour only ever means sound family** (`FAMILY_COLORS` in `data/instruments.ts`): never use those four for interface states.
- Font is Archivo Variable (width axis). `Lettering.tsx` draws the readouts and wordmark as strokes; add a glyph there before showing a new character.
- `LoopScreen` replaces bar tabs and shows Room/You lines while cue is on. `BarSlider` is the standard slider.
- Tile gestures (`handleTilePointerDown` in `App.tsx`, maths in `lib/swipe.ts`): tap toggles; vertical drag on a lit tile tunes it; horizontal drag on a lit tile erases; dragging from an empty tile paints. Where the page scrolls (`touch-action` is not `none`), touch needs a 220 ms hold before tuning, and quick swipes scroll.
- Steps taken inside one gesture must read state from the `applyPattern` updater, not `patternRef`, which only updates on render.
- Board transposes via `useMediaQuery('(max-width: 860px) and (orientation: portrait), (max-width: 599px) and (orientation: landscape)')`. Transposed view has a row inspector with voice picker, mute, note readout; live pitch tuning happens in the deck's Tune module after selecting a header/row.
- Picker becomes a bottom sheet at ≤620px; deck collapses to 2×2 grid on narrow screens; `@media (max-width: 380px)` compacts deck/top bar; `@media (max-height: 540px) and (orientation: landscape)` compacts the standard board so it fits above the fold at 844×390 and 667×375 (deck scrolls below); ≤599px landscape hides brand text and GUIDE pill.
- Touch: pointer handling in `App.tsx` + `Board.tsx` distinguishes taps from swipes (vertical swipes scroll, never paint); top bar is sticky ≤620px. Keep this working if touching tile handlers.
- Accessibility: native buttons, `aria-pressed` states, roving tab index on tiles, visible `:focus-visible` rings, labelled range inputs with `aria-valuetext`, live regions for tuning/toasts, focus-trapped dialogs with focus restore. Shortcuts: `Space` play/pause (ignored when a focused button handles it via `:focus-visible`), arrows/Home/End/Enter on tiles, Shift/Alt-click selects without toggling, Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z or Ctrl+Y redo, `M` master mute, `?` guide, Esc closes dialogs/drawer/picker. Global shortcuts are disabled while guide/drawer/picker is open.

- Layout is full-window: no outer card. From 861px wide and 660px tall the ten rows share the spare height (28px minimum). `F` toggles browser full screen.

## Persistence, PWA, metadata

- `index.html`: title `Picardysound — Pocket groovebox`, theme-color `#08090a`, meta/OG descriptions, favicon `/favicon.svg`, apple-touch-icon `/icon-192.png`.
- `vite.config.ts`: `VitePWA` manifest name `Picardysound — Pocket Groovebox`, short_name `Picardysound`, theme and background `#08090a`, icons 192 + 512 (any + maskable). Workbox precaches js/css/html/svg/png/woff2; offline app shell verified.
- `public/favicon.svg` and the PNG icons show four rising blocks in the family colours.
- `package.json` name `picardysound`.

## Gotchas

- The folder is a git repo with an initial baseline commit; commit changes with clear messages.
- `.preview/` is pre-existing and must not be modified or committed (it is git-ignored).
- No test runner for DOM/audio exists in the repo; `npm test` is pure unit tests. End-to-end checks were run with ad-hoc Playwright + local Chrome. After changes, at minimum run `npm test` and `npm run build`, and manually verify the dev server in a browser at desktop, 390px portrait, 320px portrait, and 844×390 landscape.
- `dist/` is the build output; rebuild before checking `npm run preview` because preview serves `dist/` from disk.
- The share codec is binary and versioned — bump `SHARE_VERSION` / add migration rather than silently changing the byte layout.
