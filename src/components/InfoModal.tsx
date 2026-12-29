import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface InfoModalProps {
  onClose: () => void;
}

const MOVES = [
  {
    number: '01',
    title: 'Paint',
    body: 'Click, tap, or drag across tiles to place notes. Every row is its own voice; columns are 16th-note steps grouped into four beats. Empty tiles are silent, lit tiles play.',
  },
  {
    number: '02',
    title: 'Swap voices',
    body: 'Tap the name at the start of any row — or the ROW bar on a phone — to choose a new instrument. Try house kit staples like House Kick, Acid Bass and Rave Stab, or softer keys and textures. Tiles stay put.',
  },
  {
    number: '03',
    title: 'Tune & mute',
    body: 'Pick Instrument to transpose a whole row, or Tile to fine-tune just one step. Coral pills mark tuned rows; coral tile corners mark per-tile overrides. Press M beside any row to silence it without turning its tiles off. With a scale on, notes always land in key.',
  },
  {
    number: '04',
    title: 'Build & share',
    body: 'Set the loop to 1, 2 or 4 bars, add swing, or Shuffle a fresh groove. The headphones button lets you hear edits before the room does. The menu has undo, share, clear and full screen. Everything autosaves on this device.',
  },
];

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play / pause' },
  { keys: ['←', '→', '↑', '↓'], label: 'Move through tiles' },
  { keys: ['Enter'], label: 'Toggle focused tile' },
  { keys: ['Shift', 'Click'], label: 'Select a tile without toggling' },
  { keys: ['⌘/Ctrl', 'Z'], label: 'Undo' },
  { keys: ['⌘/Ctrl', '⇧', 'Z'], label: 'Redo' },
  { keys: ['M'], label: 'Mute / unmute master' },
  { keys: ['D'], label: 'Drop edits to the room (cue on)' },
  { keys: ['F'], label: 'Full screen' },
  { keys: ['?'], label: 'Open this guide' },
  { keys: ['Esc'], label: 'Close dialogs' },
];

export function InfoModal({ onClose }: InfoModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="modalBackdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="info-title" ref={dialogRef}>
        <div className="modalTop">
          <div>
            <span className="eyebrow">Field guide</span>
            <h2 id="info-title">A pocket groovebox in four moves.</h2>
          </div>
          <button type="button" className="modalClose" onClick={onClose} aria-label="Close field guide" ref={closeRef}>
            <X size={18} />
          </button>
        </div>

        <div className="howGrid">
          {MOVES.map((move) => (
            <section className="howCard" key={move.number}>
              <span className="howNum">{move.number}</span>
              <h3>{move.title}</h3>
              <p>{move.body}</p>
            </section>
          ))}
        </div>

        <div className="shortcutBlock">
          <span className="modLabel">Keyboard</span>
          <div className="shortcutGrid">
            {SHORTCUTS.map((shortcut) => (
              <span className="shortcutItem" key={shortcut.label}>
                <span className="keys">
                  {shortcut.keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </span>
                {shortcut.label}
              </span>
            ))}
          </div>
        </div>

        <div className="modalFoot">
          <p>Picardysound saves your loop, row voices and settings on this device automatically. Nothing leaves your browser.</p>
          <button type="button" className="primaryBtn" onClick={onClose}>
            Back to the tiles
          </button>
        </div>
      </div>
    </div>
  );
}
