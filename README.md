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
- **Swipe to tune** — drag a lit tile up or down to change its note, one note per notch. On layouts that scroll, hold the tile first. `Alt` + `↑`/`↓` does the same from the keyboard. With cue on, only you hear it until you drop.
- **Perform** — hold a loop key (1 bar down to 1/4 beat) to repeat that zone; let go and playback lands on the beat it would have reached. Hold Echo, Space, No bass or Grit, and turn the Filter from dark to bright. **Keep on** makes the keys stay down. None of this is saved into the loop, and with cue on it only affects the room.
- **Pads** — one pad per row, also on keys `1`–`0`. **Record** writes hits to the nearest step with a click to follow, and one undo removes the take.
- **Swap voices** — press the rounded voice button at the start of any row (or the `ROW` header in transposed view) to open the voice picker. Pick another instrument and the picker stays open so you can audition a few; the row's tiles stay put and recolour to match the new voice. The library has 18 voices in three groups:
  - **House kit** — House Kick, Hand Clap, Closed Hat, Open Hat, Acid Bass, House Organ, Rave Stab
  - **Keys & synth** — Soft Kalimba, Soft Bells, Felt Piano, Muted Guitar, Soft Pad, Breath Pad, Ambient Drone, Lo-fi Bass
  - **Perc & texture** — Rain Texture, Subtle Shaker, Rim Click
- **Mute a row** — press `M` beside any row (or **Mute** inside that row's picker). A muted row keeps its tiles lit and its voice, but is skipped during playback and previews. The header shows how many rows are muted.
- **Tune** — click a tile, its row's note pill, or a row header to select it, then use the dark control deck's **Tune** module. Choose **Instrument** to transpose an entire row or **Tile** to layer a per-tile override on top; the single knob, ± buttons and **Reset** act on the active scope only. Pitched voices move in semitones; noise and texture voices treat the offset as tone/filter steps. Coral row notes mark row tuning, coral tile corners mark per-tile overrides, and the header counts what is tuned. `Shift`/`Alt`-click a tile to select it without toggling.
- **Bars & feel** — pick a loop length of 1, 2 or 4 bars above the tiles; growing the loop repeats what's there. Number tabs choose the bar you're editing, with a yellow ring on the one playing. **Swing** sits under the tempo.
- **Key & chords** — choose a note and scale and every pitched row except the kick lands in key. Your tuning isn't rewritten, so turning the scale off restores it. **Stab chord** follows the scale, or can be minor, major, or a **Picardy ending**: the last stab of the loop resolves to a major chord on the home note.
- **Control the sound** — the **Tempo** knob spans 50–128 BPM, **Level** sets master volume and master mute. Play starts and pauses the loop; the square stops and rewinds.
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

- **Header** — transport, Shuffle, the loop screen, loop length, Cue, guide and tools. The screen shows the whole loop; press a bar to edit it. With cue on it shows two lines: Room and You.
- **Board** — 16 steps × 10 sounds. On portrait screens up to 860px it turns: sounds across, time down.
- **Deck** — three tabs, Sound, Perform and Pads, on one strip you can swipe sideways. On narrow screens each panel is its own stop.
- **Outline and fill** — an outlined tile is placed; a filled one is sounding.
- **Colour** — amber is drums, red is bass, violet is keys, teal is texture. Everything else is neutral.

## Design & tech

- **Stack:** Vite, React 19, TypeScript (strict), plain CSS, `lucide-react`, Fontsource (Archivo Variable), `vite-plugin-pwa`.
- **Audio:** `src/audio/engine.ts` synthesises all 18 voices procedurally (oscillators, filtered noise, waveshaping, generated reverb impulse) behind a reverb bus → compressor limiter → master gain → analyser. Playback uses a look-ahead scheduler (worker ticker + `AudioContext` clock) and a rAF playhead; muted rows are skipped at trigger time. Previews are rate-limited and deduped; noise/texture voices repurpose pitch offsets as cutoff movement.
- **State:** `src/lib/state.ts` defines the v3 pattern snapshot (`tiles`, `rowPitch`, `cellPitch`, `rowInstruments`, `rowMuted`, `bpm`, `swing`, `key`, `scale`, `chord`), app state (`volume`, `hoverSound`), validation/coercion for stored data and the compact binary base64url share codec (version 3; version 2 links still open). Stored data lives under `picardy-state-v3`, and older `grooveby-state-v2` saves load automatically. `usePatternHistory` provides gesture-aware undo/redo (80 entries, coalescing for knob ramps) and includes voices and mutes in its pattern key.
- **PWA:** installable manifest, generated service worker precaching the app shell and assets for offline use, app icons and favicon.
- **Accessibility:** native buttons with `aria-pressed` state and descriptive tile labels, roving tab index, visible focus rings, labelled sliders with value text, live pitch readouts and toasts, focus-trapped dialogs (field guide, drawer, picker, row inspector relationship), `Esc` handling with focus restoration, and reduced-motion support.

## Project layout

```
src/
  App.tsx                 orchestration, picker/mute/shuffle/share, previews, shortcuts
  main.tsx                entry point + font imports
  styles.css              console design system, board, deck, picker, drawer, responsive rules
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

- The app needs a user gesture before audio can start. The first click, tap or key press anywhere unlocks it.
- Nothing leaves the browser: storage is local, and share links keep the pattern in the URL fragment (`#p=…`). A visit with a shared link loads that loop, shows a confirmation toast, strips the fragment, and saves the loop locally; a damaged link leaves your saved loop untouched and says so.
