import { Volume2, VolumeX } from 'lucide-react';

/** Silences everything a page adds, without touching what is on it. */
export function PageMute({ name, muted, onToggle }: { name: string; muted: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="key hasText pageMute" aria-pressed={muted} aria-label={`Mute ${name}`} title={muted ? `${name} is muted` : `Mute everything on ${name}`} onClick={onToggle}>
      {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
      <span>{muted ? 'Muted' : 'Mute'}</span>
    </button>
  );
}
