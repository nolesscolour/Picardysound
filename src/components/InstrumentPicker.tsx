import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import {
  CATEGORY_LABELS,
  INSTRUMENTS,
  baseNoteLabel,
  getInstrument,
  type InstrumentCategory,
  type InstrumentKind,
} from '../data/instruments';

interface InstrumentPickerProps {
  row: number;
  currentKind: InstrumentKind;
  muted: boolean;
  anchor: HTMLElement | null;
  onSelect: (row: number, kind: InstrumentKind) => void;
  onToggleMute: (row: number) => void;
  onClose: () => void;
}

const CATEGORY_ORDER: InstrumentCategory[] = ['house', 'synth', 'texture'];
const MENU_WIDTH = 312;
const EDGE = 12;

export function InstrumentPicker({
  row,
  currentKind,
  muted,
  anchor,
  onSelect,
  onToggleMute,
  onClose,
}: InstrumentPickerProps) {
  const current = getInstrument(currentKind);
  const menuRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const width = Math.min(MENU_WIDTH, viewportW - EDGE * 2);
      const rect = anchor?.getBoundingClientRect();
      const desired = Math.min(470, viewportH - EDGE * 2);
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

  const style = {
    left: pos?.left ?? -9999,
    top: pos?.top ?? -9999,
    width: pos?.width ?? MENU_WIDTH,
    maxHeight: pos?.maxHeight ?? 470,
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
        aria-label={`Choose an instrument for row ${row + 1}`}
        ref={menuRef}
        style={style}
      >
        <div className="instMenuHead">
          <div className="instMenuTitle">
            <span className="instEyebrow">Row {String(row + 1).padStart(2, '0')} · voice</span>
            <span className="instMenuName">{current.name}</span>
          </div>
          <button
            type="button"
            className={`menuMuteBtn ${muted ? 'is-muted' : ''}`}
            aria-pressed={muted}
            aria-label={muted ? `Unmute ${current.name} on row ${row + 1}` : `Mute ${current.name} on row ${row + 1}`}
            title={muted ? 'Unmute this row' : 'Mute this row without erasing its tiles'}
            onClick={() => onToggleMute(row)}
          >
            <span className="menuMuteKey">M</span>
            <span className="menuMuteText">{muted ? 'Muted' : 'Mute'}</span>
          </button>
          <button type="button" className="menuDone" onClick={onClose}>
            Done
          </button>
        </div>

        <div className="instMenuList" onKeyDown={handleListKey}>
          {CATEGORY_ORDER.map((category) => {
            const items = INSTRUMENTS.filter((instrument) => instrument.category === category);
            const headingId = `inst-group-${category}`;
            return (
              <div className="instGroup" role="group" aria-labelledby={headingId} key={category}>
                <div className="instGroupLabel" id={headingId}>
                  <span>{CATEGORY_LABELS[category]}</span>
                  <span>{items.length}</span>
                </div>
                {items.map((instrument) => {
                  const active = instrument.kind === currentKind;
                  return (
                    <button
                      type="button"
                      key={instrument.kind}
                      data-inst-option
                      ref={active ? selectedRef : undefined}
                      className={`instOption ${active ? 'is-current' : ''}`}
                      aria-pressed={active}
                      onClick={() => onSelect(row, instrument.kind)}
                    >
                      <span className="instSwatch" style={{ '--swatch': instrument.color } as CSSProperties}>
                        {instrument.short}
                      </span>
                      <span className="instText">
                        <span className="instOptionName">{instrument.name}</span>
                        <span className="instOptionRole">
                          {instrument.role} · {baseNoteLabel(instrument)}
                        </span>
                      </span>
                      {active && <Check size={16} className="instCheck" aria-hidden="true" />}
                    </button>
                  );
                })}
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
