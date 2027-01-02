# Picardysound — working notes for Claude

Picardysound (formerly Grooveby) is a browser-based "pocket groovebox": a 10-row tile sequencer with 1, 2 or 4 bars of 16 steps, up to 16 layers of held notes under it, 16 tunable pads, 109 procedural Web Audio voices, per-row instrument selection, per-row mute, contextual row/tile tuning, a dark console UI, shareable links, autosave, and offline PWA support. Vite + React 19 + TypeScript (strict) + plain CSS.

## Commands

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # tsc --noEmit && vite build (PWA service worker generated)
npm run preview   # http://127.0.0.1:4173 serves dist/
npm test          # vitest run (state, share codec, layers, cue, recordings, keys, theory)
```

No linter is configured. `npm run build` is the type-check gate.

## Architecture map

- `src/App.tsx`: state and history wiring, page (`beat`/`layers`/`piano`/`pads`) and panel state, previews, shortcuts, header, dock.
- `src/components/Home.tsx`: the way in. Shows when the app is opened, not on a refresh (`picardy-inside` in sessionStorage), and always for a shared link. The console stays mounted but `hidden` behind it, and shortcuts are off. The wordmark and Tools lead back.
- `src/components/Board.tsx`: tile board. One DOM for both directions; `.is-tall` turns the grid on its side in CSS. Rows are memoised.
- `src/components/LanesView.tsx`: the Layers page (called lanes in code). Starts empty; `+` adds a layer (up to 16) on the home note, `LaneMenu.tsx` holds its options and Delete. Rules live in `lib/lanes.ts`. Keep lines at least 38px tall: the owner plays this on an iPad.
- `src/components/PianoView.tsx`, `lib/piano.ts`: the piano roll, one sound, every pitch its own row. See Piano below.
- `src/hooks/useTimeline.ts`, `src/components/Timeline.tsx`: zoom, ruler, Snap and the note bar, shared by Layers and Piano. Change them once.
- `src/components/PadsView.tsx`, `hooks/usePads.ts`, `lib/pads.ts`: 16 pads, each `{kind, offset}`; Play/Tune, repeat, sets, spread, recording to the board. The bank is stored under `picardy-pads-v1`, not in the loop or share links.
- `src/components/Panel.tsx`: `SoundPanel` and `FxPanel`. Tune follows whatever is selected on the page (`tuneTarget` in `App.tsx`).
- `src/components/Slider.tsx`: the only level control. Pressing never changes a value, only dragging does. Don't bring back knobs or jump-to-press sliders; the owner found them easy to mis-hit.
- `src/components/SoundBar.tsx`: selected sound, note and mute where rows have no room for them.
- `src/components/LoopScreen.tsx`: loop overview in the dock, and the button that opens Master.
- `src/components/MasterPanel.tsx`: everything in the loop, by page. Solo lives in `App.tsx`, is never saved, and works by handing the sequencer `withSolo(pattern)`.
- `src/components/BeatBar.tsx`: New beat, which bar you're editing, and the page mute. `PageMute.tsx` is shared by every page.
- `src/components/Keyboard.tsx`, `lib/keyboard.ts`: the full keyboard on Layers and Piano. `hooks/useLooper.ts`, `lib/looper.ts`, `components/TakeStrip.tsx`: recording into a loop.
- `src/lib/mine.ts`: keeps your own loop aside when a shared link opens.
- `src/components/InstrumentPicker.tsx`: sound menu for a row, layer or pad (bottom sheet at 620px and under).
- `src/components/ToolsDrawer.tsx`, `InfoModal.tsx`, `CuePanel.tsx`, `CueStrip.tsx`: dialogs and cue.
- `src/hooks/useTileGestures.ts`: tap, paint, erase and tune on tiles.
- `src/data/instruments.ts`: 109 sounds. The first 18 (`ClassicKind`) have a hand-written voice each in `engine.ts`; the rest (`PatchKind`) are recipes in `src/audio/patches.ts`, all played by `voicePatch`. Order is the share format: append only. New drums are `pitched: false`, so the scale never retunes them. `genres` feeds the style chips in the sound menu.
- `src/data/shuffle.ts`: instrument-aware shuffle. `partOf` maps newer sounds to the older one that plays the same part (the sequencer uses it for accents too). Shuffle keeps sounds, tempo and layers.
- `src/components/NewBeatDialog.tsx`: empty or a style. The home page and Beat both open it.
- `src/lib/homeLights.ts`: the bar that runs across the home page. It must never be dark: with too little of the person's own loop it shows a house beat.
- `src/data/styles.ts`: nine whole loops, one per genre, as text. The tests check every note is in its scale and nothing was dropped.
- `src/audio/engine.ts` — Web Audio graph and all 18 procedural voices; `trigger(kind, offset, when, stepDur, velocity)` and `triggerPreview(kind, offset, stepDur, velocity)` take `InstrumentKind`, not row index. Previews are rate-limited/deduped. Reverb bus → compressor → master gain → analyser.
- `src/audio/theory.ts` — `clamp`, `midiToFreq`, `midiToName`, `formatHz`, `formatSigned`.
- `src/hooks/useSequencer.ts` — look-ahead scheduler (worker ticker from `lib/ticker.ts` + AudioContext clock) and a playhead store. What a step sounds is in `src/audio/playStep.ts`.
- `src/hooks/usePatternHistory.ts` — gesture-aware undo/redo (80 entries, coalescing for knob ramps); `patternKey` includes `rowInstruments` and `rowMuted`. Call `endGesture()` before discrete undo/redo.
- `src/hooks/useMediaQuery.ts` — board orientation switch.
- `src/lib/state.ts` — v2 schema, coercion, persistence, binary share codec.
- `src/styles.css`: the design system and responsive rules.

## State & share invariants (`src/lib/state.ts`)

- `PatternSnapshot = { tiles: boolean[10][16×bars], rowPitch: number[10], cellPitch: (number|null)[10][16×bars], rowInstruments: InstrumentKind[10], rowMuted: boolean[10], rowSpeed: (0.5|1|2)[10], energy (-100–100), beatMuted, lanesMuted, rowLevel: number[10], cellLevel: (number|null)[10][16×bars], bpm, swing (50–75), key (0–11), scale, chord, lanes: Lane[] (0–16), piano: Piano, fx: LoopFx }`. Bars (1, 2, 4) are implied by row length: use `stepsIn`/`barsIn`/`withBars`. `STEPS` means steps per bar.
- Key, scale and chord apply at play time in `resolveNote` (`lib/layers.ts`, theory in `audio/harmony.ts`); stored offsets are never rewritten. Show and play notes through `resolveNote`, not raw offsets. The kick ignores the scale.
- `AppState` adds `volume` (default `0.68`) and `hoverSound` (default `true`).
- `STORAGE_KEY = 'picardy-state-v3'`, falling back to `LEGACY_STORAGE_KEY = 'grooveby-state-v2'` on read. Missing feel fields load as straight swing and scale `free`, so old loops sound unchanged; autosave writes the whole `AppState` via effect in `App.tsx`.
- BPM bounds `BPM_MIN = 40`, `BPM_MAX = 300`; out-of-range values clamp.
- Share codec version `9`; versions 2 to 8 still decode. Version 8 is 7 plus 16 bytes of effects at the end. Version 9 is 8 plus bends on notes (bit 5 of the marks byte, then a count and `(at (2), by + 32)` points), energy + 100, and ten row speeds as places in `SPEEDS`. Each is only written when a loop needs it, so other links still open in apps that haven't updated (tests hold real old links). Byte layout (version 7: bpm is two bytes, page mutes follow bars, lanes and piano carry a repeat length, notes carry marks and chords; `encodeShare` is the reference, this is version 5 plus the piano): `[version, bpm, swing, key, scaleIndex, chordIndex, bars, rowPitch×10 (offset + 12), tiles (2 bytes per bar)×10, instrumentIndex×10, mute bits (2 bytes LE), overrideCount (2 bytes LE), (row, step, offset+12)×n, laneCount, (laneIndex, instrumentIndex, pitch+12, muted, level, noteCount (2), (start×32 (2), length×32 (2), offset+12, level)×n)×laneCount, rowLevel×10, cellLevelCount (2), (row, step, level)×n, piano]` (the piano block is at the end; see `encodeShare`). An array of sixteen lanes from an older save drops the untouched ones on load. `SCALES`, `CHORD_MODES` and `INSTRUMENTS` order is part of the format: append only → base64url `#p=…`. Decode rejects wrong version, bad instrument index, invalid mute bits, bad length, missing terminator. Zero tile overrides are normalised away. Share link restores pattern snapshot only; local volume and hover preference stay device-local. On boot the hash is parsed, saved locally, and stripped with `history.replaceState`; a damaged hash shows a toast and keeps the saved loop.
- Deliberately removed from v1: focus timer/session, presets, chime, `formatCountdown`, `useFocusTimer`, `presets.ts`, `MobileDeck`, left tool rail. `coerceAppState` ignores legacy `presetId`/`durationMin`. Do not reintroduce them; tests assert their absence.
- Share links are origin-relative (`window.location.origin + pathname + search + #p=…`).

## Headphone cue (live / draft)

- `engine.ts` has two buses: `live` (room) and `cue` (headphones), each a full mix with its own reverb and limiter. `trigger`/`triggerPreview` take a `bus` argument, default `live`. Master mute affects `live` only.
- `hooks/useCue.ts` owns the state. Cue off: edits go straight to the room. Cue on: the edited pattern (undo history, autosave, share) is the draft, and `live` is a frozen copy until a drop. Drops commit in `onBar`, just before step 0 is scheduled. Both layers run at the live tempo.
- `connectCue` must be called directly in a click and must call `setSinkId` before any `await`; Safari rejects it otherwise.
- Room and headphones may never share a device. If headphones vanish, the cue goes silent; it must never fall through to the room.
- `audio/outputs.ts` handles permission: `selectAudioOutput` in Firefox, a brief mic grant elsewhere (released immediately).
- `lib/layers.ts` decides what each bus plays; `lib/stepClock.ts` advances time and flags steps missed during a stall so they are skipped, not burst. Both are pure and tested in `lib/cue.test.ts`.

## Smooth playback

- The playhead lives in `lib/heads.ts`, outside React. `Board` and `LanesView` paint it with `data-now` and transforms; only two small parts of `LoopScreen` redraw per step. Never put the playhead in React state.
- Styles on `[data-now]` may change paint only (colour, shadow). `position`, `z-index` or size there costs a full layout every step.
- Handlers passed to memoised rows must keep their identity: use `useEvent`.
- Baseline at 6x CPU slowdown, 1440x900: about 200 ms of main thread per second and no dropped frames. The version before this used 428 ms.

## Audio cost

- Measure with an `OfflineAudioContext`: time to render over length. The dearest things are convolvers, and any parameter another node drives at audio rate. `tone()` sets detune to k-rate for that reason, and slow filter sweeps do the same.
- `audio/budget.ts` compares the audio clock with the wall clock. Only when sound falls behind does it skip new notes and drop unison copies. Notes from fingers always sound.
- Keep notes and heads out of React while playing. Fuzz tests are in `lib/stress.test.ts`.

## Layers, effects and loops

- `audio/lanePlayer.ts` compares what each lane should hold with what is sounding, once per step. That is why stretching, retuning and muting work mid-note, and why a note as long as the loop never restarts.
- `engine.startHeld` reuses the tile voices with `holding` set, so they sustain until `stop()`. `HELD_LEVEL` evens out their loudness; measure before changing it.
- Effects have a scope (`lib/zones.ts`): `beat`, `layers`, `piano`, `pads` or `master`. `usePerform` keeps one rack per scope, and the panel and shortcuts act on `fxScope` in `App.tsx`. Pages latch by default, `master` holds. Pass the zone to `trigger`, `triggerPreview` and `startHeld`, or a sound skips its page's effects.
- What stays on is `pattern.fx` (`lib/loopFx.ts`), one `{on, filter, amount}` per scope, so it is saved, undone and shared like any edit. What is held, plus Loop, Build and Brake, lives only in `usePerform`. `HOLD_FX` order is part of the share format: append only. With the cue on, effects still go straight to the room, so `isDirty` and Back to live ignore them.
- `engine.setFx` takes the whole wanted state and works out the difference. It must never start audio: a saved loop calls it before the first press, and `ensureGraph` applies it later.
- In `engine.ts` a zone is a dry and a wet input. It goes straight to the mix until an effect is used (`engage`), and goes back once everything is flat and the tails are over (`settle`). The wet half has its own effects so filters reach the reverb too. Don't give zones a convolver: four of them doubled the audio cost.
- `heads.pages` says which step each page plays, because a page can loop a moment while the rest runs on.
- `lib/roll.ts`: looping a zone only remaps which step the room plays. The clock never stops, which is what makes release land on the right beat.
- `audio/roomFx.ts` is one set of effects, on the `live` mix before the limiter or on a page. The cue mix has none, so headphones stay clean. Chop, Wobble and Pump are scheduled per step in `tick` and need the beat running.
- Recording uses `nearestStep()`, corrected for output latency. Playback effects that react to `isPlaying` must check `recordingRef`, because it is set before the `recording` state.

## Energy, speed, bends, follow

- `lib/energy.ts`: `withEnergy(pattern)` gives the loop that plays. It never touches the stored tiles, returns the same object at 0, and is cached per pattern. Going down only removes, going up only adds (tests hold this). Added tiles take their level from the part. The board shows `.is-resting` and `.is-extra`.
- `lib/speed.ts`: `cellsAt(step, speed, loop)`. `step` must not be wrapped first, because a slow row needs two rounds. `periodOf` is how long until everything has come round; use it, not `stepsIn`, when skipping or exporting whole rounds.
- Only rows have a speed. Layers and piano use `changePace`, which rewrites the notes and their `span`, so the picture is always what you hear.
- `lib/bend.ts`: points are `[steps from the note's start, semitones]`, in multiples of `FINE` and `BEND_UNIT`. A note that crosses the end is split, and its `tied` half brings its own curve to the voice that is already sounding (`HeldVoice.bend`). Steps are scheduled ahead, so that hand-over has to finish the old curve before starting the new one.
- Follow (`picardy-follow`, off by default) turns a page at a time and waits while `isTouching()`. Moving the view by hand switches it off.

## Audio download

- `audio/renderLoop.ts` plays the loop through a second `AudioEngine` on an `OfflineAudioContext`, and both it and the sequencer go through `playStep`, so a new kind of sound or setting belongs there, not in `useSequencer`.
- Notes are handed over in half-second pieces with `suspend`. Firefox has no `suspend`, so there everything is scheduled at once.
- The choice that loops plays 5 seconds of lead-in first, so its start already holds the echoes of its end, then blends 12 ms across the join.
- The dialog renders as soon as it opens: iPad only lets a fresh press open the share sheet, so the file must be ready before Save.

## Volumes

- `lib/level.ts`: percent, 0 to 200, 100 is normal. `gainOf` multiplies stacked levels and squares them. `level` on lanes, notes and pads is only stored when it isn't 100: always set it with `withLevel`. Tiles use null for 100, and a tile that is turned off forgets its level.
- Volume mode (`levelMode` in `App.tsx`, `L`) turns vertical drags into volume on tiles, notes, pads and names. Taps on lit tiles only select. `useLevelDrag.ts` is the shared drag for anything that is also a button.
- The mix limiter holds the kick back: at 200% it gains about 3 dB where others gain 11.

## Free timing on Layers

- Note starts and lengths are in steps but needn't be whole. They are multiples of `FINE` (1/32 step), a power of two, so they stay exact; notes are identified by `start`. `SHORTEST` is 1/4 step.
- `laneChanges` lists what a layer does within one step, and `LanePlayer.sync` plays each change at its own time. Swing bends the time inside a step, so notes on the grid still land with the tiles.
- Snap is a device setting (`picardy-snap`), off by default. It affects drawing, dragging, arrow keys and recording from Keys.
- Zoom only changes `view` (`from`, `visible`) in `LanesView`. Nothing really scrolls. The ruler pans.
- Drags keep the finger's distance from the edge it caught. Don't snap an edge to the finger.
- The Layers bar keeps its height when a note is chosen, or the lines move under the finger.

## Repeats, chords and slides

- `span` on a lane or the piano is how soon it starts again, in steps. Missing means the whole loop. It is always one of `SPANS`, which divide each other, so nothing drifts apart. Pass `spanOf(item, loop)`, not the loop length, to every rule in `lib/lanes.ts`.
- `HeldNote.chord` holds more notes in one block, in semitones from it. `glide` slides in from the note before (`noteBefore`, which wraps round the loop). `tied` carries on a note that crossed the end, so it isn't struck again.
- Repeats are drawn as `.held.is-copy`. `data-note` is the real start; `data-start` is where it is on screen.
- Slides and the bend strip work through `detune`: `tone()` hands every oscillator's to `bendable` while a held voice is built.

## Looper

- Stages: `idle`, `count`, `take` (length not decided), `adding` (goes round, everything played joins).
- `spanFor` picks the shortest clean length that holds the take, measured from its first note. This is the point of the feature: the owner's complaint was loops with blank space.
- With nothing else sounding (`free`) the first note becomes beat 1 and `sequencer.realign` renumbers the clock. Over a beat, notes keep their place modulo the span; moving them would put them out of time.
- Adding to a layer that has notes while the loop runs starts at once, with no count.
- The bend strip is heard but not recorded.

## Piano

- Each pitch behaves like a one-line `Lane`: `lineOf` reads it, `withLine` writes it back. All rules for notes live in `lib/lanes.ts`; don't copy them.
- Notes are identified by `{start, offset}`. Playback lines are numbered: layers 0 to 15, then `100 + offset` for the piano. `LanePlayer.sync` stops lines that disappear.
- Rows are the notes of the scale. A note outside it keeps its stored offset, and sits and is named where it sounds (`inKey`, `rowOf`).
- The bar must be the same height with and without a chosen note. The owner asked for this page to stay separate from Layers.

## Count-in

- Every recording counts first, except adding to a loop that is already going round. `startFromTop(COUNT_BEATS * 4)` starts the clock at negative steps, where only clicks play. `position()` can therefore be negative.
- With the loop already running, `takeFromRef` is the next bar line at least two beats away. `takeStep` drops anything earlier, but half a step early counts as on time.
- The microphone counts 3, 2, 1 in silence, because clicks would be recorded. The mic is opened first, since browsers only ask during a press, and `begin()` starts the take.

## Recordings, keys and MIDI

- `rec1` to `rec8` (`REC_KINDS`) are instrument kinds but are not in `INSTRUMENTS`, because that list is the share format. `ALL_INSTRUMENTS` has both. Run `withStandIns` before `encodeShare`; a recording must never reach the codec.
- `lib/recordings.ts` keeps slots in memory and IndexedDB. Edits replace the object; `engine.sampleFor` re-renders when the object changes. `sampleMaths.ts` is pure and tested. The raw take is never altered.
- `handleListen` silences the app during a take. The recorder must un-mute before it plays the take back.
- `components/SoundRecorder.tsx` is a native `<dialog>`. `components/NoteKeys.tsx` and `hooks/useMidi.ts` share `pressKey`/`releaseKey` in `App.tsx`. `recordHeld` writes chords across layers of the same sound.
- Web MIDI doesn't exist in Safari on any device.

## Loop files

- `lib/loopFile.ts` reads and writes `.picardy`: `PICARDY` + version byte, header length (uint32 LE), JSON header (pattern, pads, recording details), 16-bit PCM per recording, then an HMAC-SHA256 seal. Bump `FILE_VERSION` if the layout changes.
- The seal stops edited, damaged and foreign files. Its key ships in the app, so it can't prove origin; everything inside is still coerced and bounds-checked.
- Import changes nothing until the whole file passes. Recordings go to free slots through `findSlots`, never over the person's own, and `moveSounds` repoints the loop. It goes through `applyPattern`, so Undo works; pads use `loadBank`, so Put back works.
- `accept` is left off on iPhone and iPad, where an unknown extension can grey out every file.

## New versions

- The service worker shows a returning visitor the cached build first. `lib/update.ts` reloads into the new one if nothing has been touched, and otherwise offers it in Tools. Tools also shows the build's commit, so ask for that before debugging a report.
- `engine.unlock()` gives up waiting after a second. Safari can leave `resume()` pending forever, so never await it bare.

## Touch

- The page itself never moves: `html` and `body` are fixed with `overscroll-behavior: none`, and `lockPage` in `lib/touch.ts` cancels any drag that isn't over something that scrolls. That is what stops pull-to-refresh. Give every new scrolling box `overscroll-behavior: contain`.
- Each tile answers for half the gap around it (`.tile::before`). Keep that at half, or a lit tile steals its neighbour's taps.
- `lockZoom` in `lib/touch.ts` stops pinch, double tap and trackpad zoom, and puts the page back if it still happens. Text in inputs and selects must be at least 16px on touch screens, or Safari zooms in on focus and stays there.
- `lib/touch.ts` also gives every finger working buttons. Browsers only click for the first finger, and drop some taps that follow a drag. Surfaces that handle their own pointers go in `PLAYED`.
- Track gestures per `pointerId`. One shared ref lets a second finger cancel the first.
- `beginGesture`/`releaseGesture` count fingers; everything while any finger is down is one undo. `endGesture` saves at once, so call it before single edits.
- Leave real clicks alone where possible: the microphone and output pickers need one.

## Messages and history

- `notify` messages show on the dock's screen (`.screenWrap`), where they cover nothing. Over a dialog, drawer or the home page they float (`is-floating`). A message with the word Undo in it gets an Undo key, so only write that word when Undo really does it.
- Going in from the home page pushes one history step (`INSIDE_STEP`), so Back leads home instead of out of the app. A share link opened over a running app only fires `hashchange`, which reloads.

## Audio arming rules

- Browsers require a gesture. `engine.unlock()` runs on the first pointer or key gesture anywhere.
- If every sounding tile disappears or every unmuted row is muted while playing, playback pauses cleanly with a toast (`Loop paused — no unmuted notes left.`).
- Adding a sound: add its id to `PatchKind`, append a line to `INSTRUMENTS`, write its recipe in `patches.ts`, map it in `partOf`, then measure its loudness against its family and set `level` and `PATCH_HELD`. Update the counts in `theory.test.ts` and `styles.test.ts`.

## UI & responsive rules

- Look: one dark body lit from above, trays cut into it, soft dark keys. Tokens sit at the top of `src/styles.css`. Neutral bone marks active controls. **Colour only ever means sound family** (`FAMILY_COLORS` in `data/instruments.ts`), except `--warn` for recording and faults.
- Glow: the main keys (Play, Cue, Record, bone keys) always carry a soft bloom (`--glow-rest`, `--glow-warn-rest`), which the owner asked for. Full glow (`--glow`, `--glow-sound`, `--glow-warn`) still means running or sounding now. `--glow-sound` must be declared on the element that knows `--row-color`, not on `:root`.
- A lit ring means placed, a full light means sounding. Keep that for any new tile, pad or note.
- Font is Archivo Variable. Drums show how far they are tuned (`0`, `+5`), never hertz.
- The app always fits the window. Board on top, dock at the bottom, controls panel in the dock (`H`, a tap or a swipe down on its Hide controls bar closes it; closed by default on touch screens). At 860px wide or 560px tall and under, the panel slides over the tiles instead of squeezing them.
- Tile gestures (`hooks/useTileGestures.ts`, maths in `lib/swipe.ts`): tap toggles; vertical drag on a lit tile tunes it; horizontal drag on a lit tile erases; dragging from an empty tile paints. Where the page scrolls (`touch-action` is not `none`), touch needs a 220 ms hold before tuning, and quick swipes scroll.
- Steps taken inside one gesture must read state from the `applyPattern` updater, not `patternRef`, which only updates on render.
- The board turns on its side via `useMediaQuery('(max-width: 860px) and (orientation: portrait), (max-width: 599px) and (orientation: landscape)')`.
- Touch: tiles, lanes and pads use `touch-action: none`, because nothing needs to scroll. Where a tray does scroll (short phones), swipe the names, and hold a tile to tune it.
- Accessibility: native buttons, `aria-pressed` states, roving tab index on tiles, visible `:focus-visible` rings, labelled range inputs with `aria-valuetext`, live regions for tuning/toasts, focus-trapped dialogs with focus restore. Shortcuts: `Space` play/pause (ignored when a focused button handles it via `:focus-visible`), arrows/Home/End/Enter on tiles, Shift/Alt-click selects without toggling, Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z or Ctrl+Y redo, `M` master mute, `H` panel, `Q`–`P` effects, `Z`–`B` loops, `A`–`'` notes with Keys open, pad keys on the Pads page, `?` guide, Esc closes dialogs/drawer/picker. Global shortcuts are disabled while guide/drawer/picker is open.

- Text selection, the long-press callout and double-tap zoom are off for the whole app (set on `body`). Long presses are part of playing.
- `F` toggles browser full screen.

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
