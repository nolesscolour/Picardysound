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
    body: 'Press a name at the start of a row to pick another sound. Colour shows the kind: drums, bass, keys or texture. M mutes a row and keeps its tiles.',
  },
  {
    title: 'Start from a style',
    body: 'Press New beat and choose a style for a whole loop: house, afro house, techno, hip-hop, R&B and more. Change anything you like. The same styles narrow the list in every sound menu.',
  },
  {
    title: 'Turn the energy up or down',
    body: 'Drag Energy above the tiles. Left, the beat thins out until only its bones are left. Right, hats, shakers and small answers fill the gaps, shown as dots. Your own tiles never change, so pressing twice brings back exactly what you wrote. Drop it before a big moment, then bring it back.',
  },
  {
    title: 'Change the speed of one sound',
    body: 'Press a row’s name and choose Half or Double. Everything else keeps its speed, and it always stays in time. On Layers and Piano it is in the repeat key, where it squeezes or stretches the notes you see.',
  },
  {
    title: 'Hold a sound under the beat',
    body: 'Open Layers, press + and drag along the line. The sound starts and stops exactly where you do. Drag either end to stretch it, its middle to move it, or up and down to change the note. Zoom in for fine edges, and drag the ruler to slide along. Snap holds everything to the grid.',
  },
  {
    title: 'Write chords and tunes',
    body: 'Open Piano. High notes are at the top, and every note has its own row, so stack rows for a chord. Press a key at the side to hear it and drag the keys to scroll. Record counts four beats, then writes what you play.',
  },
  {
    title: 'Set the volume',
    body: 'Press Volume, then drag any tile, note, pad or name up or down. 100% is normal and 200% is the loudest. Taps won’t remove tiles while it’s on. The same fader is in Sound.',
  },
  {
    title: 'Record your own sound',
    body: 'Press the microphone on Pads or Layers, or Record a sound in any sound menu. After three, two, one, sing, speak or tap something. Silence is cut off and the note is found for you. Then trim it, reverse it, or change its tone, fade and grit.',
  },
  {
    title: 'Loop what you play',
    body: 'Open Keys on Layers or Piano. Press Record, wait for the count and play. How long you hold a key is how long the note lasts. Press Loop it and it goes round at the shortest clean length, with no blank space. Keep playing to add more.',
  },
  {
    title: 'Shape the notes',
    body: 'Sustain lets notes ring until the next ones. Slide glides between them. Chords plays three notes from one finger. Easy keys shows only right notes. The strip on the left bends whatever you hold, and is recorded with the note. The line on a note shows its bend, and the wave key beside its volume removes it. Dimmed keys are outside your scale and play their neighbour.',
  },
  {
    title: 'Mix it all in Master',
    body: 'Press the small picture of your loop by the play button. Everything is there by page, with a volume, M to mute and S to hear it alone. Press a name to go to it.',
  },
  {
    title: 'Play the pads',
    body: 'Open Pads and tap. Switch to Tune and drag a pad to change its note, or spread one sound over all 16. Repeat rolls a held pad in time. Record pads counts four beats, then writes your hits onto the tiles.',
  },
  {
    title: 'Add effects to one page',
    body: 'Effects change the page you’re on, and stay on until you press them again. Echo on Layers leaves your drums dry, and Pump on Layers makes them duck to the beat. A small light on a page’s name means something is on. They are saved with your loop, and go with it when you share.',
  },
  {
    title: 'Perform on everything',
    body: 'In Effects, choose Everything, or open Master. There, effects and loop keys last while you hold them. Let go and the beat carries on where it would have been. Hold Build and release it for a drop. Keep on switches between holding and staying on.',
  },
  {
    title: 'Cue, then drop',
    body: 'Connect headphones with Cue to hear your edits before the room does. The screen shows both loops. Press Drop to swap yours in on the next bar.',
  },
  {
    title: 'Keep up with long loops',
    body: 'With 2 or 4 bars, the target key beside the bar numbers turns to the bar that is playing. On Layers and Piano it is beside the ruler once you zoom in. It waits while you are touching something, and picking a bar yourself switches it off.',
  },
  {
    title: 'Send it as audio',
    body: 'In the menu, Download as audio makes a WAV of your loop: 15 seconds, 30, a minute, or one round that repeats without a gap. It has your layers, piano and the effects you left on. It opens in any music or video app.',
  },
  {
    title: 'Keep it or move it',
    body: 'In the menu, Download loop saves one file with your tiles, layers, pads and recordings. Import loop opens it on another device. Only Picardysound files work.',
  },
];

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Space'], label: 'Play / pause' },
  { keys: ['H'], label: 'Hide or show the controls' },
  { keys: ['Q – P'], label: 'Effects, on this page or on everything' },
  { keys: ['Z – B'], label: 'Loop a moment' },
  { keys: ['1–4', 'to', 'Z–V'], label: 'Play pads, on the Pads page' },
  { keys: ['A – \''], label: 'Play notes, on Piano or with Keys open on Layers' },
  { keys: ['←', '→', '↑', '↓'], label: 'Move through tiles, or move a held note' },
  { keys: ['Enter'], label: 'Turn a tile on or off' },
  { keys: ['Alt', '↑ ↓'], label: 'Tune a tile' },
  { keys: ['Shift', '← →'], label: 'Stretch a held note' },
  { keys: ['Delete'], label: 'Delete a held note' },
  { keys: ['Shift', 'Click'], label: 'Select a tile without switching it' },
  { keys: ['⌘/Ctrl', 'Z'], label: 'Undo. Add Shift to redo' },
  { keys: ['L'], label: 'Volume mode on or off' },
  { keys: ['M'], label: 'Mute the room' },
  { keys: ['D'], label: 'Drop your edits, with cue on' },
  { keys: ['F'], label: 'Full screen' },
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
          <h3>Keyboard</h3>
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
          <p>Everything saves on this device by itself. Nothing leaves your browser unless you share a link, and your recordings are never in it.</p>
          <button type="button" className="key hasText is-bone" onClick={onClose}>
            Make a beat
          </button>
        </div>
      </div>
    </div>
  );
}
