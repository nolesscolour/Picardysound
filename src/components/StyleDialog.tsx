import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { GENRES, type GenreId } from '../data/instruments';
import { STYLES } from '../data/styles';

interface StyleKeysProps {
  onPick: (id: GenreId) => void;
}

/** One key per style. Each loads a whole loop and plays it. */
export function StyleKeys({ onPick }: StyleKeysProps) {
  return (
    <div className="styleKeys">
      {GENRES.map(({ id, label }) => (
        <button type="button" className="key styleKey" key={id} onClick={() => onPick(id)}>
          <strong>{label}</strong>
          <small>{STYLES[id].bpm} BPM</small>
        </button>
      ))}
    </div>
  );
}

export function StyleDialog({ onPick, onClose }: StyleKeysProps & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className="cuePanel styleDialog"
      ref={dialogRef}
      aria-labelledby="style-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="cueBody">
        <div className="cueTop">
          <h2 id="style-title">Start from a style</h2>
          <button type="button" className="key" onClick={onClose} aria-label="Close styles">
            <X size={18} />
          </button>
        </div>
        <p>A beat, layers and a tune, ready to change. It takes the place of your loop, and Undo brings yours back.</p>
        <StyleKeys onPick={onPick} />
      </div>
    </dialog>
  );
}
