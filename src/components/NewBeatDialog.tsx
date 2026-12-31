import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { GENRES, type GenreId } from '../data/instruments';
import { STYLES } from '../data/styles';

interface NewBeatDialogProps {
  /** There is something to lose, so say how to get it back. */
  replaces: boolean;
  onEmpty: () => void;
  onStyle: (id: GenreId) => void;
  onClose: () => void;
}

/** Where every new beat begins: an empty board, or a whole loop to change. */
export function NewBeatDialog({ replaces, onEmpty, onStyle, onClose }: NewBeatDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className="cuePanel newBeat"
      ref={dialogRef}
      aria-labelledby="new-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="cueBody">
        <div className="cueTop">
          <h2 id="new-title">New beat</h2>
          <button type="button" className="key" onClick={onClose} aria-label="Close new beat">
            <X size={18} />
          </button>
        </div>
        <button type="button" className="key styleKey emptyKey" onClick={onEmpty}>
          <strong>Start empty</strong>
          <small>A clean board. Every tile is yours.</small>
        </button>
        <p id="new-styles">Or start from a style and change anything</p>
        <div className="styleKeys" role="group" aria-labelledby="new-styles">
          {GENRES.map(({ id, label }) => (
            <button type="button" className="key styleKey" key={id} onClick={() => onStyle(id)}>
              <strong>{label}</strong>
              <small>{STYLES[id].bpm} BPM</small>
            </button>
          ))}
        </div>
        {replaces && <p>This takes the place of your loop. Undo brings it back.</p>}
      </div>
    </dialog>
  );
}
