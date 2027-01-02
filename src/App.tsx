import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CircleHelp, Dices, Headphones, Menu, Pause, Play, Redo2, SlidersVertical, Square, Undo2 } from 'lucide-react';
import { BeatBar } from './components/BeatBar';
import { Board, type BoardActions, type Cell } from './components/Board';
import { CuePanel } from './components/CuePanel';
import { CountIn } from './components/CountIn';
import { CueStrip } from './components/CueStrip';
import { Home } from './components/Home';
import { InfoModal } from './components/InfoModal';
import { InstrumentPicker } from './components/InstrumentPicker';
import { LanesView, nextNoteOffset, type LaneSelection } from './components/LanesView';
import { LoopScreen } from './components/LoopScreen';
import { Keyboard, type PlayStyle } from './components/Keyboard';
import { MasterPanel } from './components/MasterPanel';
import { PadsView } from './components/PadsView';
import { PianoView } from './components/PianoView';
import { FX_KEYS, FxPanel, FxTarget, PanelHandle, ROLL_KEYS, SoundPanel, type Feel, type TuneTarget } from './components/Panel';
import { AudioDialog } from './components/AudioDialog';
import { NewBeatDialog } from './components/NewBeatDialog';
import { SoundRecorder } from './components/SoundRecorder';
import { ToolsDrawer } from './components/ToolsDrawer';
import { getAudioEngine, type AudioStatus, type Bus, type HeldVoice, type OutputLoss } from './audio/engine';
import { HOLD_FX, canUseFx } from './audio/roomFx';
import { stepInScale } from './audio/harmony';
import { clamp } from './audio/theory';
import { PITCH_RANGE, STEPS, getInstrument, noteFor, type GenreId, type InstrumentKind, type RecKind } from './data/instruments';
import { generateShuffleSteps } from './data/shuffle';
import { styleLoop, styleName } from './data/styles';
import { useCue } from './hooks/useCue';
import { useEvent } from './hooks/useEvent';
import { useLooper } from './hooks/useLooper';
import { useMidi } from './hooks/useMidi';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePads } from './hooks/usePads';
import { patternKey, usePatternHistory } from './hooks/usePatternHistory';
import { usePerform } from './hooks/usePerform';
import type { Rolls } from './lib/roll';
import type { Scope, Zone } from './lib/zones';
import { useSequencer } from './hooks/useSequencer';
import { useTileGestures } from './hooks/useTileGestures';
import { allKeys, homeIndex, wideKeys } from './lib/keyboard';
import { NOTE_KEYS, offsetForMidi } from './lib/keys';
import { LANES, NOTE_RANGE, homePitch, levelNote, newLane, shuffleLanes, suggestKind, tuneNote, type HeldNote, type Lane } from './lib/lanes';
import { LEVEL_REST, gainOf, levelOf, withLevel } from './lib/level';
import { hasSound, layersHaveSound, nextOffset, resolveKind, resolveNote, withSolo, type PlaybackLayers, type PlayedNote, type Solo } from './lib/layers';
import { changePace, repeatEvery, spanLabel, type LoopTarget } from './lib/looper';
import { forgetAside, putAside, readAside } from './lib/mine';
import {
  PIANO_RANGE,
  changePianoSound,
  findNote,
  inKey,
  movePianoNote,
  pianoRows,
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
  withRowSpeed,
  type AppState,
  type PatternSnapshot,
} from './lib/state';
import { isTouching } from './lib/fingers';
import type { Speed } from './lib/speed';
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
const FOLLOW_KEY = 'picardy-follow';
const PLAY_KEY = 'picardy-play-style';
const PLAY_DEFAULTS: PlayStyle = { sustain: false, slide: false, chords: false, easy: false };
/** A slide starts from the last note only while it is still in your ears, in milliseconds. */
const SLIDE_MEMORY = 2500;

function readPlayStyle(): PlayStyle {
  try {
    const saved = JSON.parse(window.localStorage.getItem(PLAY_KEY) ?? '{}') as Partial<PlayStyle>;
    return { sustain: saved.sustain === true, slide: saved.slide === true, chords: saved.chords === true, easy: saved.easy === true };
  } catch {
    return PLAY_DEFAULTS;
  }
}

function readFollow(): boolean {
  try {
    return window.localStorage.getItem(FOLLOW_KEY) === 'on';
  } catch {
    return false;
  }
}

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
      putAside(base, patternKey(shared), patternKey, UNTOUCHED);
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

/** Marks the history entry made by going in. */
const INSIDE_STEP = 'picardy-inside';
const isInsideStep = () => window.history.state === INSIDE_STEP;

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
  /** The bar Follow has turned to, or null while it isn't turning any. */
  const [followedBar, setFollowedBar] = useState<number | null>(null);
  const currentBar = followedBar !== null && followedBar * STEPS < loopSteps ? followedBar : Math.floor(selection.step / STEPS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pitchScope, setPitchScope] = useState<'row' | 'tile'>('row');
  const [page, setPage] = useState<Page>('beat');
  const pageRef = useRef(page);
  pageRef.current = page;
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
  const [follow, setFollow] = useState(readFollow);
  const changeFollow = useEvent((on: boolean) => {
    setFollow(on);
    try {
      window.localStorage.setItem(FOLLOW_KEY, on ? 'on' : 'off');
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  });
  const [laneSelection, setLaneSelection] = useState<LaneSelection>({ lane: 0, start: null });
  const [pianoSelection, setPianoSelection] = useState<PianoNoteId | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const [masterOpen, setMasterOpen] = useState(false);
  const [mine, setMine] = useState(readAside);
  /** What Master lets through on its own. Never saved into the loop. */
  const [solo, setSolo] = useState<Solo | null>(null);
  const soloRef = useRef(solo);
  soloRef.current = solo;
  const [padsMuted, setPadsMuted] = useState(false);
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
  /** What each mix plays, once Master's solo applies. It isolates the loop you are editing. */
  const soloedRef = useRef<{ from: PatternSnapshot; solo: Solo | null; to: PatternSnapshot } | null>(null);
  const cueLayers = cue.getLayers;
  const getLayers = useCallback((): PlaybackLayers => {
    const layers = cueLayers();
    const only = soloRef.current;
    if (!only) return layers;
    const from = layers.cue ?? layers.live;
    if (soloedRef.current?.from !== from || soloedRef.current.solo !== only) soloedRef.current = { from, solo: only, to: withSolo(from, only) };
    const { to } = soloedRef.current;
    return layers.cue ? { ...layers, cue: to } : { ...layers, live: to };
  }, [cueLayers]);
  const previewBusRef = useRef<Bus>('live');
  previewBusRef.current = cueOn ? 'cue' : 'live';

  useEffect(() => engine.subscribe(() => setAudio(engine.getStatus())), [engine]);
  const warnHeavy = useEvent(() => notify('This loop is heavier than your device can play, so some notes are skipped. Mute a layer to bring them back.'));
  useEffect(() => engine.onStrain(warnHeavy), [engine, warnHeavy]);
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
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`);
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
    (kind: InstrumentKind, { offset, chord, gain }: PlayedNote, velocity: number, zone: Zone = pageRef.current) => {
      const ok = engine.triggerPreview(kind, offset, 60 / patternRef.current.bpm / 4, velocity, previewBusRef.current, chord, gain, zone);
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
  const rollsRef = useRef<Rolls>({});
  const padStepRef = useRef<(step: number, time: number, stepDur: number) => void>(() => {});
  /** True while the keys are recording a loop. */
  const loopingRef = useRef(false);
  const loopStageRef = useRef<ReturnType<typeof useLooper>['stage']>('idle');
  const sequencer = useSequencer({
    getLayers,
    onBar: cue.onBar,
    getRolls: () => rollsRef.current,
    canRunEmpty: () => recordingRef.current || loopingRef.current,
    onSchedule: (step, time, stepDur) => {
      if (step >= 0) {
        engine.tickFx(step, time, stepDur);
        padStepRef.current(step, time, stepDur);
      }
      // Clicks stop once a take loops: from then on you can hear the time in what you played.
      if ((recordingRef.current || loopStageRef.current === 'count' || loopStageRef.current === 'take') && step % 4 === 0) {
        engine.trigger('rim', step % 16 === 0 ? 7 : 0, time, stepDur, 0.6, previewBusRef.current);
      }
    },
    onEmpty: notifyEmpty,
    onBlocked: notifyBlocked,
  });
  const { isPlaying, heads, nearestStep, position, realign, toggle: togglePlayback, pause: pauseSequencer, stop: stopSequencer } = sequencer;

  /** Effects follow the page you're on. Master, or Everything in the panel, puts them on the whole room. */
  const [fxAll, setFxAll] = useState(false);
  const fxScope: Scope = masterOpen || fxAll ? 'master' : page;
  const effects = usePerform({
    isPlaying,
    bpm: (cue.live ?? pattern).bpm,
    scope: fxScope,
    saved: pattern.fx,
    save: (update, coalesce) =>
      applyPattern(
        (current) => {
          const fx = update(current.fx);
          return fx === current.fx ? current : { ...current, fx };
        },
        { coalesce },
      ),
  });
  const perform = effects.current;
  rollsRef.current = effects.rollsRef.current;

  /** What the keys play and record into. */
  const keysTarget: LoopTarget = page === 'piano' ? 'piano' : laneSelection.lane;
  const looperClock = useMemo(
    () => ({ position, realign, startFromTop: sequencer.startFromTop, stop: stopSequencer, isPlaying }),
    [isPlaying, position, realign, sequencer.startFromTop, stopSequencer],
  );
  const looper = useLooper({
    sequencer: looperClock,
    getPattern: useCallback(() => patternRef.current, []),
    target: keysTarget,
    hasSound: () => layersHaveSound(getLayers()),
    apply: applyPattern,
    beginGesture,
    releaseGesture,
    endGesture,
    snap: snapOn,
    runningRef: loopingRef,
    onLooped: (span) => notify(`Looping ${spanLabel(span)}. Keep playing to add more.`),
  });
  loopStageRef.current = looper.stage;
  /** Finish what the keys are recording. A take you were playing is kept. */
  const endLooping = () => {
    if (looper.stage === 'idle') return;
    looper.loopIt();
    looper.finish();
  };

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
    if (looper.stage === 'count') {
      let frame = 0;
      const tick = () => {
        const left = looper.beatsLeft();
        setCountIn(left !== null && left > 0 ? Math.min(left, 6) : null);
        frame = requestAnimationFrame(tick);
      };
      tick();
      return () => cancelAnimationFrame(frame);
    }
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
  }, [looper.beatsLeft, looper.stage, position, recording]);

  /** Where something played now lands in the take. Null before it starts, but a touch early still counts as on time. */
  const takeStep = (at: number | null): number | null => (at === null || at < takeFromRef.current - 0.5 ? null : Math.max(takeFromRef.current, at));

  useEffect(() => {
    if (recording && !isPlaying) stopRecording();
  }, [isPlaying, recording, stopRecording]);

  const getPattern = useCallback(() => patternRef.current, []);
  const playPad = useEvent((pad: Pad, when?: number, stepDur?: number) => {
    if (padsMuted) return;
    const note = { ...resolveKind(patternRef.current, pad.kind, pad.offset), gain: gainOf(levelOf(pad)) };
    if (when !== undefined && stepDur !== undefined) {
      engine.trigger(pad.kind, note.offset, when, stepDur, 0.92, previewBusRef.current, note.chord, note.gain, 'pads');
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
    if (!recordingRef.current && !loopingRef.current && !layersHaveSound(getLayers())) {
      pauseSequencer();
      notify('Paused. Nothing left to play.');
    }
  }, [getLayers, cue.live, cue.solo, isPlaying, looper.stage, notify, laneSelection.lane, pattern, pauseSequencer, recording, selection.row, solo]);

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
  const holdVoice = useEvent((id: string | number, kind: InstrumentKind, offset: number, gain: number, byHand?: { from?: number }) => {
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
    const voice = engine.startHeld(kind, note.offset, 0, 0.85, previewBusRef.current, note.chord, gain, { ...byHand, byHand: byHand !== undefined, zone: pageRef.current });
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
    if (next.lane !== laneSelection.lane) endLooping();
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

  const roomyKeys = useMediaQuery('(min-width: 1000px) and (min-height: 561px)');
  const [keysOpen, setKeysOpen] = useState({ layers: roomyKeys, piano: false });
  const [playStyle, setPlayStyle] = useState(readPlayStyle);
  const keysKind = page === 'piano' ? pattern.piano.kind : page === 'layers' ? lane?.kind : undefined;
  const keysShown = keysKind !== undefined && ((page === 'layers' && keysOpen.layers) || (page === 'piano' && keysOpen.piano));
  const keyList = useMemo(() => (keysKind ? allKeys({ key: pattern.key, scale: pattern.scale, chord: pattern.chord }, keysKind) : []), [keysKind, pattern.chord, pattern.key, pattern.scale, soundsVersion]);
  useEffect(() => {
    if (keysShown && keysKind && audio.unlocked) engine.prepare(keysKind);
  }, [audio.unlocked, engine, keysKind, keysShown, soundsVersion]);
  /** Notes the computer's keyboard plays, from the home note up. */
  const typedNotes = () => {
    const wide = wideKeys(keyList, playStyle.easy);
    return wide.slice(homeIndex(wide)).map((key) => key.offset);
  };

  /** Everything sounding from the keys. A chord from one finger is several entries with the same `finger`. */
  const keysHeldRef = useRef(new Map<string, { finger: string; offset: number; ringing: boolean }>());
  const [keysDown, setKeysDown] = useState<ReadonlySet<number>>(new Set());
  const showKeysDown = () => setKeysDown(new Set([...keysHeldRef.current.values()].map((key) => key.offset)));
  const lastPlayedRef = useRef<{ offset: number; at: number } | null>(null);

  const letGo = (id: string) => {
    keysHeldRef.current.delete(id);
    dropVoice(id);
    looper.noteOff(id);
  };
  const letRingingGo = () => {
    for (const [id, key] of [...keysHeldRef.current]) if (key.ringing) letGo(id);
  };

  const pressKey = useEvent((finger: string, pressed: number) => {
    const current = patternRef.current;
    const target = page === 'piano' ? current.piano : current.lanes[laneSelection.lane];
    const held = keysHeldRef.current;
    if (!target || [...held.values()].some((key) => key.finger === finger && !key.ringing)) return;
    // Sustain lasts until the next notes, so chords never pile up into mud.
    if (![...held.values()].some((key) => !key.ringing)) letRingingGo();
    const { kind } = target;
    const inst = getInstrument(kind);
    const root = resolveKind(current, kind, pressed).offset;
    const midi = (inst.baseMidi ?? 60) + root;
    const offsets = playStyle.chords && inst.pitched ? [0, 2, 4].map((up) => root + stepInScale(midi, current.key, current.scale, up) - stepInScale(midi, current.key, current.scale, 0)) : [root];
    const last = lastPlayedRef.current;
    const from = playStyle.slide && last && last.offset !== root && performance.now() - last.at < SLIDE_MEMORY ? last.offset : undefined;
    lastPlayedRef.current = { offset: root, at: performance.now() };
    const sound = () =>
      offsets.forEach((offset, index) => {
        const id = `${finger}/${index}`;
        if (held.has(id)) holdVoice(id, kind, offset, gainOf(levelOf(target)), { from: index === 0 ? from : undefined });
      });
    offsets.forEach((offset, index) => {
      const id = `${finger}/${index}`;
      for (const [other, key] of [...held]) if (key.ringing && key.offset === offset) letGo(other);
      if (held.has(id)) letGo(id);
      held.set(id, { finger, offset, ringing: false });
      looper.noteOn(id, offset, index === 0 && from !== undefined ? true : undefined);
    });
    showKeysDown();
    if (engine.isUnlocked()) sound();
    else void engine.unlock().then((ok) => ok && sound());
  });
  const releaseKey = useEvent((finger: string) => {
    let changed = false;
    for (const [id, key] of [...keysHeldRef.current]) {
      if (key.finger !== finger || key.ringing) continue;
      changed = true;
      lastPlayedRef.current = lastPlayedRef.current && { ...lastPlayedRef.current, at: performance.now() };
      if (playStyle.sustain) key.ringing = true;
      else letGo(id);
    }
    if (changed) showKeysDown();
  });
  const releaseKeys = useEvent(() => {
    if (keysHeldRef.current.size === 0) return;
    for (const id of [...keysHeldRef.current.keys()]) letGo(id);
    showKeysDown();
  });
  useEffect(() => {
    window.addEventListener('blur', releaseKeys);
    return () => window.removeEventListener('blur', releaseKeys);
  }, [releaseKeys]);
  const changePlayStyle = useEvent((patch: Partial<PlayStyle>) => {
    const next = { ...playStyle, ...patch };
    setPlayStyle(next);
    if (patch.sustain === false) {
      letRingingGo();
      showKeysDown();
    }
    try {
      window.localStorage.setItem(PLAY_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  });
  /** The keyboard and the controls together would leave no room for the notes. Opening the controls again brings both. */
  const makeRoomForKeys = () => {
    if (window.innerHeight < 1000) setPanel(null);
  };
  const toggleKeys = (which: 'layers' | 'piano') => {
    if (keysOpen[which]) {
      releaseKeys();
      endLooping();
    } else makeRoomForKeys();
    setKeysOpen({ ...keysOpen, [which]: !keysOpen[which] });
  };

  const paceSound = useEvent((target: LoopTarget, factor: 0.5 | 2) => {
    endLooping();
    endGesture();
    const before = stepsIn(patternRef.current);
    const next = changePace(patternRef.current, target, factor);
    applyPattern(next);
    // Notes have new starts, so nothing is chosen any more.
    if (target === 'piano') setPianoSelection(null);
    else setLaneSelection({ lane: target, start: null });
    if (stepsIn(next) > before) notify(`The loop is now ${spanLabel(stepsIn(next))} long. Everything else repeats to fill it.`);
  });
  const setEnergy = useEvent((energy: number) => applyPattern((current) => (current.energy === energy ? current : { ...current, energy }), { coalesce: 'energy' }));
  const changeRepeat = useEvent((target: LoopTarget, span: number) => {
    endGesture();
    const longer = span > stepsIn(patternRef.current);
    applyPattern((current) => repeatEvery(current, target, span));
    if (longer) notify(`The loop is now ${spanLabel(span)} long. Everything else repeats to fill it.`);
  });

  const dialogOpen = home || newOpen || audioOpen || infoOpen || toolsOpen || cueOpen || picker !== null || recorder !== null;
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
    const { offset } = resolveKind(pattern, kind, offsetForMidi(kind, pattern.key, note, page === 'layers' ? PIANO_RANGE : undefined));
    if (page === 'layers') pressKey(id, offset);
    else playKind(kind, offset);
  });

  const toggleLaneMute = useEvent((index: number) => {
    endGesture();
    editLane(index, (current) => ({ ...current, muted: !current.muted }));
  });

  const insertLane = (at: number, next: Lane) => {
    endLooping();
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
    endLooping();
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
        range: heldNote ? NOTE_RANGE : undefined,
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
        onChange: (value) => setLanePitch(heldNote ? clamp(Math.round(value), -NOTE_RANGE, NOTE_RANGE) : toNote(value)),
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
  // Turns to the bar that is playing, and waits while you are touching something.
  const followsBars = follow && isPlaying && page === 'beat' && loopSteps > STEPS;
  const followedRef = useRef<number | null>(null);
  useEffect(() => {
    if (!followsBars) return;
    const turn = () => {
      const { playhead, pages } = heads.get();
      const head = cueOn ? playhead : pages.beat;
      if (head < 0 || isTouching()) return;
      const bar = Math.floor((head % loopSteps) / STEPS);
      if (bar === followedRef.current) return;
      followedRef.current = bar;
      setFollowedBar(bar);
    };
    const unsubscribe = heads.subscribe(turn);
    return () => {
      unsubscribe();
      // Stay on the bar you were looking at.
      if (followedRef.current !== null) handleSelectBar(followedRef.current);
      followedRef.current = null;
      setFollowedBar(null);
    };
  }, [cueOn, followsBars, handleSelectBar, heads, loopSteps]);
  const pickBar = (bar: number) => {
    followedRef.current = null;
    if (follow) changeFollow(false);
    handleSelectBar(bar);
  };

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
    const next = patternFromShuffle(base, steps, base.bpm);
    applyPattern(next);
    setSelection(firstActiveCell(next));
    setPitchScope('row');
    notify('New beat. Your sounds, tempo and layers stay.');
  };

  /** In to the instrument, or back out to the home page. Going in is a step in the browser's history, so its back gesture leads home. */
  const goInside = (inside: boolean) => {
    if (inside && !isInsideStep()) window.history.pushState(INSIDE_STEP, '');
    if (!inside && isInsideStep()) window.history.back();
    else showInside(inside);
  };
  const showInside = useEvent((inside: boolean) => {
    if (!inside) {
      stopRecording();
      endLooping();
      releaseKeys();
      pads.releaseAll();
      effects.release();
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
  });
  useEffect(() => {
    // The home page showing on the inside step would send its own Back key out of the app.
    if (boot.shared || !wasInside()) window.history.replaceState(null, '');
    const onStep = () => showInside(isInsideStep());
    // A link opened over a running app only changes the address, so it has to be read again.
    const onAddress = () => {
      if (shareTokenFromHash(window.location.hash)) window.location.reload();
    };
    window.addEventListener('popstate', onStep);
    window.addEventListener('hashchange', onAddress);
    return () => {
      window.removeEventListener('popstate', onStep);
      window.removeEventListener('hashchange', onAddress);
    };
  }, [boot.shared, showInside]);

  const handleClear = () => {
    endGesture();
    const current = patternRef.current;
    if (page === 'layers') {
      if (current.lanes.length === 0) {
        notify('There are no layers to clear.');
        return;
      }
      endLooping();
      applyPattern((latest) => ({ ...latest, lanes: [] }));
      notify('Layers cleared. Undo brings them back.');
      return;
    }
    if (page === 'piano') {
      if (current.piano.notes.length === 0) {
        notify('The piano is already clear.');
        return;
      }
      endLooping();
      editPiano(({ span: _span, ...piano }) => ({ ...piano, notes: [] }));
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

  const togglePageMute = useEvent((which: Page) => {
    if (which === 'pads') {
      setPadsMuted(!padsMuted);
      return;
    }
    endGesture();
    applyPattern((current) =>
      which === 'beat'
        ? { ...current, beatMuted: !current.beatMuted }
        : which === 'layers'
          ? { ...current, lanesMuted: !current.lanesMuted }
          : { ...current, piano: { ...current.piano, muted: !current.piano.muted } },
    );
  });
  const pageMuted: Record<Page, boolean> = { beat: pattern.beatMuted, layers: pattern.lanesMuted, piano: pattern.piano.muted, pads: padsMuted };

  /** Swap in another whole loop. Undo brings the last one back. */
  const swapLoop = (next: PatternSnapshot) => {
    endLooping();
    stopRecording();
    endGesture();
    effects.release();
    applyPattern(next);
    setSolo(null);
    setNewOpen(false);
    setSelection(firstActiveCell(next));
    setPitchScope('row');
    setLaneSelection({ lane: 0, start: null });
    setPianoSelection(null);
  };

  const startNewBeat = () => {
    const fresh = createDefaultPattern();
    stopSequencer();
    swapLoop({ ...fresh, tiles: fresh.tiles.map((row) => row.map(() => false)) });
    setPage('beat');
    setMasterOpen(false);
    setSelection({ row: 0, step: 0 });
    notify('Clean board. Tap a tile or press Shuffle. Undo brings your last loop back.');
  };

  const startStyle = (id: GenreId) => {
    const next = styleLoop(id);
    swapLoop(next);
    notify(`${styleName(id)} at ${next.bpm} BPM. Change anything. Undo brings your loop back.`);
    // The new loop is drawn before it plays.
    if (!isPlaying) requestAnimationFrame(() => void togglePlayback());
  };

  const backToMine = () => {
    if (!mine) return;
    swapLoop(patternOf(mine));
    forgetAside();
    setMine(null);
    setIsShared(false);
    setToolsOpen(false);
    notify('Your own loop is back.');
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
    const { live } = cue;
    if (!live) return;
    endGesture();
    // Effects are already heard in the room, so they aren't part of what goes back.
    applyPattern((current) => ({ ...live, fx: current.fx }));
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
      swapLoop(moved.pattern);
      if (JSON.stringify(moved.pads) !== JSON.stringify(pads.pads)) pads.loadBank(moved.pads);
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
        window.history.replaceState(window.history.state, '', `#p=${token}`);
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
          if (fx && !event.repeat && canUseFx(fx.id, isPlaying, perform.latch)) {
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
        else if (key === 'h') masterOpen ? setMasterOpen(false) : showPanel(panel ? null : lastTabRef.current);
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

  const toggleMaster = useEvent(() => {
    // On a small screen the panel would cover what Master just opened.
    if (!masterOpen && isSmall) setPanel(null);
    setFxAll(false);
    setMasterOpen(!masterOpen);
  });

  const goTo = (next: Page) => {
    setMasterOpen(false);
    if (next === page) return;
    stopRecording();
    endLooping();
    pads.releaseAll();
    releaseKeys();
    voicesRef.current.forEach((voice) => voice.stop());
    voicesRef.current.clear();
    setFxAll(false);
    if ((next === 'layers' && keysOpen.layers && patternRef.current.lanes.length > 0) || (next === 'piano' && keysOpen.piano)) makeRoomForKeys();
    setPage(next);
  };

  /** Cue is one press once it has been set up. The first time, it asks which outputs to use. */
  const toggleCue = () => {
    if (cueOn) {
      cue.disconnect();
      return;
    }
    const route = cue.lastRoute();
    if (!route) {
      setCueOpen(true);
      return;
    }
    // Straight from the press: Safari refuses to switch outputs any later.
    cue.connect(route).catch(() => setCueOpen(true));
  };

  const openFromMaster = (next: Page, index?: number) => {
    goTo(next);
    if (index === undefined) return;
    if (next === 'beat') setSelection((previous) => ({ row: index, step: previous.step }));
    if (next === 'layers') setLaneSelection({ lane: index, start: null });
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
      speed: pattern.rowSpeed[index],
      onSpeed: (speed: Speed) => {
        endGesture();
        applyPattern((current) => withRowSpeed(current, index, speed));
      },
      onSelect: (kind: InstrumentKind) => handleInstrumentSelect(index, kind),
      onToggleMute: () => handleToggleRowMute(index),
    };
  };
  /** Messages take over the screen in the dock, so they never cover something to press. Over a dialog they float instead. */
  const message = toast && (
    <div className={`toast ${dialogOpen ? 'is-floating' : ''}`} role="status" aria-live="polite" key={toast.id}>
      <span>{toast.text}</span>
      {/* A message that offers Undo has the key for it: on a phone there is little room for one elsewhere. */}
      {/\bUndo\b/.test(toast.text) && canUndo && !dialogOpen && (
        <button
          type="button"
          className="key"
          onClick={() => {
            setToast(null);
            handleUndo();
          }}
        >
          Undo
        </button>
      )}
    </div>
  );
  const pickerContent = pickerProps();

  return (
    <>
      {home && (
        <Home
          pattern={pattern}
          shared={isShared}
          started={patternKey(pattern) !== UNTOUCHED}
          onEnter={() => goInside(true)}
          onMine={mine ? () => {
            goInside(true);
            backToMine();
          } : undefined}
          onPlay={() => {
            goInside(true);
            void togglePlayback();
          }}
          onNew={() => setNewOpen(true)}
          onGuide={() => {
            goInside(true);
            setInfoOpen(true);
          }}
        />
      )}
      {dialogOpen && message}
      <div className={`console ${levelMode ? 'is-levels' : ''}`} hidden={home}>
        <header className="topBar">
          <h1 className="wordmark">
            <button type="button" onClick={() => goInside(false)} aria-label="Picardysound home page" title="Home page">
              Picardysound
            </button>
          </h1>
          <nav className="pageTabs" aria-label="Pages">
            {PAGES.map(({ id, label }) => (
              <button type="button" key={id} className={pageMuted[id] ? 'is-muted' : undefined} aria-current={page === id ? 'page' : undefined} aria-label={pageMuted[id] || effects.active[id].length > 0 ? [label, pageMuted[id] && 'muted', effects.active[id].length > 0 && 'effects on'].filter(Boolean).join(', ') : undefined} onClick={() => goTo(id)}>
                {label}
                {effects.active[id].length > 0 && <i className="fxDot" title={effects.active[id].join(', ')} />}
              </button>
            ))}
          </nav>
          <div className="tools" role="group" aria-label="Tools">
            <button type="button" className="key is-quiet" onClick={handleUndo} disabled={!canUndo} aria-label="Undo" title="Undo">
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
            <BeatBar
              bars={barsIn(pattern)}
              currentBar={currentBar}
              onSelectBar={pickBar}
              follow={follow}
              onToggleFollow={() => changeFollow(!follow)}
              energy={pattern.energy}
              onEnergy={setEnergy}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onNew={() => setNewOpen(true)}
              muted={pattern.beatMuted}
              onToggleMute={() => togglePageMute('beat')}
            />
          )}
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
              follow={follow}
              onFollow={changeFollow}
              onEdit={editLane}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onSelect={selectLane}
              onAdd={addLane}
              onRecordSound={() => openRecorder('new layer')}
              pageMuted={pattern.lanesMuted}
              onTogglePageMute={() => togglePageMute('layers')}
              keysOpen={keysOpen.layers}
              onToggleKeys={() => toggleKeys('layers')}
              onRepeat={changeRepeat}
              onPace={paceSound}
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
              follow={follow}
              onFollow={changeFollow}
              onEdit={editPiano}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onSelect={setPianoSelection}
              onOpenPicker={(anchor) => openPicker({ page: 'piano', index: 0 }, anchor)}
              onAudition={auditionPiano}
              down={keysDown}
              onPress={pressKey}
              onRelease={releaseKey}
              pageMuted={pattern.piano.muted}
              onTogglePageMute={() => togglePageMute('piano')}
              keysOpen={keysOpen.piano}
              onToggleKeys={() => toggleKeys('piano')}
              onRepeat={(span) => changeRepeat('piano', span)}
              onPace={(factor) => paceSound('piano', factor)}
              showKeys={hasKeyboard && !keysShown}
            />
          )}
          {page === 'pads' && (
            <PadsView
              levelMode={levelMode}
              pads={pads}
              pattern={pattern}
              recording={recording}
              showKeys={hasKeyboard}
              muted={padsMuted}
              onToggleMute={() => togglePageMute('pads')}
              onOpenPicker={(index, anchor) => openPicker({ page: 'pads', index }, anchor)}
              onRecordSound={(index) => openRecorder({ page: 'pads', index })}
            />
          )}
          {keysShown && (
            <Keyboard
              key={page}
              kind={keysKind}
              name={getInstrument(keysKind).name}
              color={getInstrument(keysKind).color}
              keys={keyList}
              down={keysDown}
              style={playStyle}
              onStyle={changePlayStyle}
              onBend={(semitones) => {
                engine.setBend(semitones);
                looper.bend(semitones);
              }}
              looper={looper}
              hasNotes={(page === 'piano' ? pattern.piano.notes : (lane?.notes ?? [])).length > 0}
              showKeys={hasKeyboard}
              roomy={roomyKeys}
              onPress={pressKey}
              onRelease={releaseKey}
              onClose={() => toggleKeys(page === 'piano' ? 'piano' : 'layers')}
            />
          )}
          {masterOpen && (
            <MasterPanel
              pattern={pattern}
              heads={heads}
              followDraft={cueOn}
              solo={solo}
              onSolo={setSolo}
              onMutePage={togglePageMute}
              padsMuted={padsMuted}
              effects={effects.active}
              onMute={(which, index) => {
                if (which === 'beat') handleToggleRowMute(index);
                else if (which === 'layers') toggleLaneMute(index);
                else togglePageMute('piano');
              }}
              onLevel={(which, index, level) => {
                if (which === 'beat') applyPattern((current) => withRowLevel(current, index, level), { history: false });
                else if (which === 'layers') editLane(index, (current) => withLevel(current, level), true);
                else editPiano((current) => withLevel(current, level), true);
              }}
              onGestureStart={beginGesture}
              onGestureEnd={releaseGesture}
              onOpen={openFromMaster}
              onHide={() => setMasterOpen(false)}
            />
          )}
          {countIn !== null && <CountIn left={countIn} label="Recording starts" />}
        </main>

        <footer className="dock">
          {panel && (
            <section className="panel" aria-label={panel === 'sound' ? 'Sound controls' : 'Effects'}>
              <div className="panelTop">
                {panel === 'fx' && (
                  <FxTarget
                    page={page}
                    everything={fxScope === 'master'}
                    locked={masterOpen}
                    pageActive={effects.active[page].length > 0}
                    roomActive={effects.active.master.length > 0}
                    onPick={setFxAll}
                  />
                )}
                <PanelHandle onHide={() => showPanel(null)} />
              </div>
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
                <FxPanel perform={perform} isPlaying={isPlaying} showKeys={hasKeyboard && page !== 'pads'} canLoop={fxScope !== 'pads'} onStart={beginGesture} onEnd={releaseGesture} />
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
              <button type="button" className="key stopKey" onClick={stopSequencer} aria-label="Stop and rewind" title="Stop and rewind">
                <Square size={13} fill="currentColor" stroke="none" aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`key hasText cueKey ${cueOn ? 'is-live' : ''}`}
                onClick={toggleCue}
                aria-pressed={cueOn}
                aria-label="Headphone cue"
                title={cueOn ? 'Back to one mix for everyone' : 'Work in your headphones while the room keeps playing'}
              >
                <Headphones size={17} aria-hidden="true" />
                <span>Cue</span>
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
                  className="key hasText shuffleKey"
                  onClick={handleShuffle}
                  aria-label="Shuffle"
                  title={page === 'piano' ? 'New chords and a tune in your key' : page === 'layers' ? 'New chords in your key' : 'New beat with your sounds'}
                >
                  <Dices size={17} aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              )}
            </div>
            <div className="screenWrap">
              <LoopScreen
                pattern={pattern}
                live={cue.live}
                heads={heads}
                muted={muted}
                soloing={solo !== null}
                open={masterOpen}
                onToggle={toggleMaster}
              />
              {!dialogOpen && message}
            </div>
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
          onAudio={
            hasSound(pattern)
              ? () => {
                  setToolsOpen(false);
                  setAudioOpen(true);
                }
              : undefined
          }
          onImport={() => fileInputRef.current?.click()}
          onMine={mine ? backToMine : undefined}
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

      {audioOpen && (
        <AudioDialog
          pattern={pattern}
          onSave={(bytes) => void saveFile(bytes, loopFileName(pattern.bpm, undefined, '.wav'), 'audio/wav').then((saved) => saved && notify('Audio saved. Your loop is in it, ready to send.'))}
          onClose={() => setAudioOpen(false)}
        />
      )}
      {newOpen && (
        <NewBeatDialog
          replaces={hasSound(pattern) && patternKey(pattern) !== UNTOUCHED}
          onEmpty={() => {
            goInside(true);
            startNewBeat();
          }}
          onStyle={(id) => {
            goInside(true);
            startStyle(id);
          }}
          onClose={() => setNewOpen(false)}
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
    </>
  );
}
