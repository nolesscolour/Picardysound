import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from 'react';
import { CircleHelp, Dices, Headphones, Menu, Pause, Play, Square } from 'lucide-react';
import { BarNav } from './components/BarNav';
import { Board, TransposedBoard, type Cell } from './components/Board';
import { ControlDeck, type PitchScope } from './components/Controls';
import { CuePanel } from './components/CuePanel';
import { CueStrip } from './components/CueStrip';
import { InfoModal } from './components/InfoModal';
import { InstrumentPicker } from './components/InstrumentPicker';
import { ToolsDrawer } from './components/ToolsDrawer';
import { getAudioEngine, type AudioStatus, type Bus, type OutputLoss } from './audio/engine';
import { clamp } from './audio/theory';
import { PITCH_RANGE, STEPS, getInstrument, type InstrumentKind } from './data/instruments';
import { generateShuffleSteps, pickShuffleBpm } from './data/shuffle';
import { useCue } from './hooks/useCue';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePatternHistory } from './hooks/usePatternHistory';
import { useSequencer } from './hooks/useSequencer';
import { layersHaveSound, nextOffset, resolveNote, type PlayedNote } from './lib/layers';
import {
  BPM_MAX,
  BPM_MIN,
  barsIn,
  countActiveTiles,
  countAllPitchEdits,
  createDefaultState,
  decodeShare,
  encodeShare,
  loadStoredState,
  patternFromShuffle,
  saveStoredState,
  shareTokenFromHash,
  stepsIn,
  withBars,
  type AppState,
  type PatternSnapshot,
} from './lib/state';

interface BootState {
  pattern: PatternSnapshot;
  volume: number;
  hoverSound: boolean;
  notice: string | null;
  stripHash: boolean;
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
        notice: 'Shared loop loaded — press play to hear it.',
        stripHash: true,
      };
    }
    return {
      pattern: patternOf(base),
      ...prefs,
      notice: 'That share link looked damaged, so we loaded your last loop.',
      stripHash: true,
    };
  }
  return { pattern: patternOf(base), ...prefs, notice: null, stripHash: false };
}

function firstActiveCell(pattern: PatternSnapshot): Cell {
  for (let row = 0; row < pattern.tiles.length; row++) {
    const step = pattern.tiles[row].findIndex(Boolean);
    if (step !== -1) return { row, step };
  }
  return { row: 0, step: 0 };
}

function withTile(pattern: PatternSnapshot, row: number, step: number, value: boolean): PatternSnapshot {
  if (pattern.tiles[row][step] === value) return pattern;
  const tiles = pattern.tiles.map((cells, r) =>
    r === row ? cells.map((cell, s) => (s === step ? value : cell)) : cells,
  );
  return { ...pattern, tiles };
}

export default function App() {
  const engine = getAudioEngine();
  const [boot] = useState(readBootState);
  const { pattern, canUndo, canRedo, apply: applyPattern, beginGesture, endGesture, undo, redo } = usePatternHistory(
    boot.pattern,
  );
  const patternRef = useRef(pattern);
  patternRef.current = pattern;

  const [volume, setVolume] = useState(boot.volume);
  const [hoverSound, setHoverSound] = useState(boot.hoverSound);
  const hoverSoundRef = useRef(hoverSound);
  hoverSoundRef.current = hoverSound;
  const [muted, setMuted] = useState(false);
  const [rawSelection, setSelection] = useState<Cell>(() => firstActiveCell(boot.pattern));
  // Undo or a shorter loop can remove the bar that was selected.
  const loopSteps = stepsIn(pattern);
  const selection: Cell = { row: rawSelection.row, step: rawSelection.step % loopSteps };
  const currentBar = Math.floor(selection.step / STEPS);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pitchScope, setPitchScope] = useState<PitchScope>('row');
  const [infoOpen, setInfoOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [cueOpen, setCueOpen] = useState(false);
  const [pickerRow, setPickerRow] = useState<number | null>(null);
  const pickerAnchorRef = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [audio, setAudio] = useState<AudioStatus>(() => engine.getStatus());
  const isTransposed = useMediaQuery(
    '(max-width: 860px) and (orientation: portrait), (max-width: 599px) and (orientation: landscape)',
  );

  const toastTimerRef = useRef<number | null>(null);
  const notify = useCallback((text: string) => {
    setToast({ id: Date.now() + Math.random(), text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  const cue = useCue({
    draftRef: patternRef,
    draft: pattern,
    selectedRow: selection.row,
    onDropped: useCallback(() => notify('Dropped — the room hears your edits.'), [notify]),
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

  // Arm audio on the first gesture of any kind. The ARM pill runs its own
  // unlock inside onClick so arming can never double as an accidental mute.
  useEffect(() => {
    const arm = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.pulsePill')) return;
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
    (kind: InstrumentKind, { offset, chord }: PlayedNote, velocity: number) => {
      const ok = engine.triggerPreview(kind, offset, 60 / patternRef.current.bpm / 4, velocity, previewBusRef.current, chord);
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
  const sequencer = useSequencer({
    getLayers: cue.getLayers,
    onBar: cue.onBar,
    onEmpty: notifyEmpty,
    onBlocked: notifyBlocked,
  });
  const { isPlaying, playhead, toggle: togglePlayback, pause: pauseSequencer, stop: stopSequencer } = sequencer;

  // If every sounding tile disappears or gets muted while playing, pause cleanly.
  useEffect(() => {
    if (!isPlaying) return;
    if (!layersHaveSound(cue.getLayers())) {
      pauseSequencer();
      notify('Loop paused — no unmuted notes left.');
    }
  }, [cue.getLayers, cue.live, cue.solo, isPlaying, notify, pattern.rowMuted, pattern.tiles, pauseSequencer, selection.row]);

  const loopPlayhead = playhead < 0 ? -1 : playhead % loopSteps;

  /* ----------------------------- derived pitch context ----------------------------- */

  const activeCount = countActiveTiles(pattern.tiles);
  const pitchEditCount = countAllPitchEdits(pattern);
  const mutedCount = pattern.rowMuted.filter(Boolean).length;
  const selectedInst = getInstrument(pattern.rowInstruments[selection.row]);
  const rowOffset = pattern.rowPitch[selection.row];
  const tileOffset = pattern.cellPitch[selection.row][selection.step];
  const effectiveOffset = rowOffset + (tileOffset ?? 0);
  const activeScopeOffset = pitchScope === 'row' ? rowOffset : (tileOffset ?? 0);

  /* ----------------------------- tile editing ----------------------------- */

  const selectTile = useCallback((row: number, step: number, scopeMode: 'auto' | 'row' | 'tile' | 'keep' = 'auto') => {
    setSelection({ row, step });
    if (scopeMode === 'row') setPitchScope('row');
    else if (scopeMode === 'tile') setPitchScope('tile');
    else if (scopeMode === 'auto') {
      setPitchScope(patternRef.current.cellPitch[row][step] !== null ? 'tile' : 'row');
    }
  }, []);

  const dragCleanupRef = useRef<(() => void) | null>(null);

  /** Single, discrete toggle used for touch taps, keyboard and assistive activation. */
  const toggleTileFromPointer = (row: number, step: number) => {
    endGesture();
    selectTile(row, step, 'auto');
    const nextValue = !patternRef.current.tiles[row][step];
    applyPattern((current) => withTile(current, row, step, nextValue));
    if (nextValue) {
      void engine.unlock().then((ok) => {
        if (ok) triggerEffective(row, step, 0);
      });
    }
  };

  const handleTilePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, row: number, step: number) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // Shift/Alt-click selects a tile for tuning without changing whether it is on.
    if (event.shiftKey || event.altKey) {
      event.preventDefault();
      selectTile(row, step, 'tile');
      document.getElementById(`tile-${row}-${step}`)?.focus({ preventScroll: true });
      void engine.unlock().then((ok) => {
        if (ok) triggerEffective(row, step, 0, 0.9);
      });
      return;
    }

    // Touch: wait for release so a swipe that scrolls the page never paints a tile.
    // Vertical panning is left to the browser.
    if (event.pointerType === 'touch') {
      dragCleanupRef.current?.();
      const pointerId = event.pointerId;
      const startX = event.clientX;
      const startY = event.clientY;
      const slop = 10;
      let settled = false;
      const detach = () => {
        window.removeEventListener('pointermove', onTouchMove);
        window.removeEventListener('pointerup', onTouchUp);
        window.removeEventListener('pointercancel', onTouchCancel);
        if (dragCleanupRef.current === detach) dragCleanupRef.current = null;
      };
      function onTouchMove(moveEvent: PointerEvent) {
        if (moveEvent.pointerId !== pointerId || settled) return;
        if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > slop) {
          settled = true;
          detach();
        }
      }
      function onTouchUp(upEvent: PointerEvent) {
        if (upEvent.pointerId !== pointerId) return;
        const wasTap = !settled && Math.hypot(upEvent.clientX - startX, upEvent.clientY - startY) <= slop;
        settled = true;
        detach();
        if (wasTap) toggleTileFromPointer(row, step);
      }
      function onTouchCancel(cancelEvent: PointerEvent) {
        if (cancelEvent.pointerId !== pointerId) return;
        settled = true;
        detach();
      }
      dragCleanupRef.current = detach;
      window.addEventListener('pointermove', onTouchMove, { passive: true });
      window.addEventListener('pointerup', onTouchUp);
      window.addEventListener('pointercancel', onTouchCancel);
      return;
    }

    dragCleanupRef.current?.();
    selectTile(row, step, 'auto');
    beginGesture();
    const targetValue = !patternRef.current.tiles[row][step];
    const visited = new Set<number>([row * loopSteps + step]);
    const applyCell = (nextRow: number, nextStep: number) => {
      applyPattern((current) => withTile(current, nextRow, nextStep, targetValue), { history: false });
      if (targetValue) triggerEffective(nextRow, nextStep, 25);
    };
    applyCell(row, step);
    if (targetValue) {
      void engine.unlock().then((ok) => {
        if (ok) triggerEffective(row, step, 0);
      });
    }

    const drag = { pointerId: event.pointerId, visited };
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      const target = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
      const element = target instanceof Element ? target.closest<HTMLElement>('[data-tile]') : null;
      if (!element) return;
      const nextRow = Number(element.dataset.row);
      const nextStep = Number(element.dataset.step);
      if (!Number.isInteger(nextRow) || !Number.isInteger(nextStep)) return;
      const id = nextRow * loopSteps + nextStep;
      if (drag.visited.has(id)) return;
      drag.visited.add(id);
      selectTile(nextRow, nextStep, 'auto');
      applyCell(nextRow, nextStep);
    };
    const finish = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      dragCleanupRef.current = null;
      endGesture();
    };
    dragCleanupRef.current = finish;
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const handleTileClick = (event: ReactMouseEvent<HTMLButtonElement>, row: number, step: number) => {
    // Mouse and touch presses are handled by pointer events; detail === 0 means keyboard or assistive activation.
    if (event.detail !== 0) return;
    toggleTileFromPointer(row, step);
  };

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

  const handleScopeChange = (scope: PitchScope) => setPitchScope(scope);

  const handlePitchChange = (raw: number) => {
    const value = clamp(Math.round(raw), -PITCH_RANGE, PITCH_RANGE);
    const { row, step } = selection;
    const scope = pitchScope;
    applyPattern(
      (current) => {
        if (scope === 'row') {
          if (current.rowPitch[row] === value) return current;
          return { ...current, rowPitch: current.rowPitch.map((item, index) => (index === row ? value : item)) };
        }
        const normalized = value === 0 ? null : value;
        if (current.cellPitch[row][step] === normalized) return current;
        return {
          ...current,
          cellPitch: current.cellPitch.map((cells, rowIndex) =>
            rowIndex === row ? cells.map((item, stepIndex) => (stepIndex === step ? normalized : item)) : cells,
          ),
        };
      },
      { coalesce: `pitch:${scope}:${row}:${step}` },
    );
    void engine.unlock().then((ok) => {
      if (ok) triggerEffective(row, step, 50);
    });
  };

  // With a scale on, one press moves to the next note in the scale, not a semitone that snaps back.
  const handlePitchNudge = (delta: number) => {
    const step = pitchScope === 'row' ? null : selection.step;
    const value = nextOffset(patternRef.current, selection.row, step, delta > 0 ? 1 : -1, PITCH_RANGE);
    if (value !== null) handlePitchChange(value);
  };
  const handlePitchReset = () => {
    if (activeScopeOffset !== 0) handlePitchChange(0);
  };

  /* ----------------------------- row voices & mute ----------------------------- */

  const openPicker = useCallback((row: number, anchor: HTMLElement) => {
    pickerAnchorRef.current = anchor;
    setPickerRow(row);
  }, []);

  const closePicker = useCallback(() => {
    const anchor = pickerAnchorRef.current;
    pickerAnchorRef.current = null;
    setPickerRow(null);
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
          ? `${inst.name} unmuted on row ${row + 1}.`
          : `${inst.name} muted on row ${row + 1} — tiles stay on.`,
      );
    },
    [applyPattern, endGesture, notify],
  );

  /* ----------------------------- loop & sound actions ----------------------------- */

  const handleBpmChange = (raw: number) => {
    const bpm = clamp(Math.round(raw), BPM_MIN, BPM_MAX);
    applyPattern((current) => (current.bpm === bpm ? current : { ...current, bpm }), { coalesce: 'bpm' });
  };

  const handleFeelChange = (patch: Partial<Pick<PatternSnapshot, 'swing' | 'key' | 'scale' | 'chord'>>) => {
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

  const handleSelectBar = (bar: number) => setSelection({ row: selection.row, step: bar * STEPS + (selection.step % STEPS) });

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
    notify(next ? 'Hover sound on — glide over tiles to listen.' : 'Hover sound off.');
  };

  const pulseArmGuardRef = useRef(false);
  const notePulseGestureStart = () => {
    pulseArmGuardRef.current = !engine.getStatus().unlocked;
  };

  const handlePulseClick = () => {
    const startedLocked = pulseArmGuardRef.current;
    pulseArmGuardRef.current = false;
    const status = engine.getStatus();
    if (startedLocked || !status.unlocked) {
      if (status.muted) {
        engine.setMuted(false);
        setMuted(false);
      }
      void engine.unlock();
      return;
    }
    setMuted((current) => !current);
  };

  const handleShuffle = () => {
    endGesture();
    const base = patternRef.current;
    const steps = generateShuffleSteps(base.rowInstruments, barsIn(base));
    const bpm = pickShuffleBpm();
    const next = patternFromShuffle(base, steps, bpm);
    applyPattern(next);
    setSelection(firstActiveCell(next));
    setPitchScope('row');
    notify(`Fresh loop shuffled — ${bpm} BPM, row voices kept.`);
  };

  const handleClear = () => {
    endGesture();
    const current = patternRef.current;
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
    notify('Tiles cleared — Undo brings them back.');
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
        notify('The room is muted. Press MUTED to unmute it.');
      }
    });
  };

  const closeCue = useCallback(() => setCueOpen(false), []);
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const closeTools = useCallback(() => setToolsOpen(false), []);

  const handleShare = async () => {
    try {
      const token = encodeShare(patternRef.current);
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
        notify('Loop link copied — send it to someone.');
      } else {
        window.history.replaceState(null, '', `#p=${token}`);
        notify('Share link is in the address bar — copy it from there.');
      }
    } catch {
      notify('Could not make a share link right now.');
    }
  };

  /* ----------------------------- shortcuts ----------------------------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (infoOpen || toolsOpen || cueOpen || pickerRow !== null) return;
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
      if (event.key.toLowerCase() === 'm' && !mod && !event.altKey) {
        setMuted((current) => !current);
        return;
      }
      if (event.key.toLowerCase() === 'd' && cueOn && !mod && !event.altKey && !event.repeat) {
        if (cue.isDirty || cue.armed) cue.drop(isPlaying);
        return;
      }
      if (event.key.toLowerCase() === 'f' && !mod && !event.altKey && document.fullscreenEnabled) {
        void toggleFullscreen();
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setInfoOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cue, cueOn, cueOpen, endGesture, infoOpen, isPlaying, pickerRow, redo, toggleFullscreen, togglePlayback, toolsOpen, undo]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
      if (triggerTimerRef.current) window.clearTimeout(triggerTimerRef.current);
      dragCleanupRef.current?.();
    };
  }, []);

  const boardProps = {
    pattern,
    playhead: loopPlayhead,
    barStart: currentBar * STEPS,
    selection,
    pickerRow,
    onTilePointerDown: handleTilePointerDown,
    onTilePointerEnter: handleTileEnter,
    onTilePointerLeave: handleTileLeave,
    onTileClick: handleTileClick,
    onSelectRow: handleSelectRow,
    onNavigate: handleNavigate,
    onOpenPicker: openPicker,
    onToggleMute: handleToggleRowMute,
  };

  const pulseClass = !audio.unlocked ? 'is-locked' : muted ? 'is-muted' : 'is-live';
  const pulseLabel = !audio.unlocked ? 'ARM' : muted ? 'MUTED' : 'LIVE';
  const pulseAria = !audio.unlocked
    ? 'Sound is waiting. Tap to arm audio'
    : muted
      ? 'Sound is muted. Unmute sound'
      : 'Sound is live. Mute sound';

  return (
    <>
      <div className="app">
        <div className="device">
          <header className="topBar">
            <div className="brand" aria-label="Picardysound — pocket groovebox">
              <span className="brandMark" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span className="brandText">
                <span className="brandName">picardysound</span>
              </span>
            </div>

            <div className="transportGroup" role="group" aria-label="Transport and sound">
              <button
                type="button"
                className="tbBtn editPill"
                onClick={() => setPitchScope((current) => (current === 'row' ? 'tile' : 'row'))}
                aria-label={`Edit scope: ${pitchScope === 'row' ? 'instrument row' : 'single tile'}. Switch to ${
                  pitchScope === 'row' ? 'single tile' : 'instrument row'
                }`}
                title="Toggle pitch edit scope (Instrument ↔ Tile)"
              >
                <span className="editWord">EDIT</span>
                <span className="editScope">{pitchScope === 'row' ? 'ROW' : 'TILE'}</span>
              </button>

              <button
                type="button"
                className={`tbBtn pulsePill ${pulseClass}`}
                onPointerDownCapture={notePulseGestureStart}
                onKeyDownCapture={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') notePulseGestureStart();
                }}
                onClick={handlePulseClick}
                aria-label={pulseAria}
                title={
                  !audio.unlocked
                    ? 'Tap to arm audio'
                    : muted
                      ? 'Unmute sound'
                      : 'Mute sound (M)'
                }
              >
                <span className="pulseBars" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="pulseText">{pulseLabel}</span>
              </button>

              <button
                type="button"
                className="tbBtn stopBtn"
                onClick={stopSequencer}
                aria-label="Stop and rewind"
                title="Stop and rewind"
              >
                <Square size={12} fill="currentColor" stroke="none" aria-hidden="true" />
              </button>

              <button
                type="button"
                className={`tbBtn playBtn ${isPlaying ? 'is-playing' : ''}`}
                onClick={() => {
                  void togglePlayback();
                }}
                aria-label={isPlaying ? 'Pause loop' : 'Play loop'}
                title="Play / pause (Space)"
              >
                {isPlaying ? (
                  <Pause size={18} fill="currentColor" stroke="none" aria-hidden="true" />
                ) : (
                  <Play size={19} fill="currentColor" stroke="none" aria-hidden="true" className="playGlyph" />
                )}
              </button>
            </div>

            <div className="toolGroup" role="group" aria-label="Tools and help">
              <button
                type="button"
                className="tbBtn iconBtn menuBtn"
                onClick={() => setToolsOpen(true)}
                aria-label="Open toolbox"
                aria-haspopup="dialog"
                aria-expanded={toolsOpen}
                title="Toolbox — shuffle, undo, share, clear"
              >
                <Menu size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="tbBtn guideBtn"
                onClick={() => setInfoOpen(true)}
                aria-label="Open field guide"
                title="Field guide (?)"
              >
                <CircleHelp size={16} aria-hidden="true" />
                <span>GUIDE</span>
              </button>
              <button
                type="button"
                className={`tbBtn iconBtn cueToggle ${cueOn ? 'is-on' : ''}`}
                onClick={() => setCueOpen(true)}
                aria-label={cueOn ? 'Headphone cue is on. Open cue settings' : 'Set up headphone cue'}
                aria-haspopup="dialog"
                aria-expanded={cueOpen}
                title="Headphone cue"
              >
                <Headphones size={19} aria-hidden="true" />
              </button>
            </div>
          </header>

          {cueOn && (
            <CueStrip
              cue={cue}
              draftBpm={pattern.bpm}
              isPlaying={isPlaying}
              rowName={selectedInst.name}
              onRevert={handleRevertToLive}
              onOpenPanel={() => setCueOpen(true)}
            />
          )}

          <main className="stage">
            <header className="stageHead">
              <div className="stageTitle">
                <h1>Tiles</h1>
                <span className="stageSub">{pattern.tiles.length} voices · {loopSteps} steps</span>
              </div>
              <BarNav
                bars={barsIn(pattern)}
                current={currentBar}
                playing={loopPlayhead < 0 ? -1 : Math.floor(loopPlayhead / STEPS)}
                onSelect={handleSelectBar}
                onLength={handleLoopLength}
              />
              <button
                type="button"
                className="statChip shuffleChip"
                onClick={handleShuffle}
                title="Make a new groove with your current voices"
              >
                <Dices size={14} aria-hidden="true" />
                Shuffle
              </button>
              <div className="stageStats" aria-live="polite">
                <span className="statChip">
                  {activeCount} {activeCount === 1 ? 'note' : 'notes'}
                </span>
                {pitchEditCount > 0 && (
                  <span className="statChip statEdit" title="Row tuning and per-tile overrides">
                    {pitchEditCount} tuned
                  </span>
                )}
                {mutedCount > 0 && (
                  <span className="statChip statMute">
                    {mutedCount} row{mutedCount === 1 ? '' : 's'} muted
                  </span>
                )}
              </div>
            </header>

            {isTransposed ? <TransposedBoard {...boardProps} /> : <Board {...boardProps} />}
          </main>

          <ControlDeck
            pattern={pattern}
            inst={selectedInst}
            selection={selection}
            pitchScope={pitchScope}
            rowOffset={rowOffset}
            tileOffset={tileOffset}
            activeScopeOffset={activeScopeOffset}
            effectiveOffset={effectiveOffset}
            heardOffset={resolveNote(pattern, selection.row, pitchScope === 'row' ? null : selection.step).offset}
            muted={muted}
            volume={volume}
            onPitchChange={handlePitchChange}
            onPitchNudge={handlePitchNudge}
            onPitchReset={handlePitchReset}
            onPitchGestureStart={beginGesture}
            onPitchGestureEnd={endGesture}
            onScopeChange={handleScopeChange}
            onBpmChange={handleBpmChange}
            onBpmGestureStart={beginGesture}
            onBpmGestureEnd={endGesture}
            onFeelChange={handleFeelChange}
            onVolumeChange={handleVolumeChange}
            onMuteToggle={handleMuteToggle}
          />
        </div>
      </div>

      {pickerRow !== null && (
        <InstrumentPicker
          row={pickerRow}
          currentKind={pattern.rowInstruments[pickerRow]}
          muted={pattern.rowMuted[pickerRow]}
          anchor={pickerAnchorRef.current}
          onSelect={handleInstrumentSelect}
          onToggleMute={handleToggleRowMute}
          onClose={closePicker}
        />
      )}

      {toolsOpen && (
        <ToolsDrawer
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
          isFullscreen={isFullscreen}
          onFullscreen={() => void toggleFullscreen()}
          onOpenCue={() => {
            setToolsOpen(false);
            setCueOpen(true);
          }}
          onClose={closeTools}
        />
      )}

      {cueOpen && <CuePanel cue={cue} onTest={handleCueTest} onClose={closeCue} />}

      {infoOpen && <InfoModal onClose={closeInfo} />}

      {toast && (
        <div className="toast" role="status" aria-live="polite" key={toast.id}>
          <span className="toastDot" aria-hidden="true" />
          {toast.text}
        </div>
      )}
    </>
  );
}
