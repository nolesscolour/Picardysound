import { Download, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { audioChoices, renderLoop } from '../audio/renderLoop';
import { isAppleTouch } from '../lib/saveFile';
import type { PatternSnapshot } from '../lib/state';

interface AudioDialogProps {
  /** The loop as it was when this opened. Later edits aren't in the file. */
  pattern: PatternSnapshot;
  onSave: (bytes: Uint8Array<ArrayBuffer>) => void;
  onClose: () => void;
}

/** Stays picked from one file to the next. */
let lastChoice = '30';

const clock = (seconds: number) => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;
const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Turns the loop into a sound file. It starts at once, so by the time you press Save there is something to save. */
export function AudioDialog({ pattern, onSave, onClose }: AudioDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loop] = useState(pattern);
  const [choices] = useState(() => audioChoices(pattern));
  const [choice, setChoiceState] = useState(() => choices.find(({ id }) => id === lastChoice) ?? choices[choices.length - 1]);
  const [state, setState] = useState<{ done: number; bytes: Uint8Array<ArrayBuffer> | null; failed: boolean }>({ done: 0, bytes: null, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    let stale = false;
    setState({ done: 0, bytes: null, failed: false });
    renderLoop(loop, choice.job, (done) => !stale && setState((now) => ({ ...now, done })), () => stale)
      .then((bytes) => !stale && setState({ done: 1, bytes, failed: false }))
      .catch((error: unknown) => {
        console.warn('Could not make the audio', error);
        if (!stale) setState({ done: 0, bytes: null, failed: true });
      });
    return () => {
      stale = true;
    };
  }, [attempt, choice, loop]);

  const { bytes, done, failed } = state;
  const pick = (id: string) => {
    lastChoice = id;
    setChoiceState(choices.find((item) => item.id === id)!);
  };
  return (
    <dialog
      className="cuePanel audioFile"
      ref={dialogRef}
      aria-labelledby="audio-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="cueBody">
        <div className="cueTop">
          <h2 id="audio-title">Download as audio</h2>
          <button type="button" className="key" onClick={onClose} aria-label="Close download as audio">
            <X size={18} />
          </button>
        </div>
        <div className="audioChoices" role="group" aria-label="How long">
          {choices.map(({ id, label, seconds, job, passes }) => (
            <button type="button" key={id} aria-pressed={choice.id === id} onClick={() => pick(id)}>
              <span>
                <strong>{label}</strong>
                <small>{job.joins ? 'Repeats without a gap in other apps' : `${passes} times round, then it rings out`}</small>
              </span>
              <output>{clock(seconds)}</output>
            </button>
          ))}
        </div>
        <p>Tiles, layers, piano and the effects you left on. Pads aren’t in it, because you play those by hand.</p>
        <button
          type="button"
          className="key hasText is-bone audioSave"
          disabled={!bytes && !failed}
          style={{ '--done': done } as CSSProperties}
          onClick={() => (failed ? setAttempt(attempt + 1) : bytes && onSave(bytes))}
        >
          <Download size={17} aria-hidden="true" />
          <span role="status">{failed ? 'That didn’t work. Try again' : bytes ? `${isAppleTouch ? 'Save or send' : 'Save'} WAV, ${megabytes(bytes.length)}` : `Making it, ${Math.round(done * 100)}%`}</span>
        </button>
      </div>
    </dialog>
  );
}
