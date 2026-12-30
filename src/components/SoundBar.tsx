import { ChevronsUpDown } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { getInstrument, type InstrumentKind } from '../data/instruments';

interface SoundBarProps {
  kind: InstrumentKind;
  note: string;
  muted?: boolean;
  onOpenPicker: (anchor: HTMLElement) => void;
  onToggleMute?: () => void;
  children?: ReactNode;
}

/** The selected sound: press the name to change it. Used where there's no room to label every row. */
export function SoundBar({ kind, note, muted, onOpenPicker, onToggleMute, children }: SoundBarProps) {
  const inst = getInstrument(kind);
  return (
    <div className="soundBar" style={{ '--row-color': inst.color } as CSSProperties}>
      <button
        type="button"
        className="soundPick"
        aria-haspopup="dialog"
        aria-label={`Sound: ${inst.name}. Change sound`}
        onClick={(event) => onOpenPicker(event.currentTarget)}
      >
        <span className="soundName">{inst.name}</span>
        <span className="soundNote">{note}</span>
        <ChevronsUpDown size={15} aria-hidden="true" />
      </button>
      {children}
      {onToggleMute && (
        <button type="button" className="rowMute" aria-pressed={muted} aria-label={`Mute ${inst.name}`} onClick={onToggleMute}>
          M
        </button>
      )}
    </div>
  );
}
