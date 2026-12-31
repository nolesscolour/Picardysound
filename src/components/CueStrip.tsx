import { Settings2 } from 'lucide-react';
import type { CueApi } from '../hooks/useCue';

interface CueStripProps {
  cue: CueApi;
  draftBpm: number;
  isPlaying: boolean;
  rowName: string;
  onRevert: () => void;
  onOpenPanel: () => void;
}

export function CueStrip({ cue, draftBpm, isPlaying, rowName, onRevert, onOpenPanel }: CueStripProps) {
  const tempoWaiting = cue.live !== null && cue.live.bpm !== draftBpm;
  const status = cue.headphonesLost
    ? 'Headphones disconnected. The room is still playing.'
    : cue.armed
      ? 'Dropping on the next bar…'
      : cue.isDirty
        ? `Only you hear these edits${tempoWaiting ? `. Tempo changes to ${draftBpm} on drop` : ''}`
        : 'The room and headphones match';
  return (
    <div className="cueStrip" role="group" aria-label="Headphone cue">
      <span className={`cueStatus ${cue.headphonesLost ? 'is-alert' : ''}`} role="status">
        {status}
      </span>
      {cue.headphonesLost && (
        <button type="button" className="key hasText" onClick={onOpenPanel}>
          Reconnect
        </button>
      )}
      <button type="button" className="key hasText" aria-pressed={cue.solo} onClick={cue.toggleSolo}>
        Solo {rowName}
      </button>
      <button type="button" className="key hasText" disabled={!cue.isDirty} onClick={onRevert}>
        Match room
      </button>
      <button type="button" className="key" aria-label="Cue settings" title="Headphones, volume and timing" onClick={onOpenPanel}>
        <Settings2 size={17} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`key hasText is-bone dropKey ${cue.armed ? 'is-armed' : ''}`}
        disabled={!cue.isDirty && !cue.armed}
        onClick={() => cue.drop(isPlaying)}
        title="Send your edits to the room (D)"
      >
        {cue.armed ? 'Cancel drop' : 'Drop'}
      </button>
    </div>
  );
}
