# Picardysound — Pocket groovebox

Picardysound is a small, warm, tactile groovebox that lives in the browser: paint a beat on tiles, hold long sounds under it, play sixteen pads on top, and share the loop as a link. Loops run 1, 2 or 4 bars with 109 sounds, at 40 to 300 BPM. Everything is synthesised in the browser with the native Web Audio API.

## Run it

```bash
npm install
npm run dev       # http://127.0.0.1:5173
npm run build     # type-check + production bundle in dist/
npm run preview   # serve the production build on http://127.0.0.1:4173
npm test          # unit tests (Vitest)
```

## How to play

**Home.** Opening the app shows your loop running past as light, or a house beat if there isn't much of yours yet. Keep going, or press New beat to start empty or from a style. A shared link opens with Play it. Press the name at the top, or Tools, then Home page, to come back.

**Beat.** Ten rows of sounds, sixteen steps to a bar. Tap or drag to place tiles. Drag a lit tile up or down to change its note, or sideways to erase. Press a sound's name to swap it, its note to tune the row, or `M` to mute it.

**Layers.** For sounds that last. Press + to add a layer and pick its sound, up to sixteen. Drag along its line, and the sound starts and stops exactly where your finger does. Drag either end to stretch it, the middle to move it, or up and down to change its note. The ends of the chosen note can be caught from just outside it. Zoom in to work on fine edges, down to one beat across the screen, and drag the ruler to slide along the loop. Snap holds notes to the grid when you want that. Double-press or `Delete` removes a note. The ⋯ beside a layer changes its sound, duplicates, mutes or deletes it. Layers loop with the tiles, and Shuffle here writes chords in your key.

**Piano.** A piano roll with one sound. Every note has its own row, high notes at the top, so notes can overlap and stack into chords. Drawing, stretching, Snap and zoom work as they do on Layers. Press a key at the side to hear it, and drag the keys to scroll. With a scale set, only its notes have rows. Record counts you in, then writes what you play on the keys, the computer keyboard or a MIDI keyboard. Shuffle writes chords and a tune.

**Recording.** Every recording counts first. Pads, Keys and Piano count four beats out loud, or up to the next bar if the loop is already playing. The microphone counts three, two, one in silence, so the clicks don't end up in your take. Press again during a count to call it off.

**Volume.** Press Volume, then drag any tile, note or pad up or down, or drag the name or number of a row or layer. 100% is normal, 200% is 12 dB up, 0% is silent. A tile's volume adds to its row's, and a note's to its layer's. Taps can't remove tiles while Volume is on. The Sound panel and the Layers bar have the same fader. The kick already sits near the limiter, so it gains less than other sounds; to bring it out, turn the others down.

**Pads.** Sixteen pads, each with its own sound and note. In Tune, drag a pad up or down. Repeat rolls a held pad in time with the beat. Spread puts one sound on all sixteen pads, climbing through your scale. Record pads writes your hits onto the tiles, and one undo removes the take.

**Your own sounds.** Press the microphone on Pads or Layers, or Record a sound in any sound menu. Takes run up to 8 seconds. Silence is trimmed and the note is found, so a hum plays in key on tiles, layers, pads and keys. Trim it by hand, reverse it, or change Tone, Fade out, Grit and its note. There are eight slots, and they stay on the device. A shared loop uses a built-in sound in their place.

**Keys and loop recording.** Open Keys on Layers or Piano for a full keyboard. Press Record, wait for four beats and play: how long you hold a key is how long the note lasts. Press Loop it, and the take repeats at the shortest clean length that holds it (1, 2 or 4 beats, or 1, 2 or 4 bars), with the blank space cut off. The strip above the keys shows where it will loop as you play. Keep playing to add to it, then press Done. If nothing else is sounding, your first note becomes beat 1. Over a beat, notes stay where you heard them. Sustain, Slide, Chords and Easy keys change how the keys play, and the strip on the left bends what you hold (bends are heard, not recorded). Dimmed keys are outside your scale and play the note beside them.

**Energy.** The slider above the tiles thins the beat out or fills it in. It never changes your tiles: resting ones dim, added ones show as dots, and pressing the slider twice brings back what you wrote.

**Speed.** A row can run at half or double speed, from the menu behind its name. On Layers and Piano, Double speed and Half speed in the ⟲ menu squeeze or stretch the notes themselves.

**Bends.** The bend strip is recorded with the note and drawn on it. The wave key in the note bar takes it off.

**Follow.** With 2 or 4 bars, or zoomed in, the target key keeps what is playing on screen.

**Repeats.** A layer, or the piano, can start again sooner than the loop. Its first round is solid and the repeats are faint, and you can edit any of them. The ⟲ key changes the length.

**New beat.** On the home page and on Beat. Start empty, or from one of nine styles. Each style loads a whole loop: beat, layers, a tune, tempo and scale. Undo brings yours back. The sound menu can be narrowed to the same styles, and its family row jumps to drums, bass, keys and so on.

**Master.** Press the picture of your loop beside the play button. It lists everything by page with volume, mute and solo, and a name takes you to it. Solo is for listening and isn't saved. Each page also has its own Mute.

**MIDI keyboards.** Tools, then MIDI keyboard. It plays the chosen layer on Layers, the piano on Piano, the chosen row on Beat, and notes 36 to 51 play the pads. Works in Chrome, Edge and desktop Firefox. Safari doesn't support MIDI on Mac, iPhone or iPad.

**Sound panel.** Tempo, swing, loop length, tuning, key, scale, stab chord and volume. Sliders only move when you drag them, so a stray press changes nothing. Double-press one to reset it. With a scale set, every note lands in key; the kick keeps its own tuning. The Picardy ending turns the last stab of the loop into a major chord on the home note.

**Effects panel.** Effects belong to the page you're on: Beat, Layers, Piano and Pads each have their own Loop keys, Filter, Echo, Space, No bass, Grit, Swirl, Chop, Wobble, Pump, Build, Brake and Amount. Everything, or opening Master, puts them on the whole room, after the pages' own. On a page they stay on until pressed again; on Everything they last while held. Keep on switches between the two. Loop keys repeat a moment, and the beat carries on afterwards where it would have been. A light on a page's name means something is on, and Master lists what. What stays on is part of the loop: it is saved, undone, shared in links and kept in files. What only lasts while you hold it isn't, and neither are Loop, Build and Brake. Links leave out the pads, so they leave out the pads' effects too. A new beat starts without any.

**Heavy loops.** If a loop asks for more than the device can play, new notes are skipped until it keeps up, and a message says so. The beat stays in time.

**Headphone cue.** The Cue key sits beside Play. It asks which outputs to use the first time, and after that one press turns it on or off. Hear your edits before the room does, using two outputs or a DJ splitter cable. Drop swaps them in on the next bar. Two outputs need Safari 18.4+, or desktop Chrome, Edge or Firefox.

**Audio.** Tools, then Download as audio, makes a WAV: about 15 seconds, 30, a minute, or one round that repeats without a gap. Pads aren’t in it.

**Files.** Tools, then Download loop, saves one `.picardy` file with your tiles, layers, pads and recordings. Import loop opens it on any device. Only files made by Picardysound open; edited or damaged ones are refused. Importing never replaces your own recordings, and Undo brings your last loop back.

Everything saves on your device. **Share loop** copies a link with the tiles, layers, sounds and tuning. Pads and volume stay with you.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Space` | Play / pause |
| `H` | Hide or show the controls |
| `Q` to `P` | Effects, on this page or on everything |
| `Z` to `B` | Loop a moment |
| `1`–`4`, `Q`–`R`, `A`–`F`, `Z`–`V` | Play the pads, on the Pads page |
| `A` to `'` | Play notes, on Piano or with Keys open on Layers |
| Arrows | Move through tiles, or move and tune a held note |
| `Shift` + `←` `→` | Stretch a held note |
| `Alt` + `↑` `↓` | Tune a tile |
| `Shift` + click | Select a tile without switching it |
| `Cmd/Ctrl` + `Z` | Undo (add `Shift` to redo) |
| `L` | Volume mode |
| `M`, `F`, `?` | Mute the room, full screen, guide |
| `D` | Drop your edits to the room, with cue on |

## Layout

The app always fits the window. Press Hide controls, or swipe that bar down, and the tiles take the space. Sound and Effects bring it back. On small screens it slides over the tiles instead. A lit ring means placed; a full light means sounding. Amber is drums, red is bass, violet is keys, teal is texture, pink is your recordings, and the rest of the console is neutral.

## Design & tech

- **Stack:** Vite, React 19, TypeScript (strict), plain CSS, `lucide-react`, Fontsource (Archivo Variable), `vite-plugin-pwa`.
- **Audio:** `src/audio/engine.ts` synthesises all 18 voices procedurally (oscillators, filtered noise, waveshaping, generated reverb impulse) behind a reverb bus → compressor limiter → master gain → analyser. Playback uses a look-ahead scheduler (worker ticker + `AudioContext` clock) and a rAF playhead; muted rows are skipped at trigger time. Previews are rate-limited and deduped; noise/texture voices repurpose pitch offsets as cutoff movement.
- **Held notes:** `src/audio/lanePlayer.ts` compares what each layer should hold with what is sounding, once per step, so edits work mid-note.
- **Recordings:** `src/audio/recorder.ts` takes the sound, `src/audio/sampleMaths.ts` trims, finds the note and renders the shape, and `src/lib/recordings.ts` keeps them in IndexedDB.
- **Smoothness:** the playhead lives outside React (`src/lib/heads.ts`), so playing never redraws the app.
- **State:** `src/lib/state.ts` holds the pattern, validation and the binary share codec (version 7; links from versions 2 to 6 still open). Data is stored under `picardy-state-v3`, and older `grooveby-state-v2` saves load automatically.
- **PWA:** installable manifest, generated service worker precaching the app shell and assets for offline use, app icons and favicon.
- **Accessibility:** native buttons with `aria-pressed` state and descriptive tile labels, roving tab index, visible focus rings, labelled sliders with value text, live pitch readouts and toasts, focus-trapped dialogs (field guide, drawer, picker, row inspector relationship), `Esc` handling with focus restoration, and reduced-motion support.

`CLAUDE.md` maps the code in detail. `npm test` covers the share codec, saved data, layers, pads, cue, loop timing and pitch rules.

## Notes

- The app needs a user gesture before audio can start. The first click, tap or key press anywhere unlocks it.
- Nothing leaves the browser: storage is local, and share links keep the pattern in the URL fragment (`#p=…`). A visit with a shared link loads that loop and strips the fragment. Your own loop is put aside first, and Back to my loop returns it; a damaged link leaves your saved loop untouched and says so.
