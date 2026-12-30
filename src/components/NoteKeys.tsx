import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { NOTE_KEYS, type NoteKey } from '../lib/keys';

interface NoteKeysProps {
  name: string;
  color: string;
  keys: NoteKey[];
  /** Which on-screen key the computer's first letter plays. */
  firstKey: number;
  /** Tunings sounding now, from fingers, the computer or a plugged-in keyboard. */
  down: ReadonlySet<number>;
  /** Null when both octaves are already on screen. */
  octave: -1 | 0 | null;
  recording: boolean;
  showKeys: boolean;
  onOctave: (octave: -1 | 0) => void;
  onRecord: () => void;
  onPress: (finger: string, offset: number) => void;
  onRelease: (finger: string) => void;
  onClose: () => void;
}

/** A small keyboard with only right notes on it. Slide along it, or hold several for a chord. */
export function NoteKeys({ name, color, keys, firstKey, down, octave, recording, showKeys, onOctave, onRecord, onPress, onRelease, onClose }: NoteKeysProps) {
  /** Which key each finger is on. */
  const fingersRef = useRef(new Map<number, number>());
  const releaseRef = useRef(onRelease);
  releaseRef.current = onRelease;
  useEffect(() => {
    const fingers = fingersRef.current;
    return () => fingers.forEach((_, id) => releaseRef.current(`touch-${id}`));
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
    onRelease(`touch-${event.pointerId}`);
    onPress(`touch-${event.pointerId}`, offset);
  };
  const handleUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (fingersRef.current.delete(event.pointerId)) onRelease(`touch-${event.pointerId}`);
  };

  return (
    <section className="keysTray" aria-label="Keyboard" style={{ '--row-color': color } as CSSProperties}>
      <div className="keysBar">
        <span className="keysName">{name}</span>
        <button type="button" className="key hasText recordKey" aria-pressed={recording} aria-label="Record keys" onClick={onRecord}>
          <i aria-hidden="true" />
          Record
        </button>
        {octave !== null && (
          <>
            <button type="button" className="key" aria-label="Lower notes" disabled={octave === -1} onClick={() => onOctave(-1)}>
              <ChevronDown size={17} aria-hidden="true" />
            </button>
            <button type="button" className="key" aria-label="Higher notes" disabled={octave === 0} onClick={() => onOctave(0)}>
              <ChevronUp size={17} aria-hidden="true" />
            </button>
          </>
        )}
        <button type="button" className="key is-quiet" aria-label="Hide keyboard" onClick={onClose}>
          <X size={17} aria-hidden="true" />
        </button>
      </div>
      <div
        className="noteKeys"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onContextMenu={(event) => event.preventDefault()}
      >
        {keys.map((key, index) => (
          <button
            type="button"
            key={key.offset}
            className={`noteKey ${key.isHome ? 'is-home' : ''} ${down.has(key.offset) ? 'is-down' : ''}`}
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
            {showKeys && index >= firstKey && NOTE_KEYS[index - firstKey] && <kbd aria-hidden="true">{NOTE_KEYS[index - firstKey]}</kbd>}
            <span>{key.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
