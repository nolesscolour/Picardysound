import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { MAX_SYNC_MS, getAudioEngine, type CueRouting, type OutputLoss } from '../audio/engine';
import { clamp } from '../audio/theory';
import type { PlaybackLayers } from '../lib/layers';
import type { PatternSnapshot } from '../lib/state';
import { patternKey } from './usePatternHistory';

export type CueMode = 'off' | CueRouting['mode'];

const PREFS_KEY = 'picardy-cue-v1';
/** The outputs used last, so Cue is one press next time. */
const ROUTE_KEY = 'picardy-cue-route';

function lastRoute(): CueRouting | null {
  try {
    const route = JSON.parse(window.localStorage.getItem(ROUTE_KEY) ?? 'null') as CueRouting | null;
    if (route?.mode === 'split') return { mode: 'split' };
    return route?.mode === 'devices' && route.roomId && route.headphonesId ? { mode: 'devices', roomId: route.roomId, headphonesId: route.headphonesId } : null;
  } catch {
    return null;
  }
}

interface CuePrefs {
  volume: number;
  syncMs: number;
}

function loadPrefs(): CuePrefs {
  const fallback = { volume: 0.68, syncMs: 0 };
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<CuePrefs> | null;
    return {
      volume: Number.isFinite(raw?.volume) ? clamp(raw!.volume!, 0, 1) : fallback.volume,
      syncMs: Number.isFinite(raw?.syncMs) ? clamp(raw!.syncMs!, -MAX_SYNC_MS, MAX_SYNC_MS) : fallback.syncMs,
    };
  } catch {
    return fallback;
  }
}

interface CueOptions {
  /** The pattern being edited. */
  draftRef: RefObject<PatternSnapshot>;
  draft: PatternSnapshot;
  /** What Solo isolates: the selected row, the selected layer or the piano roll. */
  soloTarget: { row: number } | { lane: number } | 'piano';
  onDropped: () => void;
  onLost: (loss: OutputLoss) => void;
}

/**
 * With cue off, edits go straight to the room. With cue on, the room keeps a
 * frozen `live` copy and edits stay in the headphones until they are dropped.
 */
export function useCue({ draftRef, draft, soloTarget, onDropped, onLost }: CueOptions) {
  const engine = getAudioEngine();
  const [mode, setMode] = useState<CueMode>('off');
  const [live, setLive] = useState<PatternSnapshot | null>(null);
  const [armed, setArmed] = useState(false);
  const [solo, setSolo] = useState(false);
  const [headphonesLost, setHeadphonesLost] = useState(false);
  const [prefs, setPrefs] = useState(loadPrefs);
  const liveRef = useRef<PatternSnapshot | null>(null);
  const armedRef = useRef(false);
  const soloRef = useRef<Pick<PlaybackLayers, 'soloRow' | 'soloLane' | 'soloPiano'>>({ soloRow: null, soloLane: null });
  soloRef.current = {
    soloRow: solo && soloTarget !== 'piano' && 'row' in soloTarget ? soloTarget.row : null,
    soloLane: solo && soloTarget !== 'piano' && 'lane' in soloTarget ? soloTarget.lane : null,
    soloPiano: solo && soloTarget === 'piano',
  };
  const callbacksRef = useRef({ onDropped, onLost });
  callbacksRef.current = { onDropped, onLost };

  const updateLive = useCallback((next: PatternSnapshot | null) => {
    liveRef.current = next;
    setLive(next);
  }, []);

  const setArmedBoth = useCallback((next: boolean) => {
    armedRef.current = next;
    setArmed(next);
  }, []);

  useEffect(() => {
    engine.setCueVolume(prefs.volume);
    engine.setSync(prefs.syncMs);
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Private mode: the settings still apply for this visit.
    }
  }, [engine, prefs]);

  useEffect(
    () =>
      engine.onOutputLost((loss) => {
        if (loss === 'headphones') setHeadphonesLost(true);
        callbacksRef.current.onLost(loss);
      }),
    [engine],
  );

  const getLayers = useCallback((): PlaybackLayers => {
    const current = draftRef.current;
    return liveRef.current
      ? { live: liveRef.current, cue: current, ...soloRef.current }
      : { live: current, cue: null, soloRow: null };
  }, [draftRef]);

  const commit = useCallback(() => {
    setArmedBoth(false);
    updateLive(draftRef.current);
    callbacksRef.current.onDropped();
  }, [draftRef, setArmedBoth, updateLive]);

  const onBar = useCallback(() => {
    if (armedRef.current && liveRef.current) commit();
  }, [commit]);

  /** Queue the draft for the next bar, cancel if already queued, or swap now when stopped. */
  const drop = useCallback(
    (isPlaying: boolean) => {
      if (!liveRef.current) return;
      if (!isPlaying) commit();
      else setArmedBoth(!armedRef.current);
    },
    [commit, setArmedBoth],
  );

  const connect = useCallback(
    async (routing: CueRouting) => {
      await engine.connectCue(routing);
      // Reconnecting keeps the room on what it was already playing.
      if (!liveRef.current) updateLive(draftRef.current);
      setHeadphonesLost(false);
      setMode(routing.mode);
      try {
        window.localStorage.setItem(ROUTE_KEY, JSON.stringify(routing));
      } catch {
        // Private mode: you choose the outputs again next visit.
      }
    },
    [draftRef, engine, updateLive],
  );

  const disconnect = useCallback(() => {
    engine.disconnectCue();
    setArmedBoth(false);
    setSolo(false);
    setHeadphonesLost(false);
    updateLive(null);
    setMode('off');
  }, [engine, setArmedBoth, updateLive]);

  // Effects go straight to the room, so they are never waiting to be dropped.
  const isDirty = useMemo(() => live !== null && patternKey({ ...live, fx: draft.fx }) !== patternKey(draft), [draft, live]);

  return {
    mode,
    live,
    armed,
    solo,
    headphonesLost,
    isDirty,
    volume: prefs.volume,
    syncMs: prefs.syncMs,
    getLayers,
    onBar,
    drop,
    connect,
    lastRoute,
    disconnect,
    toggleSolo: useCallback(() => setSolo((current) => !current), []),
    setVolume: useCallback((volume: number) => setPrefs((p) => ({ ...p, volume: clamp(volume, 0, 1) })), []),
    setSyncMs: useCallback((syncMs: number) => setPrefs((p) => ({ ...p, syncMs })), []),
  };
}

export type CueApi = ReturnType<typeof useCue>;
