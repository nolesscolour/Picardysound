import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CircleHelp, Dices, Headphones, Menu, Pause, Play, Redo2, SlidersVertical, Square, Undo2 } from 'lucide-react';
import { Board, type BoardActions, type Cell } from './components/Board';
import { CuePanel } from './components/CuePanel';
import { CountIn } from './components/CountIn';
import { CueStrip } from './components/CueStrip';
import { Home } from './components/Home';
import { InfoModal } from './components/InfoModal';
import { InstrumentPicker } from './components/InstrumentPicker';
import { LanesView, nextNoteOffset, type LaneSelection } from './components/LanesView';
import { LoopScreen } from './components/LoopScreen';
import { NoteKeys } from './components/NoteKeys';
import { PadsView } from './components/PadsView';
import { PianoView } from './components/PianoView';
import { FX_KEYS, FxPanel, PanelHandle, ROLL_KEYS, SoundPanel, type Feel, type TuneTarget } from './components/Panel';
import { SoundRecorder } from './components/SoundRecorder';
import { ToolsDrawer } from './components/ToolsDrawer';
import { getAudioEngine, type AudioStatus, type Bus, type HeldVoice, type OutputLoss } from './audio/engine';
import { BEAT_FX, HOLD_FX } from './audio/roomFx';
import { clamp } from './audio/theory';
import { PITCH_RANGE, STEPS, getInstrument, noteFor, type InstrumentKind, type RecKind } from './data/instruments';
import { generateShuffleSteps, pickShuffleBpm } from './data/shuffle';
import { useCue } from './hooks/useCue';
import { useEvent } from './hooks/useEvent';
import { useMidi } from './hooks/useMidi';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePads } from './hooks/usePads';
import { patternKey, usePatternHistory } from './hooks/usePatternHistory';
import { usePerform } from './hooks/usePerform';
import { useSequencer } from './hooks/useSequencer';
import { useTileGestures } from './hooks/useTileGestures';
import { NOTE_KEYS, noteKeys, offsetForMidi, recordHeld } from './lib/keys';
import { LANES, homePitch, levelNote, newLane, shuffleLanes, suggestKind, tuneNote, type HeldNote, type Lane } from './lib/lanes';
import { LEVEL_REST, gainOf, levelOf, withLevel } from './lib/level';
import { layersHaveSound, nextOffset, resolveKind, resolveNote, type PlayedNote } from './lib/layers';
import {
  PIANO_RANGE,
  changePianoSound,
  findNote,
  inKey,
  movePianoNote,
  pianoRows,
  recordPiano,
  shufflePiano,
  withLine,
  type Piano,
  type PianoNoteId,
} from './lib/piano';
import { PAD_KEYS, nextPadOffset, recordPad, rowForPad, type Pad } from './lib/pads';
import {
  addImported,
  deleteRecording,
  findSlots,
  freeSlot,
  getRecording,
  loadRecordings,
  padsWithStandIns,
  recordingsVersion,
  subscribeRecordings,
  withStandIns,
} from './lib/recordings';
import { ROLL_SIZES } from './lib/roll';
import {
  BPM_MAX,
  BPM_MIN,
  barsIn,
  countActiveTiles,
  createDefaultPattern,
  createDefaultState,
  decodeShare,
  encodeShare,
  loadStoredState,
  patternFromShuffle,
  saveStoredState,
  shareTokenFromHash,
  stepsIn,
  withBars,
  withCellLevel,
  withRowLevel,
  type AppState,
  type PatternSnapshot,
} from './lib/state';
import { UPDATE_READY } from './lib/update';
import {
  FILE_EXTENSION,
  LoopFileError,
  MAX_FILE_BYTES,
  decodeLoopFile,
  describeFileProblem,
  encodeLoopFile,
  loopFileName,
  moveSounds,
  recordingsIn,
} from './lib/loopFile';
import { isAppleTouch, saveFile } from './lib/saveFile';

type Page = 'beat' | 'layers' | 'piano' | 'pads';
type PanelTab = 'sound' | 'fx';
type PickerTarget = { page: Page; index: number };
/** Where a new recording goes once it's made. Null when an old one is being edited. */
type RecorderTarget = PickerTarget | 'new layer' | null;

const PAGES: { id: Page; label: string }[] = [
  { id: 'beat', label: 'Beat' },
  { id: 'layers', label: 'Layers' },
  { id: 'piano', label: 'Piano' },
  { id: 'pads', label: 'Pads' },
];

/** Beats counted before a recording starts. */
const COUNT_BEATS = 4;

const PANEL_KEY = 'picardy-panel-v2';
const SNAP_KEY = 'picardy-snap';

function readSnap(): boolean {
  try {
    return window.localStorage.getItem(SNAP_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Open on a roomy desk until you say otherwise. Closed on tablets, and always on phones, so the tiles get the space. */
function readPanel(isSmall: boolean): PanelTab | null {
  if (isSmall) return null;
  try {
    const saved = window.localStorage.getItem(PANEL_KEY);
    if (saved) return saved === 'open' ? 'sound' : null;
  } catch {
    // Private mode: use the default.
  }
  return window.matchMedia('(pointer: fine) and (min-height: 760px)').matches ? 'sound' : null;
}

interface BootState {
  pattern: PatternSnapshot;
  volume: number;
  hoverSound: boolean;
  notice: string | null;
  stripHash: boolean;
  shared: boolean;
}

function patternOf(state: AppState): PatternSnapshot {
  const { volume: _volume, hoverSound: _hoverSound, ...pattern } = state;
  return pattern;
}

function readBootState(): BootState {
  const defaults = createDefaultState();
  if (typeof window === 'undefined') {
    return {
      pattern: patternOf(defaults),
      volume: defaults.volume,
      hoverSound: defaults.hoverSound,
      notice: null,
      stripHash: false,
      shared: false,
    };
  }
  const base = loadStoredState() ?? defaults;
  const prefs = { volume: base.volume, hoverSound: base.hoverSound };
  const token = shareTokenFromHash(window.location.hash);
  if (token) {
    const shared = decodeShare(token);
    if (shared) {
      return {
        pattern: shared,
        ...prefs,
        notice: null,
        stripHash: true,
        shared: true,
      };
    }
    return {
      pattern: patternOf(base),
      ...prefs,
      notice: 'That share link looked damaged, so we loaded your last loop.',
      stripHash: true,
      shared: false,
    };
  }
  return { pattern: patternOf(base), ...prefs, notice: null, stripHash: false, shared: false };
}

const INSIDE_KEY = 'picardy-inside';
/** Refreshing while you work keeps you at work. Opening the app again starts at the home page. */
function wasInside(): boolean {
  try {
    return window.sessionStorage.getItem(INSIDE_KEY) === '1';
  } catch {
    return false;
  }
}

const UNTOUCHED = patternKey(createDefaultPattern());

function firstActiveCell(pattern: PatternSnapshot): Cell {
  for (let row = 0; row < pattern.tiles.length; row++) {
    const step = pattern.tiles[row].findIndex(Boolean);
    if (step !== -1) return { row, step };
  }
  return { row: 0, step: 0 };
}

const indexOfKey = (keys: readonly string[], key: string) => keys.indexOf(key);

export default function App() {
  const engine = getAudioEngine();
  const [boot] = useState(readBootState);
  const { pattern, canUndo, canRedo, apply: applyPattern, beginGesture, releaseGesture, endGesture, undo, redo } = usePatternHistory(
    boot.pattern,
  );
  const patternRef = useRef(pattern);
  patternRef.current = pattern;

  const [volume, setVolume] = useState(boot.volume);
  const [hoverSound, setHoverSound] = useState(boot.hoverSound);
  const hoverSoundRef = useRef(hoverSound);
  hoverSoundRef.current = hoverSound;
  const [muted, setMuted] = useState(false);
  const [home, setHome] = useState(() => boot.shared || !wasInside());
  const [isShared, setIsShared] = useState(boot.shared);
  const [rawSelection, setSelection] = useState<Cell>(() => firstActiveCell(boot.pattern));
  // Undo or a shorter loop can remove the bar that was selected.
  const loopSteps = stepsIn(pattern);
  const selection: Cell = { row: rawSelection.row, step: rawSelection.step % loopSteps };
  const currentBar = Math.floor(selection.step / STEPS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pitchScope, setPitchScope] = useState<'row' | 'tile'>('row');
  const [page, setPage] = useState<Page>('beat');
  /** Dragging up and down changes volume instead of pitch, on every page. */
  const [levelMode, setLevelMode] = useState(false);
  const [snapOn, setSnapOn] = useState(readSnap);
  const toggleSnap = useEvent(() => {
    setSnapOn(!snapOn);
    try {
      window.localStorage.setItem(SNAP_KEY, snapOn ? 'off' : 'on');
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  });
  const [laneSelection, setLaneSelection] = useState<LaneSelection>({ lane: 0, start: null });
  const [pianoSelection, setPianoSelection] = useState<PianoNoteId | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [cueOpen, setCueOpen] = useState(false);
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [recorder, setRecorder] = useState<{ kind: RecKind; target: RecorderTarget } | null>(null);
  const soundsVersion = useSyncExternalStore(subscribeRecordings, recordingsVersion);
  useEffect(() => {
    void loadRecordings();
  }, []);
  const pickerAnchorRef = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [audio, setAudio] = useState<AudioStatus>(() => engine.getStatus());
  const isTransposed = useMediaQuery(
    '(max-width: 860px) and (orientation: portrait), (max-width: 599px) and (orientation: landscape)',
  );
  const isSmall = useMediaQuery('(max-width: 860px), (max-height: 560px)');
  const hasKeyboard = useMediaQuery('(hover: hover) and (pointer: fine)');
  const [panel, setPanel] = useState<PanelTab | null>(() => readPanel(isSmall));
  const lastTabRef = useRef<PanelTab>('sound');
  const showPanel = useCallback(
    (next: PanelTab | null) => {
      if (next) lastTabRef.current = next;
      setPanel(next);
      if (isSmall) return;
      try {
        window.localStorage.setItem(PANEL_KEY, next ? 'open' : 'closed');
      } catch {
        // Private mode: the choice lasts for this visit.
      }
    },
    [isSmall],
  );

  const toastTimerRef = useRef<number | null>(null);
  const notify = useCallback((text: string) => {
    setToast({ id: Date.now() + Math.random(), text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), Math.max(3000, text.length * 60));
  }, []);

  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => {
    const offer = () => {
      setUpdateReady(true);
      notify('A new version is ready. Load it from the menu.');
    };
    window.addEventListener(UPDATE_READY, offer);
    return () => window.removeEventListener(UPDATE_READY, offer);
  }, [notify]);

  const cue = useCue({
    draftRef: patternRef,
    draft: pattern,
    soloTarget: page === 'piano' ? 'piano' : page === 'layers' && pattern.lanes.length > 0 ? { lane: laneSelection.lane } : { row: selection.row },
    onDropped: useCallback(() => notify('Dropped. The room hears your edits.'), [notify]),
    onLost: useCallback(
      (loss: OutputLoss) =>
        notify(
          loss === 'headphones'
            ? 'Headphones disconnected. The room is still playing.'
            : 'Room output disconnected. Switched to the system default.',
        ),
      [notify],
    ),
  });
  const cueOn = cue.mode !== 'off';
  const previewBusRef = useRef<Bus>('live');
  previewBusRef.current = cueOn ? 'cue' : 'live';

  useEffect(() => engine.subscribe(() => setAudio(engine.getStatus())), [engine]);
  useEffect(() => {
    engine.setVolume(volume);
  }, [engine, volume]);
  useEffect(() => {
    engine.setMuted(muted);
  }, [engine, muted]);

  const bootHandledRef = useRef(false);
  useEffect(() => {
    if (bootHandledRef.current) return;
    bootHandledRef.current = true;
    if (boot.stripHash && window.location.hash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    if (boot.notice) notify(boot.notice);
  }, [boot, notify]);

  // Browsers only allow sound after a gesture, so the first one of any kind arms it.
  useEffect(() => {
    const arm = () => {
      if (!engine.isUnlocked()) void engine.unlock();
    };
    window.addEventListener('pointerdown', arm, { capture: true, passive: true });
    window.addEventListener('keydown', arm, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', arm, { capture: true });
      window.removeEventListener('keydown', arm, { capture: true });
    };
  }, [engine]);

  // Autosave quietly after edits settle, and flush when the page is hidden or left.
  const latestStateRef = useRef<AppState>({ ...pattern, volume, hoverSound });
  latestStateRef.current = { ...pattern, volume, hoverSound };
  useEffect(() => {
    const id = window.setTimeout(() => {
      saveStoredState(latestStateRef.current);
    }, 220);
    return () => window.clearTimeout(id);
  }, [pattern, volume, hoverSound]);
  useEffect(() => {
    const flush = () => saveStoredState(latestStateRef.current);
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  /* ----------------------------- previews ----------------------------- */

  const hoverTimerRef = useRef<number | null>(null);
  const triggerTimerRef = useRef<number | null>(null);
  const lastPreviewRef = useRef({ key: '', at: 0 });
  const lastHoverFireRef = useRef(0);

  const playNow = useCallback(
    (kind: InstrumentKind, { offset, chord, gain }: PlayedNote, velocity: number) => {
      const ok = engine.triggerPreview(kind, offset, 60 / patternRef.current.bpm / 4, velocity, previewBusRef.current, chord, gain);
      if (ok) {
        lastPreviewRef.current = { key: `${kind}:${offset.toFixed(3)}`, at: performance.now() };
      }
    },
    [engine],
  );

  const triggerEffective = useCallback(
    (row: number, step: number, delay = 45, explicitVelocity?: number) => {
      if (triggerTimerRef.current) window.clearTimeout(triggerTimerRef.current);
      triggerTimerRef.current = window.setTimeout(() => {
        triggerTimerRef.current = null;
        const current = patternRef.current;
        if (current.rowMuted[row]) return;
        const kind = current.rowInstruments[row];
        const note = resolveNote(current, row, step);
        const key = `${kind}:${note.offset.toFixed(3)}`;
        const now = performance.now();
        const last = lastPreviewRef.current;
        if (key === last.key && now - last.at < 100) return;
        playNow(kind, note, explicitVelocity ?? (current.tiles[row][step] ? 0.9 : 0.78));
      }, delay);
    },
    [playNow],
  );

  const playKind = useCallback(
    (kind: InstrumentKind, offset: number, gain = 1) => {
      void engine.unlock().then((ok) => {
        if (ok) playNow(kind, { ...resolveKind(patternRef.current, kind, offset), gain }, 0.9);
      });
    },
    [engine, playNow],
  );

  const triggerRow = useCallback(
    (row: number, delay = 30) => {
      if (triggerTimerRef.current) window.clearTimeout(triggerTimerRef.current);
      triggerTimerRef.current = window.setTimeout(() => {
        triggerTimerRef.current = null;
        const current = patternRef.current;
        if (current.rowMuted[row]) return;
        const kind = current.rowInstruments[row];
        const note = resolveNote(current, row, null);
        const key = `${kind}:${note.offset.toFixed(3)}`;
        const now = performance.now();
        if (key === lastPreviewRef.current.key && now - lastPreviewRef.current.at < 90) return;
        playNow(kind, note, 0.9);
      }, delay);
    },
    [playNow],
  );

  const handleTileEnter = useCallback(
    (row: number, step: number) => {
      if (!hoverSoundRef.current) return;
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        if (!hoverSoundRef.current || !engine.isUnlocked()) return;
        const current = patternRef.current;
        if (current.rowMuted[row]) return;
        const kind = current.rowInstruments[row];
        const note = resolveNote(current, row, step);
        const key = `${kind}:${note.offset.toFixed(3)}`;
        const now = performance.now();
        const last = lastPreviewRef.current;
        if (key === last.key && now - last.at < 650) return;
        if (now - lastHoverFireRef.current < 80) return;
        lastHoverFireRef.current = now;
        playNow(kind, note, current.tiles[row][step] ? 0.88 : 0.76);
      }, 125);
    },
    [engine, playNow],
  );

  const handleTileLeave = useCallback(() => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }, []);

  /* ----------------------------- sequencer ----------------------------- */

  const notifyEmpty = useCallback(() => notify('Nothing to play yet. Paint a tile or unmute a row.'), [notify]);
  const notifyBlocked = useCallback(
    () => notify('Audio is blocked by the browser. Tap the page once, then try again.'),
    [notify],
  );
  const recordingRef = useRef(false);
  const [recording, setRecording] = useState(false);
  const rollSourceRef = useRef<() => ReturnType<typeof usePerform>['rollRef']['current']>(() => null);
  const padStepRef = useRef<(step: number, time: number, stepDur: number) => void>(() => {});
  const sequencer = useSequencer({
    getLayers: cue.getLayers,
    onBar: cue.onBar,
    getRoll: () => rollSourceRef.current(),
    canRunEmpty: () => recordingRef.current,
    onSchedule: (step, time, stepDur) => {
      if (step >= 0) {
        engine.tickFx(step, time, stepDur);
        padStepRef.current(step, time, stepDur);
      }
      if (recordingRef.current && step % 4 === 0) {
        engine.trigger('rim', step % 16 === 0 ? 7 : 0, time, stepDur, 0.6, previewBusRef.current);
      }
    },
    onEmpty: notifyEmpty,
    onBlocked: notifyBlocked,
  });
  const { isPlaying, heads, nearestStep, position, toggle: togglePlayback, pause: pauseSequencer, stop: stopSequencer } = sequencer;

  const perform = usePerform(isPlaying, (cue.live ?? pattern).bpm);
  rollSourceRef.current = () => perform.rollRef.current;

  /** Step the take starts on. Anything played before it belongs to the count-in. */
  const takeFromRef = useRef(0);
  /** Beats left to count, or null. */
  const [countIn, setCountIn] = useState<number | null>(null);

  const stopRecording = useCallback(() => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    releaseGesture();
    // Called off before the loop came in: don't leave it running up to nothing.
    if ((position() ?? 0) < 0) stopSequencer();
  }, [position, releaseGesture, stopSequencer]);

  /** Counts four beats, then records. A loop that is already playing keeps playing, and the take starts on a bar line. */
  const handleRecord = async () => {
    if (recordingRef.current) {
      stopRecording();
      return;
    }
    recordingRef.current = true;
    const at = isPlaying ? position() : null;
    // Two beats is the least that feels like a warning.
    takeFromRef.current = at === null ? 0 : Math.ceil((at + 8) / STEPS) * STEPS;
    if (at !== null || (await sequencer.startFromTop(COUNT_BEATS * 4))) {
      setRecording(true);
      // One undo removes the whole take.
      beginGesture();
    } else {
      recordingRef.current = false;
    }
  };

  useEffect(() => {
    if (!recording) {
      setCountIn(null);
      return;
    }
    let frame = 0;
    // The clock starts a touch before its first beat, which must not show as one beat more.
    const most = Math.max(COUNT_BEATS, Math.floor((takeFromRef.current - (position() ?? 0)) / 4) || 0);
    const tick = () => {
      const at = position();
      const left = at === null ? 0 : Math.min(most, Math.ceil((takeFromRef.current - at) / 4));
      setCountIn(left > 0 ? left : null);
      if (left > 0) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [position, recording]);

  /** Where something played now lands in the take. Null before it starts, but a touch early still counts as on time. */
  const takeStep = (at: number | null): number | null => (at === null || at < takeFromRef.current - 0.5 ? null : Math.max(takeFromRef.current, at));

  useEffect(() => {
    if (recording && !isPlaying) stopRecording();
  }, [isPlaying, recording, stopRecording]);

  const getPattern = useCallback(() => patternRef.current, []);
  const playPad = useEvent((pad: Pad, when?: number, stepDur?: number) => {
    const note = { ...resolveKind(patternRef.current, pad.kind, pad.offset), gain: gainOf(levelOf(pad)) };
    if (when !== undefined && stepDur !== undefined) {
      engine.trigger(pad.kind, note.offset, when, stepDur, 0.92, previewBusRef.current, note.chord, note.gain);
    } else if (engine.isUnlocked()) {
      playNow(pad.kind, note, 1);
    } else {
      void engine.unlock().then((ok) => {
        if (ok) playNow(pad.kind, note, 1);
      });
    }
  });
  const writePad = useEvent((pad: Pad, step: number | null) => {
    if (!recordingRef.current) return;
    const at = takeStep(step ?? nearestStep());
    if (at === null) return;
    const local = at % stepsIn(patternRef.current);
    if (rowForPad(patternRef.current, pad, local) === null) {
      notify('All ten rows are in use. Clear one to record a new sound.');
      return;
    }
    applyPattern((latest) => recordPad(latest, pad, local), { coalesce: 'record' });
  });
  const pads = usePads({ getPattern, isPlaying, play: playPad, record: writePad });
  padStepRef.current = pads.onStep;

  // If every sounding tile disappears or gets muted while playing, pause cleanly.
  useEffect(() => {
    if (!isPlaying) return;
    // The ref is already set when playback starts for a take; the state is not.
    if (!recordingRef.current && !layersHaveSound(cue.getLayers())) {
      pauseSequencer();
      notify('Paused. Nothing left to play.');
    }
  }, [cue.getLayers, cue.live, cue.solo, isPlaying, notify, laneSelection.lane, pattern.lanes, pattern.piano, pattern.rowMuted, pattern.tiles, pauseSequencer, recording, selection.row]);

  /* ----------------------------- tile editing ----------------------------- */

  const selectTile = useCallback((row: number, step: number, scopeMode: 'auto' | 'row' | 'tile' | 'keep' = 'auto') => {
    setSelection({ row, step });
    if (scopeMode === 'row') setPitchScope('row');
    else if (scopeMode === 'tile') setPitchScope('tile');
    else if (scopeMode === 'auto') {
      setPitchScope(patternRef.current.cellPitch[row][step] !== null ? 'tile' : 'row');
    }
  }, []);

  const tiles = useTileGestures({
    patternRef,
    levelMode,
    apply: applyPattern,
    beginGesture,
    releaseGesture,
    endGesture,
    selectTile,
    preview: triggerEffective,
  });

  const handleNavigate = useCallback((row: number, step: number) => {
    setSelection({ row, step });
  }, []);

  const handleSelectRow = (row: number) => {
    setSelection((previous) => ({ row, step: previous.step }));
    setPitchScope('row');
    void engine.unlock().then((ok) => {
      if (ok) triggerRow(row, 20);
    });
  };

  const setTilePitch = (value: number) => {
    const { row, step } = selection;
    const scope = pitchScope;
    const set = <T,>(items: T[], index: number, next: T) =>
      items[index] === next ? items : items.map((item, i) => (i === index ? next : item));
    applyPattern(
      (current) =>
        scope === 'row'
          ? { ...current, rowPitch: set(current.rowPitch, row, value) }
          : { ...current, cellPitch: set(current.cellPitch, row, set(current.cellPitch[row], step, value || null)) },
      { coalesce: `pitch:${scope}:${row}:${step}` },
    );
    void engine.unlock().then((ok) => {
      if (ok) triggerEffective(row, step, 50);
    });
  };

  /* ----------------------------- layers ----------------------------- */

  const editLane = useEvent((index: number, change: (lane: Lane) => Lane, live = false) => {
    applyPattern(
      (current) => {
        const next = change(current.lanes[index]);
        return next === current.lanes[index]
          ? current
          : { ...current, lanes: current.lanes.map((item, i) => (i === index ? next : item)) };
      },
      live ? { history: false } : undefined,
    );
  });

  /** Sounds held by fingers and keys, one per finger or key. */
  const voicesRef = useRef(new Map<string | number, HeldVoice & { sounds: string }>());
  const holdVoice = useEvent((id: string | number, kind: InstrumentKind, offset: number, gain: number) => {
    const sounds = `${kind}:${offset}`;
    const current = voicesRef.current.get(id);
    if (current?.sounds === sounds) {
      current.level(gain);
      return;
    }
    current?.stop();
    voicesRef.current.delete(id);
    if (!engine.isUnlocked()) return;
    const note = resolveKind(patternRef.current, kind, offset);
    const voice = engine.startHeld(kind, note.offset, 0, 0.85, previewBusRef.current, note.chord, gain);
    if (voice) voicesRef.current.set(id, { ...voice, sounds });
  });
  const dropVoice = useEvent((id: string | number) => {
    voicesRef.current.get(id)?.stop();
    voicesRef.current.delete(id);
  });

  /** Hold a layer's sound for as long as the finger is down. */
  const auditionLane = useEvent((finger: number, index: number, note: Pick<HeldNote, 'offset' | 'level'> | null) => {
    if (note === null || isPlaying) {
      dropVoice(finger);
      return;
    }
    const target = patternRef.current.lanes[index];
    holdVoice(finger, target.kind, target.pitch + note.offset, gainOf(levelOf(target), levelOf(note)));
  });

  const selectLane = useEvent((next: LaneSelection, quiet = false) => {
    setLaneSelection(next);
    if (quiet) return;
    const target = patternRef.current.lanes[next.lane];
    if (next.start === null && !isPlaying) playKind(target.kind, target.pitch, gainOf(levelOf(target)));
  });

  // Undo can remove the layer that was selected.
  useEffect(() => {
    const last = pattern.lanes.length - 1;
    if (laneSelection.lane > Math.max(0, last)) setLaneSelection({ lane: Math.max(0, last), start: null });
  }, [laneSelection.lane, pattern.lanes.length]);
  const lane: Lane | undefined = pattern.lanes[laneSelection.lane];
  const heldNote = lane?.notes.find((note) => note.start === laneSelection.start) ?? null;
  const setLanePitch = (value: number) => {
    editLane(laneSelection.lane, (current) =>
      heldNote ? tuneNote(current, heldNote.start, value) : current.pitch === value ? current : { ...current, pitch: value },
    );
    if (lane && !isPlaying) playKind(lane.kind, heldNote ? lane.pitch + value : value, gainOf(levelOf(lane), levelOf(heldNote ?? {})));
  };

  /* ----------------------------- piano roll ----------------------------- */

  const editPiano = useEvent((change: (piano: Piano) => Piano, live = false) => {
    applyPattern(
      (current) => {
        const next = change(current.piano);
        return next === current.piano ? current : { ...current, piano: next };
      },
      live ? { history: false } : undefined,
    );
  });
  const auditionPiano = useEvent((finger: number, note: Pick<HeldNote, 'offset' | 'level'> | null) => {
    if (note === null || isPlaying) {
      dropVoice(finger);
      return;
    }
    const { piano } = patternRef.current;
    holdVoice(finger, piano.kind, note.offset, gainOf(levelOf(piano), levelOf(note)));
  });
  const pianoNote = findNote(pattern.piano, pianoSelection);

  /* ----------------------------- keys ----------------------------- */

  const [keysOpen, setKeysOpen] = useState(false);
  const [keysOctave, setKeysOctave] = useState<-1 | 0>(0);
  const wideKeys = useMediaQuery('(min-width: 1000px)');
  const keysShown = page === 'layers' && keysOpen && lane !== undefined;
  const keyList = keysShown ? noteKeys(pattern, lane.kind, wideKeys, keysOctave) : [];
  /** Notes the computer's keyboard plays, from the first letter up. */
  const typedNotes = () => {
    if (page !== 'piano') return keyList.slice(firstKey).map((key) => key.offset);
    const { kind } = pattern.piano;
    return pianoRows(pattern, kind).filter((offset) => offset >= homePitch(kind, pattern.key)).reverse();
  };
  // The computer's home row starts on the home note, wherever that is on screen.
  const firstKey = wideKeys ? Math.max(0, keyList.findIndex((key, index) => key.isHome && index > 0)) : 0;
  const keysHeldRef = useRef(new Map<string, { target: number | 'piano'; offset: number; start: number | null }>());
  const [keysDown, setKeysDown] = useState<ReadonlySet<number>>(new Set());
  const showKeysDown = () => setKeysDown(new Set([...keysHeldRef.current.values()].map((key) => key.offset)));

  /** Where a key press lands. With Snap off, your timing is kept as you played it. */
  const playedAt = () => (snapOn ? nearestStep() : position());

  const pressKey = useEvent((id: string, offset: number) => {
    const target = page === 'piano' ? patternRef.current.piano : patternRef.current.lanes[laneSelection.lane];
    if (!target || keysHeldRef.current.has(id)) return;
    keysHeldRef.current.set(id, {
      target: page === 'piano' ? 'piano' : laneSelection.lane,
      offset,
      start: recordingRef.current ? takeStep(playedAt()) : null,
    });
    showKeysDown();
    if (engine.isUnlocked()) {
      holdVoice(id, target.kind, offset, gainOf(levelOf(target)));
      return;
    }
    void engine.unlock().then((ok) => {
      if (ok && keysHeldRef.current.has(id)) holdVoice(id, target.kind, offset, gainOf(levelOf(target)));
    });
  });
  const releaseKey = useEvent((id: string) => {
    const held = keysHeldRef.current.get(id);
    if (!held) return;
    keysHeldRef.current.delete(id);
    dropVoice(id);
    showKeysDown();
    const end = held.start === null ? null : playedAt();
    if (held.start === null || end === null) return;
    const { target, start, offset } = held;
    const length = snapOn ? Math.max(1, end - start) : end - start;
    applyPattern(
      (latest) =>
        target === 'piano'
          ? { ...latest, piano: recordPiano(latest.piano, start, length, offset, stepsIn(latest)) }
          : recordHeld(latest, target, start, length, offset),
      { coalesce: 'record' },
    );
  });
  const releaseKeys = useEvent(() => [...keysHeldRef.current.keys()].forEach(releaseKey));
  useEffect(() => {
    window.addEventListener('blur', releaseKeys);
    return () => window.removeEventListener('blur', releaseKeys);
  }, [releaseKeys]);
  const closeKeys = () => {
    releaseKeys();
    stopRecording();
    setKeysOpen(false);
  };

  const dialogOpen = home || infoOpen || toolsOpen || cueOpen || picker !== null || recorder !== null;
  /** A plugged-in keyboard plays whatever the page is about: pads, the selected layer or the selected row. */
  const midi = useMidi((note, isDown) => {
    const id = `midi-${note}`;
    if (!isDown) {
      releaseKey(id);
      if (note >= 36 && note < 52) pads.release(note - 36);
      return;
    }
    if (recorder) return;
    if (page === 'pads') {
      // Pad controllers send 36 to 51 for their sixteen pads.
      if (note >= 36 && note < 52) pads.press(note - 36);
      return;
    }
    if (page === 'piano') {
      const { kind } = pattern.piano;
      pressKey(id, inKey(pattern, kind, offsetForMidi(kind, pattern.key, note, PIANO_RANGE)));
      return;
    }
    const kind = page === 'layers' ? lane?.kind : pattern.rowInstruments[selection.row];
    if (!kind) return;
    const { offset } = resolveKind(pattern, kind, offsetForMidi(kind, pattern.key, note));
    if (page === 'layers') pressKey(id, offset);
    else playKind(kind, offset);
  });

  const toggleLaneMute = useEvent((index: number) => {
    endGesture();
    editLane(index, (current) => ({ ...current, muted: !current.muted }));
  });

  const insertLane = (at: number, next: Lane) => {
    endGesture();
    applyPattern((current) => ({ ...current, lanes: [...current.lanes.slice(0, at), next, ...current.lanes.slice(at)] }));
    setLaneSelection({ lane: at, start: null });
  };

  /** Adds the next suggested sound and opens the menu on it, so choosing another is one press. */
  const addLane = useEvent((anchor: HTMLElement) => {
    const { lanes, key } = patternRef.current;
    if (lanes.length >= LANES) return;
    const next = newLane(suggestKind(lanes), key);
    insertLane(lanes.length, next);
    pickerAnchorRef.current = anchor;
    setPicker({ page: 'layers', index: lanes.length });
    if (!isPlaying) playKind(next.kind, next.pitch);
  });

  const duplicateLane = useEvent((index: number) => {
    const { lanes } = patternRef.current;
    if (lanes.length < LANES) insertLane(index + 1, lanes[index]);
  });

  const deleteLane = useEvent((index: number) => {
    endGesture();
    const { name } = getInstrument(patternRef.current.lanes[index].kind);
    applyPattern((current) => ({ ...current, lanes: current.lanes.filter((_, i) => i !== index) }));
    setLaneSelection({ lane: Math.max(0, index - 1), start: null });
    notify(`${name} deleted. Undo brings it back.`);
  });

  /** The Tune slider follows whatever is selected on the page. */
  const tuneTarget = (): TuneTarget | string => {
    const toNote = (value: number) => clamp(Math.round(value), -PITCH_RANGE, PITCH_RANGE);
    if (page === 'pads') {
      const pad = pads.pads[pads.selected];
      const inst = getInstrument(pad.kind);
      return {
        name: `Pad ${pads.selected + 1}, ${inst.name}`,
        color: inst.color,
        note: noteFor(inst, resolveKind(pattern, pad.kind, pad.offset).offset),
        value: pad.offset,
        onChange: (value) => pads.setTune(pads.selected, value),
        onNudge: (direction) => pads.nudge(pads.selected, direction),
        level: levelOf(pad),
        onLevel: (level) => pads.setLevel(pads.selected, level),
      };
    }
    if (page === 'piano') {
      if (!pianoNote) return 'Choose a note to tune it.';
      const { kind } = pattern.piano;
      const inst = getInstrument(kind);
      const moveTo = (offset: number) => {
        const [next, id] = movePianoNote(patternRef.current.piano, pianoNote, pianoNote.start, offset, loopSteps);
        editPiano(() => next);
        setPianoSelection(id);
        if (!isPlaying && id.offset !== pianoNote.offset) playKind(kind, id.offset, gainOf(levelOf(next), levelOf(pianoNote)));
      };
      return {
        name: inst.name,
        color: inst.color,
        note: noteFor(inst, inKey(pattern, kind, pianoNote.offset)),
        value: pianoNote.offset,
        range: PIANO_RANGE,
        onChange: (value) => moveTo(clamp(Math.round(value), -PIANO_RANGE, PIANO_RANGE)),
        onNudge: (direction) => {
          const rows = pianoRows(pattern, kind);
          const next = direction > 0 ? rows.filter((offset) => offset > pianoNote.offset).at(-1) : rows.find((offset) => offset < pianoNote.offset);
          if (next !== undefined) moveTo(next);
        },
        level: levelOf(pianoNote),
        onLevel: (level) => editPiano((current) => withLine(current, pianoNote.offset, (line) => levelNote(line, pianoNote.start, level))),
      };
    }
    if (page === 'layers') {
      if (!lane) return 'Add a layer to tune it.';
      const inst = getInstrument(lane.kind);
      return {
        name: inst.name,
        color: inst.color,
        note: noteFor(inst, resolveKind(pattern, lane.kind, lane.pitch + (heldNote?.offset ?? 0)).offset),
        value: heldNote ? heldNote.offset : lane.pitch,
        scopes: [
          { id: 'lane', label: 'Layer', active: !heldNote, onPick: () => setLaneSelection({ lane: laneSelection.lane, start: null }) },
          {
            id: 'note',
            label: 'Note',
            active: heldNote !== null,
            disabled: lane.notes.length === 0,
            onPick: () => setLaneSelection({ lane: laneSelection.lane, start: heldNote?.start ?? lane.notes[0].start }),
          },
        ],
        onChange: (value) => setLanePitch(toNote(value)),
        onNudge: (direction) => {
          const next = heldNote
            ? nextNoteOffset(pattern, lane, heldNote.offset, direction)
            : nextPadOffset(pattern, { kind: lane.kind, offset: lane.pitch }, direction);
          if (next !== null) setLanePitch(next);
        },
        level: levelOf(heldNote ?? lane),
        onLevel: (level) => editLane(laneSelection.lane, (current) => (heldNote ? levelNote(current, heldNote.start, level) : withLevel(current, level))),
      };
    }
    const { row, step } = selection;
    const inst = getInstrument(pattern.rowInstruments[row]);
    const target = pitchScope === 'row' ? null : step;
    return {
      name: target === null ? inst.name : `${inst.name}, step ${(step % STEPS) + 1}`,
      color: inst.color,
      note: noteFor(inst, resolveNote(pattern, row, target).offset),
      value: target === null ? pattern.rowPitch[row] : (pattern.cellPitch[row][step] ?? 0),
      scopes: [
        { id: 'row', label: 'Row', active: pitchScope === 'row', onPick: () => setPitchScope('row') },
        { id: 'tile', label: 'Tile', active: pitchScope === 'tile', onPick: () => setPitchScope('tile') },
      ],
      onChange: (value) => setTilePitch(toNote(value)),
      // With a scale on, one press moves to the next note in the scale, not a semitone that snaps back.
      onNudge: (direction) => {
        const next = nextOffset(pattern, row, target, direction, PITCH_RANGE);
        if (next !== null) setTilePitch(next);
      },
      level: target === null ? pattern.rowLevel[row] : (pattern.cellLevel[row][step] ?? LEVEL_REST),
      onLevel: (level) => {
        applyPattern((current) => (target === null ? withRowLevel(current, row, level) : withCellLevel(current, row, step, level)));
        if (!isPlaying) triggerEffective(row, step, 110);
      },
    };
  };

  /* ----------------------------- row voices & mute ----------------------------- */

  const openPicker = useCallback((target: PickerTarget, anchor: HTMLElement) => {
    pickerAnchorRef.current = anchor;
    const { index } = target;
    if (target.page === 'beat') setSelection((previous) => ({ row: index, step: previous.step }));
    if (target.page === 'layers') setLaneSelection((previous) => (previous.lane === index ? previous : { lane: index, start: null }));
    setPicker(target);
  }, []);
  const openLanePicker = useCallback(
    (index: number, anchor: HTMLElement) => openPicker({ page: 'layers', index }, anchor),
    [openPicker],
  );

  /* ----------------------------- your own sounds ----------------------------- */

  const openRecorder = (target: RecorderTarget) => {
    const kind = freeSlot();
    if (!kind) {
      notify('You have eight recordings, the most it keeps. Delete one from the sound menu first.');
      return;
    }
    stopRecording();
    setPicker(null);
    setRecorder({ kind, target });
  };
  const recordForPicker = () => picker && openRecorder(picker);

  /** Put a fresh take where it was asked for. */
  const placeRecording = (kind: RecKind) => {
    const target = recorder?.target;
    if (!target) return;
    if (target === 'new layer') {
      insertLane(patternRef.current.lanes.length, newLane(kind, patternRef.current.key));
      setRecorder({ kind, target: { page: 'layers', index: patternRef.current.lanes.length } });
    } else if (target.page === 'pads') {
      pads.setPad(target.index, { kind, offset: 0 });
    } else if (target.page === 'piano') {
      endGesture();
      editPiano((current) => changePianoSound(current, kind));
    } else if (target.page === 'layers') {
      const { key } = patternRef.current;
      editLane(target.index, (current) => ({ ...current, kind, pitch: homePitch(kind, key) }));
    } else {
      endGesture();
      applyPattern((current) => ({
        ...current,
        rowInstruments: current.rowInstruments.map((item, row) => (row === target.index ? kind : item)),
      }));
    }
  };

  const playRecording = (kind: RecKind) => {
    engine.stopRinging();
    void engine.unlock().then((ok) => {
      if (ok) engine.triggerPreview(kind, 0, 0.2, 0.95, previewBusRef.current);
    });
  };

  const removeRecording = (kind: RecKind) => {
    const { name } = getInstrument(kind);
    endGesture();
    applyPattern((current) => withStandIns(current, kind));
    pads.setAll(padsWithStandIns(pads.pads, kind));
    setRecorder(null);
    void deleteRecording(kind);
    notify(`${name} deleted. A built-in sound takes its place.`);
  };

  /** Speakers playing into the microphone would end up in the take. */
  const handleListen = (listening: boolean) => {
    if (listening && !cueOn) pauseSequencer();
    if (listening) engine.stopRinging();
    engine.setMuted(listening ? true : muted);
  };

  const closePicker = useCallback(() => {
    const anchor = pickerAnchorRef.current;
    pickerAnchorRef.current = null;
    setPicker(null);
    if (anchor) {
      requestAnimationFrame(() => {
        if (anchor.isConnected) anchor.focus({ preventScroll: true });
      });
    }
  }, []);

  const handleInstrumentSelect = useCallback(
    (row: number, kind: InstrumentKind) => {
      endGesture();
      if (patternRef.current.rowInstruments[row] === kind) return;
      applyPattern((current) =>
        current.rowInstruments[row] === kind
          ? current
          : {
              ...current,
              rowInstruments: current.rowInstruments.map((item, index) => (index === row ? kind : item)),
            },
      );
      setSelection((previous) => ({ ...previous, row }));
      setPitchScope('row');
      void engine.unlock().then((ok) => {
        if (ok) triggerRow(row, 40);
      });
    },
    [applyPattern, endGesture, engine, triggerRow],
  );

  const handleToggleRowMute = useCallback(
    (row: number) => {
      endGesture();
      const current = patternRef.current;
      const wasMuted = current.rowMuted[row];
      const inst = getInstrument(current.rowInstruments[row]);
      applyPattern((latest) => ({
        ...latest,
        rowMuted: latest.rowMuted.map((value, index) => (index === row ? !value : value)),
      }));
      if (triggerTimerRef.current) {
        window.clearTimeout(triggerTimerRef.current);
        triggerTimerRef.current = null;
      }
      notify(
        wasMuted
          ? `${inst.name} is back.`
          : `${inst.name} muted. Its tiles stay on.`,
      );
    },
    [applyPattern, endGesture, notify],
  );

  /* ----------------------------- loop & sound actions ----------------------------- */

  const handleBpmChange = (raw: number) => {
    const bpm = clamp(Math.round(raw), BPM_MIN, BPM_MAX);
    applyPattern((current) => (current.bpm === bpm ? current : { ...current, bpm }), { coalesce: 'bpm' });
  };

  const handleFeelChange = (patch: Partial<Feel>) => {
    endGesture();
    applyPattern((current) => ({ ...current, ...patch }), { coalesce: 'swing' in patch ? 'swing' : undefined });
  };

  const handleLoopLength = (bars: number) => {
    endGesture();
    const before = barsIn(patternRef.current);
    if (bars === before) return;
    applyPattern((current) => withBars(current, bars));
    notify(bars > before ? 'Loop repeated to fill the new bars.' : 'Loop shortened. Undo brings the bars back.');
  };

  const handleSelectBar = useCallback(
    (bar: number) => setSelection(({ row, step }) => ({ row, step: bar * STEPS + (step % STEPS) })),
    [],
  );

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      notify('This browser would not go full screen.');
    }
  }, [notify]);
  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const handleVolumeChange = (value: number) => setVolume(clamp(value, 0, 1));
  const handleMuteToggle = () => setMuted((current) => !current);
  const handleHoverToggle = () => {
    const next = !hoverSound;
    setHoverSound(next);
    notify(next ? 'Hover sounds on. Glide over tiles to listen.' : 'Hover sounds off.');
  };

  const handleShuffle = () => {
    endGesture();
    const base = patternRef.current;
    if (page === 'layers') {
      applyPattern({ ...base, lanes: shuffleLanes(base.lanes, barsIn(base), base) });
      setLaneSelection({ lane: 0, start: null });
      notify('New chords under your beat. Undo takes them away.');
      return;
    }
    if (page === 'piano') {
      applyPattern({ ...base, piano: shufflePiano(base.piano, barsIn(base), base) });
      setPianoSelection(null);
      notify('New chords and a tune in your key. Undo takes them away.');
      return;
    }
    const steps = generateShuffleSteps(base.rowInstruments, barsIn(base));
    const bpm = pickShuffleBpm();
    const next = patternFromShuffle(base, steps, bpm);
    applyPattern(next);
    setSelection(firstActiveCell(next));
    setPitchScope('row');
    notify(`New beat at ${bpm} BPM. Your sounds and layers stay.`);
  };

  /** In to the instrument, or back out to the home page. */
  const goInside = (inside: boolean) => {
    if (!inside) {
      stopRecording();
      releaseKeys();
      pads.releaseAll();
      perform.release();
      stopSequencer();
      setToolsOpen(false);
      setIsShared(false);
    }
    setHome(!inside);
    try {
      if (inside) window.sessionStorage.setItem(INSIDE_KEY, '1');
      else window.sessionStorage.removeItem(INSIDE_KEY);
    } catch {
      // Private mode: the home page just shows more often.
    }
  };

  const startNewBeat = () => {
    endGesture();
    const fresh = createDefaultPattern();
    applyPattern({ ...fresh, tiles: fresh.tiles.map((row) => row.map(() => false)) });
    setPage('beat');
    setSelection({ row: 0, step: 0 });
    notify('Clean board. Tap a tile or press Shuffle. Undo brings your last loop back.');
  };

  const handleClear = () => {
    endGesture();
    const current = patternRef.current;
    if (page === 'layers') {
      if (current.lanes.length === 0) {
        notify('There are no layers to clear.');
        return;
      }
      applyPattern((latest) => ({ ...latest, lanes: [] }));
      notify('Layers cleared. Undo brings them back.');
      return;
    }
    if (page === 'piano') {
      if (current.piano.notes.length === 0) {
        notify('The piano is already clear.');
        return;
      }
      editPiano((piano) => ({ ...piano, notes: [] }));
      notify('Piano cleared. Undo brings it back.');
      return;
    }
    const hasTiles = countActiveTiles(current.tiles) > 0;
    const hasOverrides = current.cellPitch.some((row) => row.some((value) => value !== null));
    if (!hasTiles && !hasOverrides) {
      notify('The tiles are already clear.');
      return;
    }
    applyPattern((latest) => ({
      ...latest,
      tiles: latest.tiles.map((row) => row.map(() => false)),
      cellPitch: latest.cellPitch.map((row) => row.map(() => null)),
    }));
    notify('Tiles cleared. Undo brings them back.');
  };

  const handleUndo = () => {
    endGesture();
    undo();
  };

  const handleRedo = () => {
    endGesture();
    redo();
  };

  const handleRevertToLive = () => {
    if (!cue.live) return;
    endGesture();
    applyPattern(cue.live);
    notify('Back to the live loop. Undo restores your edits.');
  };

  const handleCueTest = (bus: Bus) => {
    void engine.unlock().then((ok) => {
      if (ok && !engine.triggerPreview('bells', 0, 0.2, 0.9, bus) && bus === 'live') {
        notify('The room is muted. Press M to unmute it.');
      }
    });
  };

  const closeCue = useCallback(() => setCueOpen(false), []);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const closeTools = useCallback(() => setToolsOpen(false), []);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDownload = async () => {
    try {
      let loop = patternRef.current;
      let bank = pads.pads;
      for (const kind of recordingsIn(loop, bank)) {
        if (getRecording(kind)) continue;
        // Its recording is gone, so there is nothing to put in the file.
        loop = withStandIns(loop, kind);
        bank = padsWithStandIns(bank, kind);
      }
      const recordings = recordingsIn(loop, bank).map((kind) => getRecording(kind)!);
      const bytes = await encodeLoopFile({ pattern: loop, pads: bank, recordings });
      if (await saveFile(bytes, loopFileName(loop.bpm))) {
        notify(recordings.length > 0 ? 'Loop downloaded, with your recordings in it.' : 'Loop downloaded.');
      }
    } catch {
      notify('The loop couldn’t be downloaded. Try again.');
    }
  };

  const handleImport = async (file: File) => {
    try {
      if (file.size > MAX_FILE_BYTES) throw new LoopFileError('foreign');
      const loop = await decodeLoopFile(new Uint8Array(await file.arrayBuffer()));
      const { slots, fresh, free } = findSlots(loop.recordings);
      if (fresh.length > free) {
        notify(`This loop brings ${fresh.length} recorded sounds and you have room for ${free}. Delete some of yours, then import it again.`);
        return;
      }
      stopRecording();
      endGesture();
      const kept = await addImported(fresh);
      const moved = moveSounds(loop.pattern, loop.pads, slots);
      applyPattern(moved.pattern);
      if (JSON.stringify(moved.pads) !== JSON.stringify(pads.pads)) pads.loadBank(moved.pads);
      setSelection(firstActiveCell(moved.pattern));
      setLaneSelection({ lane: 0, start: null });
      setToolsOpen(false);
      goTo('beat');
      notify(kept ? 'Loop imported. Undo brings your last one back.' : 'Loop imported, but this browser won’t keep its recordings after you close the page.');
    } catch (error) {
      notify(describeFileProblem(error));
    }
  };

  const handleShare = async () => {
    try {
      // Audio is far too big for a link, so built-in sounds travel in place of recordings.
      const shared = withStandIns(patternRef.current);
      const token = encodeShare(shared);
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#p=${token}`;
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(url);
          copied = true;
        } catch {
          copied = false;
        }
      }
      if (!copied) {
        try {
          const area = document.createElement('textarea');
          area.value = url;
          area.setAttribute('readonly', '');
          area.style.position = 'fixed';
          area.style.opacity = '0';
          document.body.appendChild(area);
          area.select();
          copied = document.execCommand('copy');
          area.remove();
        } catch {
          copied = false;
        }
      }
      if (copied) {
        notify(
          shared === patternRef.current
            ? 'Link copied. Send it to someone.'
            : 'Link copied. Your recordings stay on this device, so the link uses built-in sounds for them.',
        );
      } else {
        window.history.replaceState(null, '', `#p=${token}`);
        notify('The link is in the address bar. Copy it from there.');
      }
    } catch {
      notify('Could not make a share link right now.');
    }
  };

  /* ----------------------------- shortcuts ----------------------------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogOpen) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const tag = target?.tagName;
      const isTextEntry =
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable) ||
        (tag === 'INPUT' && (target as HTMLInputElement).type !== 'range');
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'z') {
        if (isTextEntry) return;
        event.preventDefault();
        if (event.shiftKey) {
          endGesture();
          redo();
        } else {
          endGesture();
          undo();
        }
        return;
      }
      if (mod && event.key.toLowerCase() === 'y') {
        if (isTextEntry) return;
        event.preventDefault();
        endGesture();
        redo();
        return;
      }
      if (isTextEntry) return;
      const buttonLike = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY';
      const keyboardOnControl = Boolean(target && buttonLike && target.matches(':focus-visible'));
      if (event.key === ' ' || event.code === 'Space') {
        if (keyboardOnControl) return;
        event.preventDefault();
        void togglePlayback();
        return;
      }
      const key = event.key.toLowerCase();
      if (!mod && !event.altKey) {
        if (page === 'pads') {
          const pad = indexOfKey(PAD_KEYS, key);
          if (pad >= 0) {
            if (!event.repeat) pads.press(pad);
            return;
          }
        } else {
          const fx = HOLD_FX[indexOfKey(FX_KEYS, key)];
          const roll = ROLL_SIZES[indexOfKey(ROLL_KEYS, key)];
          if (fx && !event.repeat && (isPlaying || !BEAT_FX.includes(fx.id))) {
            perform.holdFx(fx.id, perform.latch ? !perform.fx[fx.id] : true);
          }
          if (roll && !event.repeat && isPlaying) {
            perform.holdRoll(roll.size, perform.latch ? perform.rollSize !== roll.size : true);
          }
          if (fx || roll) return;
          if (keysShown || page === 'piano') {
            const index = indexOfKey(NOTE_KEYS, key);
            const offset = index >= 0 ? typedNotes()[index] : undefined;
            if (offset !== undefined && !event.repeat) pressKey(`computer-${key}`, offset);
            // While the keys are open, their letters are notes and nothing else.
            if (index >= 0) return;
          }
        }
        if (event.repeat) return;
        if (key === 'm') setMuted((current) => !current);
        else if (key === 'l') setLevelMode((on) => !on);
        else if (key === 'h') showPanel(panel ? null : lastTabRef.current);
        else if (key === 'd' && cueOn && (cue.isDirty || cue.armed)) cue.drop(isPlaying);
        else if (key === 'f' && document.fullscreenEnabled) void toggleFullscreen();
      }
      if (event.key === '?') {
        event.preventDefault();
        setInfoOpen(true);
      }
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      pads.release(indexOfKey(PAD_KEYS, key));
      releaseKey(`computer-${key}`);
      if (perform.latch) return;
      const fx = HOLD_FX[indexOfKey(FX_KEYS, key)];
      const roll = ROLL_SIZES[indexOfKey(ROLL_KEYS, key)];
      if (fx && page !== 'pads') perform.holdFx(fx.id, false);
      if (roll && page !== 'pads') perform.holdRoll(roll.size, false);
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  });

  useEffect(() => {
    const voices = voicesRef.current;
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
      if (triggerTimerRef.current) window.clearTimeout(triggerTimerRef.current);
      voices.forEach((voice) => voice.stop());
    };
  }, []);

  const goTo = (next: Page) => {
    if (next === page) return;
    stopRecording();
    pads.releaseAll();
    releaseKeys();
    voicesRef.current.forEach((voice) => voice.stop());
    voicesRef.current.clear();
    // A key held while changing page would never see its release.
    if (!perform.latch) perform.release();
    setPage(next);
  };

  const selectRow = useEvent(handleSelectRow);
  const setRowLevel = useEvent((row: number, level: number) => {
    applyPattern((current) => withRowLevel(current, row, level), { history: false });
    if (!isPlaying) triggerRow(row, 110);
  });
  const actions = useMemo<BoardActions>(
    () => ({
      onTilePointerDown: tiles.onPointerDown,
      onTilePointerEnter: handleTileEnter,
      onTilePointerLeave: handleTileLeave,
      onTileClick: tiles.onClick,
      onSelectRow: selectRow,
      onNavigate: handleNavigate,
      onOpenPicker: (index, anchor) => openPicker({ page: 'beat', index }, anchor),
      onToggleMute: handleToggleRowMute,
      onTuneTile: tiles.onTune,
      onRowLevel: setRowLevel,
      onGestureStart: beginGesture,
      onGestureEnd: releaseGesture,
    }),
    [beginGesture, releaseGesture, setRowLevel, handleNavigate, handleTileEnter, handleTileLeave, handleToggleRowMute, openPicker, selectRow, tiles.onClick, tiles.onPointerDown, tiles.onTune],
  );

  const { swipe } = tiles;
  const swipeNote = swipe
    ? levelMode
      ? `${pattern.cellLevel[swipe.row][swipe.step] ?? LEVEL_REST}%`
      : noteFor(getInstrument(pattern.rowInstruments[swipe.row]), resolveNote(pattern, swipe.row, swipe.step).offset)
    : '';
  const soloName = getInstrument(page === 'piano' ? pattern.piano.kind : page === 'layers' && lane ? lane.kind : pattern.rowInstruments[selection.row]).name;

  const pickerProps = () => {
    if (!picker) return null;
    const { index } = picker;
    if (picker.page === 'pads') {
      return {
        target: `pad ${index + 1}`,
        currentKind: pads.pads[index].kind,
        onSelect: (kind: InstrumentKind) => {
          pads.setPad(index, { kind });
          playKind(kind, pads.pads[index].offset);
        },
      };
    }
    if (picker.page === 'piano') {
      return {
        target: 'the piano',
        currentKind: pattern.piano.kind,
        muted: pattern.piano.muted,
        onSelect: (kind: InstrumentKind) => {
          endGesture();
          editPiano((current) => changePianoSound(current, kind));
          setPianoSelection(null);
          if (!isPlaying) playKind(kind, homePitch(kind, pattern.key));
        },
        onToggleMute: () => {
          endGesture();
          editPiano((current) => ({ ...current, muted: !current.muted }));
        },
      };
    }
    if (picker.page === 'layers') {
      const target = pattern.lanes[index];
      if (!target) return null;
      return {
        target: `layer ${index + 1}`,
        currentKind: target.kind,
        muted: target.muted,
        onSelect: (kind: InstrumentKind) => {
          endGesture();
          // A layer still on its home note moves to the new sound's home note.
          const isHome = target.pitch === homePitch(target.kind, pattern.key);
          const pitch = isHome ? homePitch(kind, pattern.key) : target.pitch;
          editLane(index, (current) => (current.kind === kind ? current : { ...current, kind, pitch }));
          if (!isPlaying) playKind(kind, pitch);
        },
        onToggleMute: () => toggleLaneMute(index),
      };
    }
    return {
      target: `row ${index + 1}`,
      currentKind: pattern.rowInstruments[index],
      muted: pattern.rowMuted[index],
      onSelect: (kind: InstrumentKind) => handleInstrumentSelect(index, kind),
      onToggleMute: () => handleToggleRowMute(index),
    };
  };
  const pickerContent = pickerProps();

  return (
    <>
      {home && (
        <Home
          pattern={pattern}
          shared={isShared}
          started={patternKey(pattern) !== UNTOUCHED}
          onEnter={() => goInside(true)}
          onPlay={() => {
            goInside(true);
            void togglePlayback();
          }}
          onNew={() => {
            goInside(true);
            startNewBeat();
          }}
          onGuide={() => {
            goInside(true);
            setInfoOpen(true);
          }}
        />
      )}
      <div className={`console ${levelMode ? 'is-levels' : ''}`} hidden={home}>
        <header className="topBar">
          <h1 className="wordmark">
            <button type="button" onClick={() => goInside(false)} aria-label="Picardysound home page" title="Home page">
              Picardysound
            </button>
          </h1>
          <nav className="pageTabs" aria-label="Pages">
            {PAGES.map(({ id, label }) => (
              <button type="button" key={id} aria-current={page === id ? 'page' : undefined} onClick={() => goTo(id)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="tools" role="group" aria-label="Tools">
            <button type="button" className="key is-quiet wideOnly" onClick={handleUndo} disabled={!canUndo} aria-label="Undo" title="Undo">
              <Undo2 size={17} aria-hidden="true" />
            </button>
            <button type="button" className="key is-quiet wideOnly" onClick={handleRedo} disabled={!canRedo} aria-label="Redo" title="Redo">
              <Redo2 size={17} aria-hidden="true" />
            </button>
            <button type="button" className="key is-quiet wideOnly" onClick={() => setInfoOpen(true)} aria-label="How it works" title="How it works (?)">
              <CircleHelp size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="key is-quiet hasText cueKey"
              onClick={() => setCueOpen(true)}
              aria-label={cueOn ? 'Headphone cue is on. Open cue settings' : 'Set up headphone cue'}
              aria-haspopup="dialog"
              aria-pressed={cueOn}
            >
              <Headphones size={17} aria-hidden="true" />
              <span>Cue</span>
            </button>
            <button
              type="button"
              className="key is-quiet"
              onClick={() => setToolsOpen(true)}
              aria-label="Open tools"
              aria-haspopup="dialog"
              title="Share, clear, full screen"
            >
              <Menu size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        {cueOn && (
          <CueStrip
            cue={cue}
            draftBpm={pattern.bpm}
            isPlaying={isPlaying}
            rowName={soloName}
            onRevert={handleRevertToLive}
            onOpenPanel={() => setCueOpen(true)}
          />
        )}

        <main className="stage">
          {page === 'beat' && (
            <Board
              // Names and notes of recordings live outside the pattern, so a change to one redraws the rows.
              key={soundsVersion}
              pattern={pattern}
              heads={heads}
              followDraft={cueOn}
              barStart={currentBar * STEPS}
              selection={selection}
              tall={isTransposed}
              levelMode={levelMode}
              actions={actions}
            />
          )}
          {page === 'layers' && (
            <LanesView
              key={soundsVersion}
              pattern={pattern}
              heads={heads}
              followDraft={cueOn}
              selection={laneSelection}
              compact={isSmall}
              levelMode={levelMode}
              snapOn={snapOn}
              onToggleSnap={toggleSnap}
              onEdit={editLane}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onSelect={selectLane}
              onAdd={addLane}
              onRecordSound={() => openRecorder('new layer')}
              keysOpen={keysOpen}
              onToggleKeys={() => (keysOpen ? closeKeys() : setKeysOpen(true))}
              onDuplicate={duplicateLane}
              onDelete={deleteLane}
              onOpenPicker={openLanePicker}
              onToggleMute={toggleLaneMute}
              onAudition={auditionLane}
            />
          )}
          {page === 'piano' && (
            <PianoView
              key={soundsVersion}
              pattern={pattern}
              heads={heads}
              followDraft={cueOn}
              selection={pianoSelection}
              levelMode={levelMode}
              snapOn={snapOn}
              onToggleSnap={toggleSnap}
              onEdit={editPiano}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onSelect={setPianoSelection}
              onOpenPicker={(anchor) => openPicker({ page: 'piano', index: 0 }, anchor)}
              onAudition={auditionPiano}
              down={keysDown}
              onPress={pressKey}
              onRelease={releaseKey}
              recording={recording}
              onRecord={() => void handleRecord()}
              showKeys={hasKeyboard}
            />
          )}
          {page === 'pads' && (
            <PadsView
              levelMode={levelMode}
              pads={pads}
              pattern={pattern}
              recording={recording}
              showKeys={hasKeyboard}
              onOpenPicker={(index, anchor) => openPicker({ page: 'pads', index }, anchor)}
              onRecordSound={(index) => openRecorder({ page: 'pads', index })}
            />
          )}
          {keysShown && (
            <NoteKeys
              name={getInstrument(lane.kind).name}
              color={getInstrument(lane.kind).color}
              keys={keyList}
              firstKey={firstKey}
              down={keysDown}
              octave={wideKeys ? null : keysOctave}
              recording={recording}
              showKeys={hasKeyboard}
              onOctave={setKeysOctave}
              onRecord={() => void handleRecord()}
              onPress={pressKey}
              onRelease={releaseKey}
              onClose={closeKeys}
            />
          )}
          {countIn !== null && <CountIn left={countIn} label="Recording starts" />}
        </main>

        <footer className="dock">
          {panel && (
            <section className="panel" aria-label={panel === 'sound' ? 'Sound controls' : 'Effects'}>
              <PanelHandle onHide={() => showPanel(null)} />
              {panel === 'sound' ? (
                <SoundPanel
                  pattern={pattern}
                  tune={tuneTarget()}
                  volume={volume}
                  muted={muted}
                  cueVolume={cueOn ? cue.volume : null}
                  onBpm={handleBpmChange}
                  onFeel={handleFeelChange}
                  onBars={handleLoopLength}
                  onVolume={handleVolumeChange}
                  onCueVolume={cue.setVolume}
                  onMute={handleMuteToggle}
                  onGestureStart={beginGesture}
                  onGestureEnd={releaseGesture}
                />
              ) : (
                <FxPanel perform={perform} isPlaying={isPlaying} showKeys={hasKeyboard && page !== 'pads'} />
              )}
            </section>
          )}
          <div className="dockBar">
            <div className="transport" role="group" aria-label="Transport">
              <button
                type="button"
                className={`key is-bone playKey ${isPlaying ? 'is-live' : ''}`}
                onClick={() => void togglePlayback()}
                aria-label={isPlaying ? 'Pause loop' : 'Play loop'}
                title="Play / pause (Space)"
              >
                {isPlaying ? (
                  <Pause size={19} fill="currentColor" stroke="none" aria-hidden="true" />
                ) : (
                  <Play size={19} fill="currentColor" stroke="none" aria-hidden="true" />
                )}
              </button>
              <button type="button" className="key" onClick={stopSequencer} aria-label="Stop and rewind" title="Stop and rewind">
                <Square size={13} fill="currentColor" stroke="none" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="key hasText levelKey"
                aria-pressed={levelMode}
                aria-label="Volume"
                title="Drag tiles, notes or pads up and down to change their volume (L)"
                onClick={() => setLevelMode(!levelMode)}
              >
                <SlidersVertical size={17} aria-hidden="true" />
                <span>Volume</span>
              </button>
              {page === 'pads' ? (
                <button type="button" className="key hasText recordKey" aria-pressed={recording} aria-label="Record pads" title="Write your pad hits onto the tiles" onClick={() => void handleRecord()}>
                  <i aria-hidden="true" />
                  <span>Record pads</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="key hasText"
                  onClick={handleShuffle}
                  aria-label="Shuffle"
                  title={page === 'piano' ? 'New chords and a tune in your key' : page === 'layers' ? 'New chords in your key' : 'New beat with your sounds'}
                >
                  <Dices size={17} aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              )}
            </div>
            <LoopScreen
              pattern={pattern}
              live={cue.live}
              heads={heads}
              currentBar={page === 'beat' ? currentBar : null}
              muted={muted}
              onSelectBar={handleSelectBar}
            />
            <div className="panelTabs" role="group" aria-label="Controls">
              <button type="button" className="key hasText" aria-expanded={panel === 'sound'} onClick={() => showPanel(panel === 'sound' ? null : 'sound')}>
                Sound
              </button>
              <button type="button" className="key hasText" aria-expanded={panel === 'fx'} onClick={() => showPanel(panel === 'fx' ? null : 'fx')}>
                Effects
              </button>
            </div>
          </div>
        </footer>
      </div>

      {swipe && (
        <div className="swipeNote" style={{ left: swipe.x, top: swipe.y }} role="status">
          {swipeNote}
        </div>
      )}

      {pickerContent && <InstrumentPicker {...pickerContent} anchor={pickerAnchorRef.current} onRecord={recordForPicker} onShape={(kind) => {
            setPicker(null);
            setRecorder({ kind, target: null });
          }} onClose={closePicker} />}

      {recorder && (
        <SoundRecorder
          kind={recorder.kind}
          onListen={handleListen}
          onTake={placeRecording}
          onPlay={playRecording}
          onDelete={removeRecording}
          onClose={() => setRecorder(null)}
        />
      )}

      {toolsOpen && (
        <ToolsDrawer
          midi={midi}
          updateReady={updateReady}
          onHome={() => goInside(false)}
          canUndo={canUndo}
          canRedo={canRedo}
          hoverSound={hoverSound}
          audioUnlocked={audio.unlocked}
          muted={muted}
          onClear={handleClear}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onHoverToggle={handleHoverToggle}
          onShare={() => {
            void handleShare();
          }}
          onDownload={() => void handleDownload()}
          onImport={() => fileInputRef.current?.click()}
          isFullscreen={isFullscreen}
          onFullscreen={() => void toggleFullscreen()}
          onOpenCue={() => {
            setToolsOpen(false);
            setCueOpen(true);
          }}
          onOpenGuide={() => {
            setToolsOpen(false);
            setInfoOpen(true);
          }}
          clearing={page === 'layers' || page === 'piano' ? page : 'tiles'}
          onClose={closeTools}
        />
      )}

      {cueOpen && <CuePanel cue={cue} onTest={handleCueTest} onClose={closeCue} />}

      {infoOpen && <InfoModal onClose={closeInfo} />}

      <input
        ref={fileInputRef}
        type="file"
        hidden
        aria-label="Import a Picardysound loop"
        accept={isAppleTouch ? undefined : FILE_EXTENSION}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Cleared so the same file can be picked twice in a row.
          event.target.value = '';
          if (file) void handleImport(file);
        }}
      />

      {toast && (
        <div className="toast" role="status" aria-live="polite" key={toast.id}>
          {toast.text}
        </div>
      )}
    </>
  );
}
