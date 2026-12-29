# Picardysound — Pocket groovebox

Picardysound is a small, warm, tactile groovebox that lives in the browser: a tile sequencer with ten rows, loops of 1, 2 or 4 bars, eighteen playable voices, per-row mute, contextual tuning, and shareable loops. Paint a beat, swap any row into a house kit staple or a soft synth, tune it by semitones or tone steps, and let the loop run. Everything is synthesised in the browser with the native Web Audio API.

## Run it

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # type-check + production bundle in dist/
npm run preview   # serve the production build on http://127.0.0.1:4173
npm test          # unit tests (Vitest)
```

## How to play

- **Paint** — click, tap, or drag across the 16×10 tile board. Each row is one voice, each column is a 16th-note step grouped into four beats. Empty tiles are silent; lit tiles play.
- **Swap voices** — press the rounded voice button at the start of any row (or the `ROW` header in transposed view) to open the voice picker. Pick another instrument and the picker stays open so you can audition a few; the row's tiles stay put and recolour to match the new voice. The library has 18 voices in three groups:
  - **House kit** — House Kick, Hand Clap, Closed Hat, Open Hat, Acid Bass, House Organ, Rave Stab
  - **Keys & synth** — Soft Kalimba, Soft Bells, Felt Piano, Muted Guitar, Soft Pad, Breath Pad, Ambient Drone, Lo-fi Bass
  - **Perc & texture** — Rain Texture, Subtle Shaker, Rim Click
- **Mute a row** — press `M` beside any row (or **Mute** inside that row's picker). A muted row keeps its tiles lit and its voice, but is skipped during playback and previews. The header shows how many rows are muted.
- **Tune** — click a tile, its row's note pill, or a row header to select it, then use the dark control deck's **Tune** module. Choose **Instrument** to transpose an entire row or **Tile** to layer a per-tile override on top; the single knob, ± buttons and **Reset** act on the active scope only. Pitched voices move in semitones; noise and texture voices treat the offset as tone/filter steps. Coral row notes mark row tuning, coral tile corners mark per-tile overrides, and the header counts what is tuned. `Shift`/`Alt`-click a tile to select it without toggling.
- **Bars & feel** — pick a loop length of 1, 2 or 4 bars above the tiles; growing the loop repeats what's there. Number tabs choose the bar you're editing, with a yellow ring on the one playing. **Swing** sits under the tempo.
- **Key & chords** — choose a note and scale and every pitched row except the kick lands in key. Your tuning isn't rewritten, so turning the scale off restores it. **Stab chord** follows the scale, or can be minor, major, or a **Picardy ending**: the last stab of the loop resolves to a major chord on the home note.
- **Control the sound** — the **Tempo** knob spans 50–128 BPM, **Level** sets master volume and master mute. On the top bar, the big play button starts and pauses the loop (stopping rewinds), the red square stops and rewinds, and the green pulse pill arms audio on first use and doubles as the master mute afterwards.
- **Shuffle** — the button above the tiles builds a fresh groove around your current row voices and picks a new tempo (clearing mutes and tuning, fully undoable).
- **Headphone cue** — the headphones button lets you hear edits before the room does. Connect two outputs, or one output with a DJ splitter cable. The room keeps playing the live loop until you press **Drop**, which swaps your edits in on the next bar. **Solo** plays only the selected row in your headphones. Two outputs needs Safari 18.4+, desktop Chrome, Edge or Firefox; the splitter should work anywhere.
- **Tools** — the hamburger opens the toolbox drawer: **Undo**/**Redo**, **Share loop**, **Clear tiles**, and a **Hover sounds** switch. Every edit is undoable.
- **Share & keep** — tiles, tuning, row voices, row mutes, tempo, master volume and hover preference autosave locally. **Share loop** copies a compact `#p=…` link that restores the pattern, tempo, row voices, mutes and tuning on another device while keeping that device's own volume.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Space` | Play / pause the loop (or activate a focused button) |
| `←` `→` `↑` `↓` | Move focus through tiles (direction follows the board orientation) |
| `Home` / `End` | Jump to the first / last step |
| `Enter` / `Space` on a tile | Toggle the focused tile |
| `Shift` + click a tile | Select it for tuning without toggling |
| Arrow keys on a knob | Adjust tempo, pitch or volume |
| `Cmd/Ctrl + Z` | Undo |
| `Shift + Cmd/Ctrl + Z` or `Cmd/Ctrl + Y` | Redo |
| `M` | Mute / unmute master sound |
| `D` | Drop your edits to the room (cue on) |
| `F` | Full screen |
| `?` | Open the field guide |
| `Esc` | Close the field guide, toolbox drawer or voice picker |

Inside the open voice picker, `↑`/`↓`/`Home`/`End` move between voices and `Enter` picks the focused one. Tab focus is trapped in the drawer, the field guide and the picker, and returns to where it opened from when they close.

## Layout & responsiveness

- **Top bar** — cream device strip with the brand, the olive **EDIT ROW/TILE** pill (toggles tuning scope), the arm/mute pulse pill, stop square and round play button, plus the hamburger, **GUIDE** pill and headphones button.
- **Board** — 16-column × 10-row grid on desktop and larger screens. On portrait tablets and phones (up to 860px) and very narrow landscape screens (under 600px) it transposes to 10 voice columns × 16 step rows grouped by beat; the header row selects a voice and a compact row inspector below offers the voice picker, mute toggle and pitch readout. Landscape phones from 600px keep the 16-column board, compacted so the whole loop fits above the fold with the deck below.
- **Control deck** — a near-black panel with minimal rotary knobs (real native range inputs layered under SVG arcs), tick marks, indicator dots and mono readouts. It sits under the board in a four-module row on desktop and collapses to a 2×2 grid on narrow screens.
- **Voice picker** — a floating popover anchored to the row on desktop/landscape, and a bottom sheet on screens 620px and below. The field guide and toolbox drawer also adapt to small viewports.
- **Touch** — taps toggle tiles on release; vertical swipes over the board scroll the page without painting, so you never place accidental notes while scrolling. The top bar stays sticky while the board scrolls.

## Design & tech

- **Stack:** Vite, React 19, TypeScript (strict), plain CSS, `lucide-react`, Fontsource (Manrope Variable + DM Mono), `vite-plugin-pwa`.
- **Audio:** `src/audio/engine.ts` synthesises all 18 voices procedurally (oscillators, filtered noise, waveshaping, generated reverb impulse) behind a reverb bus → compressor limiter → master gain → analyser. Playback uses a look-ahead scheduler (worker ticker + `AudioContext` clock) and a rAF playhead; muted rows are skipped at trigger time. Previews are rate-limited and deduped; noise/texture voices repurpose pitch offsets as cutoff movement.
- **State:** `src/lib/state.ts` defines the v3 pattern snapshot (`tiles`, `rowPitch`, `cellPitch`, `rowInstruments`, `rowMuted`, `bpm`, `swing`, `key`, `scale`, `chord`), app state (`volume`, `hoverSound`), validation/coercion for stored data and the compact binary base64url share codec (version 3; version 2 links still open). Stored data lives under `picardy-state-v3`, and older `grooveby-state-v2` saves load automatically. `usePatternHistory` provides gesture-aware undo/redo (80 entries, coalescing for knob ramps) and includes voices and mutes in its pattern key.
- **PWA:** installable manifest, generated service worker precaching the app shell and assets for offline use, app icons and favicon.
- **Accessibility:** native buttons with `aria-pressed` state and descriptive tile labels, roving tab index, visible focus rings, labelled sliders with value text, live pitch readouts and toasts, focus-trapped dialogs (field guide, drawer, picker, row inspector relationship), `Esc` handling with focus restoration, and reduced-motion support.

## Project layout

```
src/
  App.tsx                 orchestration, picker/mute/shuffle/share, previews, shortcuts
  main.tsx                entry point + font imports
  styles.css              cream/dark design system, board, deck, picker, drawer, responsive rules
  audio/
    engine.ts             Web Audio graph + 18 procedural voices
    theory.ts             pitch, Hz, signed offset helpers
  components/
    Board.tsx             standard + transposed tile grids, row headers, inspector
    Controls.tsx          ControlDeck: SVG knobs, scope switch, monitor
    InstrumentPicker.tsx  voice popover / bottom sheet with mute toggle
    ToolsDrawer.tsx       hamburger toolbox drawer
    InfoModal.tsx         field guide dialog
  data/
    instruments.ts        the 18-voice library, defaults, pitch/cutoff helpers
    shuffle.ts            instrument-aware shuffle generator + tempo picker
  hooks/
    useSequencer.ts       look-ahead scheduler and playhead
    usePatternHistory.ts  undo/redo, gestures, coalescing
    useMediaQuery.ts      responsive board switch
  lib/
    state.ts              v3 storage schema, coercion, share codec
    ticker.ts             worker-backed interval with fallback
```

## Tests

`npm test` covers the share codec (round trips, zero-offset normalisation, damaged tokens, rejected versions/voices/mute bits/lengths), stored-state coercion, the instrument-aware shuffle generator invariants, and pitch/format helpers with the full voice library. Interaction flows (painting, drag and touch scrolling, voice picking and auditioning, row and master mutes, contextual tuning, knobs, undo/redo, shuffle, share links, persistence, drawer and modal focus traps, transposed inspector, landscape layouts, offline load) were verified end-to-end in Chrome during development.

## Notes

- The app needs a user gesture before audio can start. The pulse pill shows **ARM** until the first click, tap or key press; pressing it, playing, hovering a tile or touching any control unlocks the AudioContext.
- Nothing leaves the browser: storage is local, and share links keep the pattern in the URL fragment (`#p=…`). A visit with a shared link loads that loop, shows a confirmation toast, strips the fragment, and saves the loop locally; a damaged link leaves your saved loop untouched and says so.
