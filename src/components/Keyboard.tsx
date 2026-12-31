import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { InstrumentKind } from '../data/instruments';
import type { LooperApi } from '../hooks/useLooper';
import { NOTE_KEYS } from '../lib/keys';
import { homeIndex, openAt, wideKeys, type PlayKey } from '../lib/keyboard';
import { TakeStrip } from './TakeStrip';

/** Ways to play that stay as you left them. */
export interface PlayStyle {
  /** Notes ring on until you play the next ones. */
  sustain: boolean;
  /** Each note slides in from the last. */
  slide: boolean;
  /** One finger plays a chord from the scale. */
  chords: boolean;
  /** Only right notes, on bigger keys. */
  easy: boolean;
}

interface KeyboardProps {
  kind: InstrumentKind;
  name: string;
  color: string;
  keys: PlayKey[];
  /** Tunings sounding now, from fingers, the computer or a plugged-in keyboard. */
  down: ReadonlySet<number>;
  style: PlayStyle;
  onStyle: (patch: Partial<PlayStyle>) => void;
  /** Semitones. The strip springs back when you let go. */
  onBend: (semitones: number) => void;
  looper: LooperApi;
  /** There is already something here to add to. */
  hasNotes: boolean;
  /** The computer's own keyboard plays too, so show its letters. */
  showKeys: boolean;
  /** Room for every option at once. */
  roomy: boolean;
  onPress: (finger: string, offset: number) => void;
  onRelease: (finger: string) => void;
  onClose: () => void;
}

const OPTIONS: { id: keyof PlayStyle; label: string; title: string }[] = [
  { id: 'sustain', label: 'Sustain', title: 'Notes ring on until you play the next ones' },
  { id: 'slide', label: 'Slide', title: 'Each note glides in from the last' },
  { id: 'chords', label: 'Chords', title: 'One finger plays a whole chord in your key' },
  { id: 'easy', label: 'Easy keys', title: 'Only right notes, on bigger keys' },
];

const BEND_RANGE = 2;

/** Press and slide up or down to bend what you are holding. */
function BendStrip({ onBend }: { onBend: (semitones: number) => void }) {
  const thumbRef = useRef<HTMLElement>(null);
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect();
    const at = Math.max(-1, Math.min(1, ((box.top + box.height / 2 - event.clientY) / box.height) * 2.2));
    thumbRef.current!.style.transform = `translateY(${-at * (box.height / 2 - 14)}px)`;
    onBend(at * BEND_RANGE);
  };
  const reset = () => {
    thumbRef.current!.style.transform = '';
    onBend(0);
  };
  return (
    <div
      className="bendStrip"
      aria-hidden="true"
      title="Slide up or down to bend the note"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        move(event);
      }}
      onPointerMove={move}
      onPointerUp={reset}
      onPointerCancel={reset}
    >
      <i ref={thumbRef} />
      <span>Bend</span>
    </div>
  );
}

/** A full keyboard. Slide along it, hold several keys, and record what you play into a loop. */
export function Keyboard({ kind, name, color, keys, down, style, onStyle, onBend, looper, hasNotes, showKeys, roomy, onPress, onRelease, onClose }: KeyboardProps) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const bedRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const bed = bedRef.current;
    if (!bed) return;
    const measure = () => setWidth(bed.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bed);
    return () => observer.disconnect();
  }, []);

  const wide = useMemo(() => wideKeys(keys, style.easy), [keys, style.easy]);
  // Wide enough for a finger, and never fewer than an octave.
  const count = Math.min(wide.length, Math.max(8, Math.floor(width / (style.easy ? 58 : 46))));
  const [first, setFirst] = useState(0);
  const from = Math.max(0, Math.min(first, wide.length - count));
  useEffect(() => {
    if (width > 0) setFirst(openAt(wide, count));
    // Only a new sound or layout moves the keyboard, not a wider window.
  }, [kind, style.easy, width > 0]);

  // A plugged-in keyboard reaches further than the screen, so follow what it plays.
  useEffect(() => {
    if (down.size === 0) return;
    const places = wide.flatMap((key, index) => (down.has(key.offset) ? [index] : []));
    if (places.length > 0 && places.every((index) => index < from || index >= from + count)) setFirst(Math.max(0, places[0] - Math.floor(count / 2)));
    // Moving the view yourself while a note rings must not pull it back.
  }, [down]);

  const shown = wide.slice(from, from + count);
  const keyWidth = 100 / count;
  const blacks = style.easy
    ? []
    : shown.flatMap((key, index) => {
        const black = keys.find((other) => other.isBlack && other.offset === key.offset + 1);
        return black && index < shown.length - 1 ? [{ key: black, left: (index + 1) * keyWidth }] : [];
      });
  const letters = homeIndex(wide) - from;

  /** Which key each finger is on. */
  const fingersRef = useRef(new Map<number, number>());
  const callbacksRef = useRef({ onRelease, onBend });
  callbacksRef.current = { onRelease, onBend };
  useEffect(() => {
    const fingers = fingersRef.current;
    return () => {
      fingers.forEach((_, id) => callbacksRef.current.onRelease(`touch-${id}`));
      callbacksRef.current.onBend(0);
    };
  }, []);

  const handleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const key = (event.target as Element).closest<HTMLElement>('.noteKey');
    if (event.button !== 0 || !key) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const offset = Number(key.dataset.offset);
    fingersRef.current.set(event.pointerId, offset);
    onPress(`touch-${event.pointerId}`, offset);
  };
  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = fingersRef.current.get(event.pointerId);
    if (current === undefined) return;
    const key = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.noteKey');
    if (!key) return;
    const offset = Number(key.dataset.offset);
    if (offset === current) return;
    fingersRef.current.set(event.pointerId, offset);
    // A key outside the scale plays its neighbour, which may be sounding already.
    const heard = (value: number) => keys.find((item) => item.offset === value)?.heard;
    if (heard(offset) === heard(current)) return;
    onRelease(`touch-${event.pointerId}`);
    onPress(`touch-${event.pointerId}`, offset);
  };
  const handleUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (fingersRef.current.delete(event.pointerId)) onRelease(`touch-${event.pointerId}`);
  };

  const octave = wide.length > 0 ? Math.max(1, wide.filter((key) => key.offset < wide[0].offset + 12).length) : 7;
  const shift = (by: number) => setFirst(Math.max(0, Math.min(wide.length - count, from + by)));

  const handleMapDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const map = event.currentTarget;
    map.setPointerCapture(event.pointerId);
    const box = map.getBoundingClientRect();
    const at = ((event.clientX - box.left) / box.width) * wide.length;
    // Catch the window where you touched it, or bring it to your finger.
    const grab = at >= from && at <= from + count ? at - from : count / 2;
    const go = (x: number) => setFirst(Math.max(0, Math.min(wide.length - count, Math.round(((x - box.left) / box.width) * wide.length - grab))));
    go(event.clientX);
    const onMove = (move: PointerEvent) => move.pointerId === event.pointerId && go(move.clientX);
    const stop = () => {
      map.removeEventListener('pointermove', onMove);
      map.removeEventListener('pointerup', stop);
      map.removeEventListener('pointercancel', stop);
    };
    map.addEventListener('pointermove', onMove);
    map.addEventListener('pointerup', stop);
    map.addEventListener('pointercancel', stop);
  };

  const renderKey = (key: PlayKey, place: CSSProperties, letter?: string) => (
    <button
      type="button"
      key={key.offset}
      tabIndex={key.isBlack ? -1 : 0}
      className={`noteKey ${key.isBlack && !style.easy ? 'is-black' : ''} ${key.isHome ? 'is-home' : ''} ${key.fits ? '' : 'is-off'} ${key.fits && down.has(key.offset) ? 'is-down' : ''}`}
      style={place}
      data-offset={key.offset}
      aria-label={`Play ${key.label}`}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.repeat) return;
        event.preventDefault();
        onPress(`focus-${key.offset}`, key.offset);
      }}
      onKeyUp={(event) => event.key === 'Enter' && onRelease(`focus-${key.offset}`)}
      onBlur={() => onRelease(`focus-${key.offset}`)}
    >
      {letter && <kbd aria-hidden="true">{letter}</kbd>}
      {(!key.isBlack || style.easy) && <span>{key.label}</span>}
    </button>
  );

  const { stage } = looper;
  const act = {
    idle: { label: hasNotes ? 'Add more' : 'Record', press: () => void looper.start() },
    count: { label: 'Cancel', press: looper.finish },
    take: { label: 'Loop it', press: looper.loopIt },
    adding: { label: 'Done', press: looper.finish },
  }[stage];

  const options = (
    <div className="keysOptions" role="group" aria-label="How the keys play">
      {OPTIONS.map(({ id, label, title }) => (
        <button type="button" className="key hasText" key={id} aria-pressed={style[id]} title={title} onClick={() => onStyle({ [id]: !style[id] })}>
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <section className="keysTray" aria-label="Keyboard" style={{ '--row-color': color } as CSSProperties}>
      <div className="keysBar">
        <button type="button" className={`key hasText loopKey is-${stage}`} onClick={act.press}>
          {stage === 'take' ? <LoopMark /> : <i aria-hidden="true" />}
          <span>{act.label}</span>
        </button>
        {stage === 'idle' || stage === 'count' ? (
          <p className="keysHint">
            <b>{name}</b> {hasNotes ? 'Add more joins the loop as it goes round.' : 'Press Record, play, then Loop it. Blank space is cut for you.'}
          </p>
        ) : (
          <TakeStrip looper={looper} color={color} />
        )}
        {roomy ? (
          options
        ) : (
          <button type="button" className="key" aria-label="Keyboard options" aria-expanded={optionsOpen} onClick={() => setOptionsOpen(!optionsOpen)}>
            <SlidersHorizontal size={17} aria-hidden="true" />
          </button>
        )}
        <button type="button" className="key is-quiet" aria-label="Hide keyboard" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      {!roomy && optionsOpen && options}

      {wide.length > count && (
        <div className="keysMapRow">
          <button type="button" className="key" aria-label="Lower notes" title="Down an octave" disabled={from === 0} onClick={() => shift(-octave)}>
            <ChevronLeft size={17} aria-hidden="true" />
          </button>
          <div className="keysMap" aria-hidden="true" onPointerDown={handleMapDown}>
            {wide.map((key) => (
              <i key={key.offset} className={`${key.isHome ? 'is-home' : ''} ${key.fits && down.has(key.offset) ? 'is-down' : ''}`} />
            ))}
            <span style={{ left: `${(from / wide.length) * 100}%`, width: `${(count / wide.length) * 100}%` }} />
          </div>
          <button type="button" className="key" aria-label="Higher notes" title="Up an octave" disabled={from >= wide.length - count} onClick={() => shift(octave)}>
            <ChevronRight size={17} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="keysBody">
        <BendStrip onBend={onBend} />
        <div
          className="noteKeys"
          ref={bedRef}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          onContextMenu={(event) => event.preventDefault()}
        >
          {shown.map((key, index) => renderKey(key, { left: `${index * keyWidth}%`, width: `${keyWidth}%` }, showKeys && index >= letters ? NOTE_KEYS[index - letters] : undefined))}
          {blacks.map(({ key, left }) => renderKey(key, { left: `${left - keyWidth * 0.31}%`, width: `${keyWidth * 0.62}%` }))}
        </div>
      </div>
    </section>
  );
}

function LoopMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a3 3 0 0 1 3-3h15" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a3 3 0 0 1-3 3H3" />
    </svg>
  );
}
