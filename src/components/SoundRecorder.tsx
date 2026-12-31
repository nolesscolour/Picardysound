import { Mic, Play, Square, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { getAudioEngine } from '../audio/engine';
import { MAX_TAKE, canRecord, describeMicError, startTake, type Take } from '../audio/recorder';
import { peaks } from '../audio/sampleMaths';
import { midiToName } from '../audio/theory';
import type { RecKind } from '../data/instruments';
import { addRecording, editRecording, getRecording, saveRecording, subscribeRecordings, type Recording } from '../lib/recordings';
import { Slider } from './Slider';

interface SoundRecorderProps {
  /** Slot to fill or edit. */
  kind: RecKind;
  /** Quiet the room before listening, and bring it back after. */
  onListen: (listening: boolean) => void;
  /** A take has landed in the slot. */
  onTake: (kind: RecKind) => void;
  onPlay: (kind: RecKind) => void;
  onDelete: (kind: RecKind) => void;
  onClose: () => void;
}

type Stage = 'ready' | 'asking' | 'counting' | 'listening' | 'working' | 'shaping';

/** Seconds between allowing the microphone and recording. */
const COUNT = 3;
/** Start a touch early, so a note sung right on the count keeps its beginning. The silence is trimmed anyway. */
const EARLY = 0.2;

const BARS = 120;
/** Smallest piece of a recording worth keeping, as a fraction. */
const LEAST = 0.02;
const NOTES = Array.from({ length: 49 }, (_, index) => 36 + index);

function Wave({ recording, onTrim, onDone }: { recording: Recording; onTrim: (patch: { start?: number; end?: number }) => void; onDone: () => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const grabRef = useRef(new Map<number, 'start' | 'end'>());
  const bars = useMemo(() => {
    const all = peaks(recording.data, BARS);
    const top = Math.max(...all, 0.001);
    return all.map((value) => value / top);
  }, [recording.data]);

  const at = (event: ReactPointerEvent) => {
    const box = boxRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
  };
  const move = (which: 'start' | 'end', value: number) =>
    onTrim(which === 'start' ? { start: Math.min(value, recording.end - LEAST) } : { end: Math.max(value, recording.start + LEAST) });
  const drop = (event: ReactPointerEvent) => {
    if (grabRef.current.delete(event.pointerId)) onDone();
  };

  return (
    <div
      className="wave"
      ref={boxRef}
      style={{ '--start': recording.start, '--end': recording.end } as CSSProperties}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const x = at(event);
        const which = Math.abs(x - recording.start) <= Math.abs(x - recording.end) ? 'start' : 'end';
        grabRef.current.set(event.pointerId, which);
        // Pressing on a handle shouldn't nudge it. Pressing elsewhere brings the nearer one over.
        if (Math.abs(x - recording[which]) > 0.04) move(which, x);
      }}
      onPointerMove={(event) => {
        const which = grabRef.current.get(event.pointerId);
        if (which) move(which, at(event));
      }}
      onPointerUp={drop}
      onPointerCancel={drop}
    >
      <svg viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" aria-hidden="true">
        {bars.map((value, index) => {
          const inside = (index + 0.5) / BARS >= recording.start && (index + 0.5) / BARS <= recording.end;
          const height = Math.max(2, value * 92);
          return <rect key={index} x={index + 0.15} width={0.7} y={50 - height / 2} height={height} opacity={inside ? 1 : 0.22} />;
        })}
      </svg>
      {(['start', 'end'] as const).map((which) => (
        <label key={which} className={`trim is-${which}`}>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(recording[which] * 100)}
            aria-label={which === 'start' ? 'Start of the sound' : 'End of the sound'}
            onChange={(event) => move(which, Number(event.target.value) / 100)}
          />
        </label>
      ))}
    </div>
  );
}

/** Record something, trim it, colour it. It then plays like any other sound. */
export function SoundRecorder({ kind, onListen, onTake, onPlay, onDelete, onClose }: SoundRecorderProps) {
  const engine = getAudioEngine();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const recording = useSyncExternalStore(subscribeRecordings, () => getRecording(kind));
  const [stage, setStage] = useState<Stage>(recording ? 'shaping' : 'ready');
  const [count, setCount] = useState(COUNT);
  const [error, setError] = useState<string | null>(null);
  const takeRef = useRef<Take | null>(null);
  const closedRef = useRef(false);
  const meterRef = useRef<HTMLElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const listenRef = useRef(onListen);
  listenRef.current = onListen;

  useEffect(() => {
    closedRef.current = false;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      closedRef.current = true;
      if (takeRef.current) {
        takeRef.current.cancel();
        takeRef.current = null;
        listenRef.current(false);
      }
      dialog?.close();
    };
  }, []);

  const finish = async () => {
    const take = takeRef.current;
    if (!take) return;
    takeRef.current = null;
    setStage('working');
    try {
      const { data, rate } = await take.stop();
      // Bring the room back first, or the take you just made plays to nobody.
      listenRef.current(false);
      if (closedRef.current) return;
      addRecording(kind, data, rate);
      onTake(kind);
      setStage('shaping');
      onPlay(kind);
      if (!(await saveRecording(kind))) setError('This browser won’t store recordings, so this one lasts until you close the page.');
    } catch (reason) {
      listenRef.current(false);
      setError(describeMicError(reason));
      setStage(getRecording(kind) ? 'shaping' : 'ready');
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  const listen = async () => {
    setError(null);
    setStage('asking');
    listenRef.current(true);
    try {
      const take = await startTake(engine);
      if (closedRef.current) {
        take.cancel();
        listenRef.current(false);
        return;
      }
      takeRef.current = take;
      setCount(COUNT);
      setStage('counting');
    } catch (reason) {
      listenRef.current(false);
      setError(describeMicError(reason));
      setStage(getRecording(kind) ? 'shaping' : 'ready');
    }
  };

  const cancelCount = () => {
    takeRef.current?.cancel();
    takeRef.current = null;
    listenRef.current(false);
    setStage(getRecording(kind) ? 'shaping' : 'ready');
  };

  // Three, two, one. The level already moves, so you can see it hears you.
  useEffect(() => {
    if (stage !== 'counting') return;
    const began = performance.now();
    let frame = 0;
    let shown = 0;
    let begun = false;
    const tick = () => {
      const left = COUNT - (performance.now() - began) / 1000;
      if (!begun && left <= EARLY) {
        begun = true;
        try {
          takeRef.current?.begin();
        } catch (reason) {
          cancelCount();
          setError(describeMicError(reason));
          return;
        }
      }
      if (left <= 0) {
        setStage('listening');
        return;
      }
      setCount(Math.ceil(left));
      shown = Math.max(takeRef.current?.level() ?? 0, shown * 0.9);
      if (meterRef.current) meterRef.current.style.transform = `scaleX(${shown})`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  // The level and the clock are painted directly: sixty redraws a second would fight the recording.
  useEffect(() => {
    if (stage !== 'listening') return;
    const began = performance.now();
    let frame = 0;
    let shown = 0;
    const tick = () => {
      const seconds = (performance.now() - began) / 1000;
      if (seconds >= MAX_TAKE) {
        void finishRef.current();
        return;
      }
      shown = Math.max(takeRef.current?.level() ?? 0, shown * 0.9);
      if (meterRef.current) meterRef.current.style.transform = `scaleX(${shown})`;
      if (clockRef.current) clockRef.current.textContent = `${seconds.toFixed(1)} of ${MAX_TAKE} seconds`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  // Shaping saves itself once you stop moving things.
  useEffect(() => {
    if (!recording || stage !== 'shaping') return;
    const timer = window.setTimeout(() => void saveRecording(kind), 400);
    return () => window.clearTimeout(timer);
  }, [kind, recording, stage]);

  const shape = (patch: Parameters<typeof editRecording>[1]) => editRecording(kind, patch);
  const shaped = (patch: Parameters<typeof editRecording>[1]) => {
    shape(patch);
    onPlay(kind);
  };
  const close = () => {
    if (recording) void saveRecording(kind);
    onClose();
  };
  const busy = stage === 'asking' || stage === 'working';

  return (
    <dialog
      ref={dialogRef}
      className="cuePanel recorder"
      aria-labelledby="recorder-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onPointerDown={(event) => {
        // A press outside mustn't throw away a take that is running.
        if (event.target === event.currentTarget && stage !== 'listening' && stage !== 'counting') close();
      }}
    >
      <div className="cueBody">
        <div className="cueTop">
          <h2 id="recorder-title">{stage === 'shaping' ? 'Your sound' : 'Record a sound'}</h2>
          <button type="button" className="key" onClick={close} aria-label="Close recorder">
            <X size={18} />
          </button>
        </div>

        {stage !== 'shaping' && (
          <>
            <p>
              {stage === 'listening'
                ? 'Listening. Silence before and after is cut for you.'
                : stage === 'counting'
                ? 'Get ready. The line moves when the microphone hears you.'
                : `Sing a note, say a word or tap the table. Up to ${MAX_TAKE} seconds.`}
            </p>
            {stage === 'counting' ? (
              <button type="button" className="bigRecord is-counting" onClick={cancelCount} aria-label={`Recording in ${count}. Press to cancel`}>
                <strong key={count}>{count}</strong>
                <span>Cancel</span>
              </button>
            ) : stage === 'listening' ? (
              <button type="button" className="bigRecord is-on" onClick={() => void finish()}>
                <Square size={20} fill="currentColor" stroke="none" aria-hidden="true" />
                Stop
              </button>
            ) : (
              <button type="button" className="bigRecord" disabled={busy || !canRecord()} onClick={() => void listen()}>
                <Mic size={22} aria-hidden="true" />
                {stage === 'asking' ? 'Allow the microphone' : stage === 'working' ? 'One moment' : 'Record'}
              </button>
            )}
            <div className="takeMeter" aria-hidden="true">
              <i ref={meterRef} />
            </div>
            <span className="cueHint" ref={clockRef}>
              {canRecord() ? 'Recordings stay on this device.' : 'This browser can’t record. Try Safari, Chrome, Edge or Firefox.'}
            </span>
          </>
        )}

        {error && (
          <p className="cueError" role="alert">
            {error}
          </p>
        )}

        {stage === 'shaping' && recording && (
          <>
            <Wave recording={recording} onTrim={shape} onDone={() => onPlay(kind)} />
            <div className="recorderRow">
              <button type="button" className="key hasText is-bone" onClick={() => onPlay(kind)}>
                <Play size={16} fill="currentColor" stroke="none" aria-hidden="true" />
                Play
              </button>
              <button type="button" className="key hasText" aria-pressed={recording.reverse} onClick={() => shaped({ reverse: !recording.reverse })}>
                Reverse
              </button>
              <button type="button" className="key hasText" onClick={() => void listen()}>
                <Mic size={16} aria-hidden="true" />
                Record again
              </button>
            </div>
            <Slider label="Tone" valueText={recording.tone >= 100 ? 'Open' : `${recording.tone}%`} value={recording.tone} min={0} max={100} rest={100} onChange={(tone) => shape({ tone })} onEnd={() => onPlay(kind)} />
            <Slider label="Fade out" valueText={recording.fade === 0 ? 'Off' : `${recording.fade}%`} value={recording.fade} min={0} max={100} onChange={(fade) => shape({ fade })} onEnd={() => onPlay(kind)} />
            <Slider label="Grit" valueText={recording.grit === 0 ? 'Off' : `${recording.grit}%`} value={recording.grit} min={0} max={100} onChange={(grit) => shape({ grit })} onEnd={() => onPlay(kind)} />
            <label className="choice">
              <span>Its note</span>
              <select
                value={recording.note ?? 'none'}
                onChange={(event) => {
                  const note = event.target.value === 'none' ? null : Number(event.target.value);
                  shaped({ note, cents: note === recording.note ? recording.cents : 0 });
                }}
              >
                <option value="none">None, it’s a hit</option>
                {NOTES.concat(recording.note !== null && !NOTES.includes(recording.note) ? [recording.note] : []).map((note) => (
                  <option key={note} value={note}>
                    {midiToName(note)}
                  </option>
                ))}
              </select>
            </label>
            <label className="choice nameField">
              <span>Name</span>
              <input
                type="text"
                value={recording.name}
                maxLength={18}
                autoComplete="off"
                enterKeyHint="done"
                onChange={(event) => shape({ name: event.target.value })}
                onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
              />
            </label>
            <div className="recorderRow is-ends">
              <button type="button" className="key hasText" onClick={() => onDelete(kind)}>
                <Trash2 size={16} aria-hidden="true" />
                Delete
              </button>
              <button type="button" className="key hasText is-bone" onClick={close}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
