import { Mic, Undo2 } from 'lucide-react';
import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { getInstrument, noteFor } from '../data/instruments';
import type { PadsApi } from '../hooks/usePads';
import { startLevelDrag } from '../hooks/useLevelDrag';
import { resolveKind } from '../lib/layers';
import { LEVEL_MAX, LEVEL_REST, levelOf } from '../lib/level';
import { KITS, PAD_KEYS, REPEATS } from '../lib/pads';
import { swipeNotches } from '../lib/swipe';
import type { PatternSnapshot } from '../lib/state';
import { PageMute } from './PageMute';
import { SoundBar } from './SoundBar';

interface PadsViewProps {
  pads: PadsApi;
  pattern: PatternSnapshot;
  recording: boolean;
  /** Show volumes, and drag pads to change them. */
  levelMode: boolean;
  showKeys: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onOpenPicker: (pad: number, anchor: HTMLElement) => void;
  /** Record something with the microphone for the selected pad. */
  onRecordSound: (pad: number) => void;
}

/** Pad 1 sits bottom left, so the drums are under your thumbs. */
const LAYOUT = [12, 13, 14, 15, 8, 9, 10, 11, 4, 5, 6, 7, 0, 1, 2, 3];

export function PadsView({ pads, pattern, recording, levelMode, showKeys, muted, onToggleMute, onOpenPicker, onRecordSound }: PadsViewProps) {
  const dragsRef = useRef(new Map<number, { y: number; done: number; pad: number }>());
  const note = (index: number) => {
    const pad = pads.pads[index];
    return noteFor(getInstrument(pad.kind), resolveKind(pattern, pad.kind, pad.offset).offset);
  };

  const handleDown = (event: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pads.press(index);
    if (levelMode) {
      startLevelDrag(event, { level: levelOf(pads.pads[index]), onChange: (level) => pads.setLevel(index, level), onStart: () => {}, onEnd: () => {} });
    } else if (pads.tuning) dragsRef.current.set(event.pointerId, { y: event.clientY, done: 0, pad: index });
  };
  const handleMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragsRef.current.get(event.pointerId);
    if (!drag) return;
    const target = swipeNotches(drag.y, event.clientY);
    while (drag.done !== target) {
      const direction = target > drag.done ? 1 : -1;
      if (!pads.nudge(drag.pad, direction)) break;
      drag.done += direction;
    }
  };
  const handleUp = (event: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    dragsRef.current.delete(event.pointerId);
    pads.release(index);
  };

  const current = pads.pads[pads.selected];
  return (
    <div className="tray padsView" role="group" aria-label="Pads">
      <div className="padGrid">
        {LAYOUT.map((index) => {
          const inst = getInstrument(pads.pads[index].kind);
          const level = levelOf(pads.pads[index]);
          const showLevel = levelMode || level !== LEVEL_REST;
          return (
            <button
              type="button"
              key={index}
              className={`pad ${pads.selected === index ? 'is-selected' : ''} ${pads.held.has(index) ? 'is-down' : ''} ${showLevel ? 'has-level' : ''}`}
              style={{ '--row-color': inst.color, '--level': level / LEVEL_MAX } as CSSProperties}
              aria-label={`Pad ${index + 1}: ${inst.name}, ${note(index)}${level !== LEVEL_REST ? `, volume ${level}%` : ''}`}
              onPointerDown={(event) => handleDown(event, index)}
              onPointerMove={handleMove}
              onPointerUp={(event) => handleUp(event, index)}
              onPointerCancel={(event) => handleUp(event, index)}
              onContextMenu={(event) => event.preventDefault()}
              onClick={(event) => {
                // Keyboard and assistive presses arrive as a click with no pointer behind them.
                if (event.detail !== 0) return;
                pads.press(index);
                pads.release(index);
              }}
            >
              <span className="padName">{inst.name}</span>
              <span className="padNote">{levelMode ? `${level}%` : note(index)}</span>
              {showKeys && <kbd aria-hidden="true">{PAD_KEYS[index]}</kbd>}
            </button>
          );
        })}
      </div>

      <div className="padSide">
        <SoundBar kind={current.kind} note={note(pads.selected)} onOpenPicker={(anchor) => onOpenPicker(pads.selected, anchor)}>
          <button type="button" className="key micKey" aria-label="Record a sound with the microphone" title="Record a sound" onClick={() => onRecordSound(pads.selected)}>
            <Mic size={17} aria-hidden="true" />
          </button>
        </SoundBar>
        <div className="field" role="group" aria-label="Pad mode">
          <span>Pads</span>
          <div className="segment">
            <button type="button" aria-pressed={!pads.tuning} onClick={() => pads.setTuning(false)}>
              Play
            </button>
            <button type="button" aria-pressed={pads.tuning} onClick={() => pads.setTuning(true)}>
              Tune
            </button>
          </div>
        </div>
        <div className="field padRepeat" role="group" aria-label="Repeat while held">
          <span>Repeat</span>
          <div className="segment">
            {REPEATS.map(({ steps, label }) => (
              <button type="button" key={steps} aria-pressed={pads.repeat === steps} className={steps && pads.repeat === steps ? 'is-live' : undefined} onClick={() => pads.setRepeat(steps)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="padSets">
        <div className="field" role="group" aria-label="Pad sets">
          <span>Set</span>
          <div className="segment">
            {KITS.map((kit) => (
              <button type="button" key={kit.name} aria-pressed={pads.pads === kit.pads} onClick={() => pads.loadBank(kit.pads)}>
                {kit.name}
              </button>
            ))}
          </div>
        </div>
        <div className="padActions">
          <button type="button" className="key hasText" onClick={pads.spread} title="Fill all 16 pads with this sound, each on its own note">
            Spread
          </button>
          <button type="button" className="key" disabled={!pads.canPutBack} onClick={pads.putBack} aria-label="Put my pads back" title="Put my pads back">
            <Undo2 size={16} aria-hidden="true" />
          </button>
          <PageMute name="Pads" muted={muted} onToggle={onToggleMute} />
        </div>
        </div>
        <p className="padHint">
          {recording
            ? 'Every hit lands on the tiles, on the nearest step.'
            : pads.tuning
              ? 'Drag a pad up or down to change its note.'
              : 'Press the microphone to put your own sound on this pad. Spread then plays it across all 16, each on its own note.'}
        </p>
      </div>
    </div>
  );
}
