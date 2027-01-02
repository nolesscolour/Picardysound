import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, Mic, SlidersHorizontal } from 'lucide-react';
import {
  CATEGORY_LABELS,
  GENRES,
  INSTRUMENTS,
  baseNoteLabel,
  getInstrument,
  type GenreId,
  type Instrument,
  type InstrumentCategory,
  type InstrumentKind,
  type RecKind,
} from '../data/instruments';
import { SPEEDS, SPEED_LABELS, type Speed } from '../lib/speed';
import { freeSlot, listRecordings } from '../lib/recordings';

/** Short enough to sit in one row. */
const FAMILY_WORDS: Record<InstrumentCategory, string> = { yours: 'Yours', drums: 'Drums', perc: 'Hand', bass: 'Bass', keys: 'Keys', lead: 'Lead', pads: 'Pads' };

interface InstrumentPickerProps {
  /** What the sound is for, such as "row 3" or "pad 12". */
  target: string;
  currentKind: InstrumentKind;
  muted?: boolean;
  anchor: HTMLElement | null;
  onSelect: (kind: InstrumentKind) => void;
  onToggleMute?: () => void;
  /** Rows of tiles can run slower or faster than the beat. */
  speed?: Speed;
  onSpeed?: (speed: Speed) => void;
  /** Record something new for this row, layer or pad. */
  onRecord: () => void;
  onShape: (kind: RecKind) => void;
  onClose: () => void;
}

const CATEGORY_ORDER: InstrumentCategory[] = ['drums', 'perc', 'bass', 'keys', 'lead', 'pads'];
const MENU_WIDTH = 340;
/** Stays picked while you go from sound to sound. */
let lastGenre: GenreId | null = null;
const EDGE = 12;

export function InstrumentPicker({
  target,
  currentKind,
  muted,
  anchor,
  onSelect,
  onToggleMute,
  speed,
  onSpeed,
  onRecord,
  onShape,
  onClose,
}: InstrumentPickerProps) {
  const current = getInstrument(currentKind);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const [genre, setGenreState] = useState<GenreId | null>(lastGenre);
  const setGenre = (next: GenreId | null) => {
    lastGenre = next;
    setGenreState(next);
  };
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const width = Math.min(MENU_WIDTH, viewportW - EDGE * 2);
      const rect = anchor?.getBoundingClientRect();
      const desired = Math.min(560, viewportH - EDGE * 2);
      let left = rect ? rect.left : EDGE;
      left = Math.max(EDGE, Math.min(left, viewportW - width - EDGE));
      if (rect) {
        // Keep the popover aligned with the row label on desktop; centre narrow anchors.
        if (rect.width < width) left = Math.max(EDGE, Math.min(rect.left, viewportW - width - EDGE));
      }
      const below = rect ? viewportH - rect.bottom - EDGE * 2 : desired;
      const above = rect ? rect.top - EDGE * 2 : desired;
      if (!rect || (below >= 300 && below >= above) || below >= above) {
        const maxHeight = Math.max(220, Math.min(desired, Math.max(below, 200)));
        const top = rect ? Math.min(rect.bottom + 8, Math.max(EDGE, viewportH - maxHeight - EDGE)) : EDGE;
        setPos({ left, top, width, maxHeight: Math.min(desired, viewportH - top - EDGE) });
      } else {
        const maxHeight = Math.max(220, Math.min(desired, above));
        const top = Math.max(EDGE, rect.top - 8 - maxHeight);
        setPos({ left, top, width, maxHeight });
      }
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    selectedRef.current?.focus({ preventScroll: true });
    selectedRef.current?.scrollIntoView({ block: 'center' });

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !menuRef.current) return;
      const focusable = Array.from(menuRef.current.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !menuRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !menuRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const handleListKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const options = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[data-inst-option]') ?? []);
    if (options.length === 0) return;
    const index = options.indexOf(document.activeElement as HTMLButtonElement);
    let next = index;
    if (event.key === 'ArrowDown') next = (index + 1 + options.length) % options.length;
    if (event.key === 'ArrowUp') next = (index - 1 + options.length) % options.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = options.length - 1;
    event.preventDefault();
    options[next]?.focus();
  };

  const option = (instrument: Instrument) => {
    const active = instrument.kind === currentKind;
    return (
      <button
        type="button"
        key={instrument.kind}
        data-inst-option
        ref={active ? selectedRef : undefined}
        className={`instOption ${active ? 'is-current' : ''}`}
        aria-pressed={active}
        onClick={() => onSelect(instrument.kind)}
      >
        <span className="instSwatch" style={{ '--swatch': instrument.color } as CSSProperties} />
        <span className="instText">
          <span className="instOptionName">{instrument.name}</span>
          <span className="instOptionRole">
            {instrument.pitched ? `${instrument.role} · ${baseNoteLabel(instrument)}` : instrument.role}
          </span>
        </span>
        {active && <Check size={16} className="instCheck" aria-hidden="true" />}
      </button>
    );
  };

  const style = {
    left: pos?.left ?? -9999,
    top: pos?.top ?? -9999,
    width: pos?.width ?? MENU_WIDTH,
    maxHeight: pos?.maxHeight ?? 560,
  } as CSSProperties;

  const picker = (
    <div className="pickerLayer">
      <div
        className="pickerBackdrop"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div
        className="instMenu"
        role="dialog"
        aria-modal="true"
        aria-label={`Choose a sound for ${target}`}
        ref={menuRef}
        style={style}
      >
        <div className="instMenuHead">
          <div className="instMenuTitle">
            <span className="instMenuName">{current.name}</span>
          </div>
          {onToggleMute && (
            <button type="button" className="key hasText" aria-pressed={muted} aria-label={`Mute ${target}`} onClick={onToggleMute}>
              {muted ? 'Muted' : 'Mute'}
            </button>
          )}
          <button type="button" className="key hasText is-bone" onClick={onClose}>
            Done
          </button>
        </div>

        {onSpeed && (
          <div className="speedRow" role="group" aria-label={`Speed of ${target}`}>
            <span aria-hidden="true">Speed</span>
            <div className="segment">
              {SPEEDS.map((choice) => (
                <button type="button" key={choice} aria-pressed={speed === choice} onClick={() => onSpeed(choice)}>
                  {SPEED_LABELS[choice]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="genreRow" role="group" aria-label="Style of music">
          <button type="button" aria-pressed={genre === null} onClick={() => setGenre(null)}>
            All
          </button>
          {GENRES.map(({ id, label }) => (
            <button type="button" key={id} aria-pressed={genre === id} onClick={() => setGenre(id)}>
              {label}
            </button>
          ))}
        </div>

        <nav className="familyRow" aria-label="Jump to">
          {CATEGORY_ORDER.filter((category) => INSTRUMENTS.some((instrument) => instrument.category === category && (genre === null || instrument.genres.includes(genre)))).map((category) => (
            <button
              type="button"
              key={category}
              style={{ '--swatch': INSTRUMENTS.find((instrument) => instrument.category === category)!.color } as CSSProperties}
              onClick={() => menuRef.current?.querySelector(`#inst-group-${category}`)?.scrollIntoView({ block: 'start' })}
            >
              {FAMILY_WORDS[category]}
            </button>
          ))}
        </nav>

        <div className="instMenuList" onKeyDown={handleListKey}>
          <div className="instGroup" role="group" aria-label={CATEGORY_LABELS.yours}>
            <div className="instGroupLabel">{CATEGORY_LABELS.yours}</div>
            {listRecordings().map((kind) => (
              <div className="instMine" key={kind}>
                {option(getInstrument(kind))}
                <button type="button" className="instShape" aria-label={`Edit ${getInstrument(kind).name}`} title="Trim and shape" onClick={() => onShape(kind)}>
                  <SlidersHorizontal size={17} aria-hidden="true" />
                </button>
              </div>
            ))}
            <button type="button" className="instRecord" disabled={freeSlot() === null} onClick={onRecord}>
              <Mic size={17} aria-hidden="true" />
              {freeSlot() === null ? 'Eight is the most. Delete one first' : 'Record a sound'}
            </button>
          </div>
          {CATEGORY_ORDER.map((category) => {
            const items = INSTRUMENTS.filter((instrument) => instrument.category === category && (genre === null || instrument.genres.includes(genre)));
            if (items.length === 0) return null;
            const headingId = `inst-group-${category}`;
            return (
              <div className="instGroup" role="group" aria-labelledby={headingId} key={category}>
                <div className="instGroupLabel" id={headingId}>
                  {CATEGORY_LABELS[category]}
                </div>
                {items.map(option)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(picker, document.body);
}
