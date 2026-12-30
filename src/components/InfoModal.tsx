import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface InfoModalProps {
  onClose: () => void;
}

const MOVES = [
  {
    title: 'Paint a beat',
    body: 'Click or drag across tiles. Each row is one sound and each column is a step in time. Lit tiles play.',
  },
  {
    title: 'Swipe to tune',
    body: 'Drag a lit tile up or down to change its note. On a phone, hold it first. With a scale on, every note stays in key.',
  },
  {
    title: 'Swap sounds',
    body: 'Press a name at the start of a row to pick another sound. Colour shows the kind: drums, bass, keys or texture. M mutes the row and keeps its tiles.',
  },
  {
    title: 'Play it by hand',
    body: 'Open Pads and tap along, or use keys 1 to 0. Press Record and your taps land on the board, snapped to the nearest step.',
  },
  {
    title: 'Perform it',
    body: 'In Perform, hold a loop key to repeat a moment. Let go and the beat carries on where it would have been. Hold Echo, Space, No bass or Grit on top.',
  },
  {
    title: 'Cue, then drop',
    body: 'Connect headphones with Cue to hear your edits before the room does. The screen shows both loops. Press Drop to swap yours in on the next bar.',
  },
];

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play / pause' },
  { keys: ['←', '→', '↑', '↓'], label: 'Move through tiles' },
  { keys: ['Enter'], label: 'Toggle focused tile' },
  { keys: ['1', '0'], label: 'Play pads' },
  { keys: ['Alt', '↑ ↓'], label: 'Tune focused tile' },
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
            <h2 id="info-title">How it works</h2>
          </div>
          <button type="button" className="key" onClick={onClose} aria-label="Close field guide" ref={closeRef}>
            <X size={18} />
          </button>
        </div>

        <div className="howGrid">
          {MOVES.map((move) => (
            <section className="howCard" key={move.title}>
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
          <button type="button" className="key hasText is-bone" onClick={onClose}>
            Back to the tiles
          </button>
        </div>
      </div>
    </div>
  );
}
