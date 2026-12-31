import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { getInstrument, type InstrumentKind } from '../data/instruments';
import type { HeadStore } from '../lib/heads';
import { spanOf } from '../lib/lanes';
import type { Solo } from '../lib/layers';
import { LEVEL_MAX, LEVEL_REST, levelOf } from '../lib/level';
import { stepsIn, type PatternSnapshot } from '../lib/state';
import type { Scope } from '../lib/zones';
import { PanelHandle } from './Panel';
import { Slider } from './Slider';

type MasterPage = Solo['page'] | 'pads';

interface MasterPanelProps {
  pattern: PatternSnapshot;
  heads: HeadStore;
  followDraft: boolean;
  solo: Solo | null;
  onSolo: (solo: Solo | null) => void;
  onMutePage: (page: MasterPage) => void;
  padsMuted: boolean;
  /** Names of what is on, per page and for everything. */
  effects: Record<Scope, string[]>;
  onMute: (page: Solo['page'], index: number) => void;
  onLevel: (page: Solo['page'], index: number, level: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  /** Go to a page, with this row or layer picked. */
  onOpen: (page: MasterPage, index?: number) => void;
  onHide: () => void;
}

/** Notes as bars, in steps. */
const MarkMap = memo(function MarkMap({ marks, loop, color, dim }: { marks: { start: number; length: number; at?: number }[]; loop: number; color: string; dim: boolean }) {
  return (
    <svg className="masterMap" viewBox={`0 0 ${loop} 10`} preserveAspectRatio="none" aria-hidden="true" opacity={dim ? 0.25 : 1}>
      {marks.map(({ start, length, at = 0.5 }, index) => (
        <rect key={index} x={start + 0.08} y={1 + at * 5.4} width={Math.max(0.2, length - 0.16)} height={2.6} fill={color} />
      ))}
    </svg>
  );
});

interface RowProps {
  kind: InstrumentKind;
  marks: { start: number; length: number; at?: number }[];
  loop: number;
  level: number;
  muted: boolean;
  /** Muted along with its page, or by a solo elsewhere. */
  silent: boolean;
  soloed: boolean;
  onOpen: () => void;
  onMute: () => void;
  onSolo: () => void;
  onLevel: (level: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

function MasterRow({ kind, marks, loop, level, muted, silent, soloed, onOpen, onMute, onSolo, onLevel, onGestureStart, onGestureEnd }: RowProps) {
  const inst = getInstrument(kind);
  return (
    <div className={`masterRow ${silent ? 'is-silent' : ''}`} style={{ '--row-color': inst.color } as CSSProperties}>
      <button type="button" className="masterName" onClick={onOpen} title={`Open ${inst.name}`}>
        {inst.name}
      </button>
      <MarkMap marks={marks} loop={loop} color={inst.color} dim={silent} />
      <Slider
        label="Volume"
        valueText={`${level}%`}
        value={level}
        min={0}
        max={LEVEL_MAX}
        rest={LEVEL_REST}
        accent={inst.color}
        onChange={onLevel}
        onStart={onGestureStart}
        onEnd={onGestureEnd}
      />
      <button type="button" className="masterToggle" aria-pressed={muted} aria-label={`Mute ${inst.name}`} onClick={onMute}>
        M
      </button>
      <button type="button" className="masterToggle is-solo" aria-pressed={soloed} aria-label={`Solo ${inst.name}`} onClick={onSolo}>
        S
      </button>
    </div>
  );
}

/** Everything in the loop on one page, grouped by where it was made. */
export function MasterPanel({ pattern, heads, followDraft, solo, onSolo, onMutePage, padsMuted, effects, onMute, onLevel, onGestureStart, onGestureEnd, onOpen, onHide }: MasterPanelProps) {
  const loop = stepsIn(pattern);
  const lineRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const paint = () => {
      const { playhead, live } = heads.get();
      const head = followDraft ? playhead : live;
      const line = lineRef.current;
      if (!line) return;
      line.hidden = head < 0;
      line.style.transform = `translateX(${((Math.max(0, head) % loop) / loop) * 100}%)`;
    };
    paint();
    return heads.subscribe(paint);
  }, [followDraft, heads, loop]);

  const isSolo = (page: Solo['page'], index?: number) => solo?.page === page && solo.index === index;
  const toggleSolo = (page: Solo['page'], index?: number) => onSolo(isSolo(page, index) ? null : index === undefined ? { page } : { page, index });
  /** A solo somewhere else silences this. */
  const hushed = (page: Solo['page'], index?: number) => solo !== null && (solo.page !== page || (solo.index !== undefined && solo.index !== index));
  const gesture = { onGestureStart, onGestureEnd };

  const copies = (item: { span?: number }) => {
    const own = spanOf(item, loop);
    return Array.from({ length: loop / own }, (_, i) => i * own);
  };

  const beat = pattern.tiles.flatMap((cells, row) => (cells.some(Boolean) ? [row] : []));
  const { lanes, piano } = pattern;

  const group = (page: MasterPage, title: string, muted: boolean, empty: string | null, rows: ReactNode) => (
    <section className="masterGroup" aria-label={title} key={page}>
      <header>
        <button type="button" className="masterTitle" onClick={() => onOpen(page)}>
          {title}
        </button>
        {empty && <p>{empty}</p>}
        {effects[page].length > 0 && <p className="masterFx">{effects[page].join(', ')}</p>}
        <button type="button" className="masterToggle is-wide" aria-pressed={muted} aria-label={`Mute ${title}`} onClick={() => onMutePage(page)}>
          {muted ? 'Muted' : 'Mute'}
        </button>
        {page !== 'pads' && (
          <button type="button" className="masterToggle is-wide is-solo" aria-pressed={isSolo(page)} aria-label={`Solo ${title}`} disabled={Boolean(empty)} onClick={() => toggleSolo(page)}>
            Solo
          </button>
        )}
      </header>
      {rows}
    </section>
  );

  return (
    <section className="master" aria-label="Master">
      <PanelHandle label="Hide master" onHide={onHide} />
      <div className="masterScroll">
        <div className="masterBody">
          {group(
            'beat',
            'Beat',
            pattern.beatMuted,
            beat.length === 0 ? 'No tiles yet.' : null,
            beat.map((row) => (
              <MasterRow
                key={row}
                kind={pattern.rowInstruments[row]}
                marks={pattern.tiles[row].flatMap((on, step) => (on ? [{ start: step, length: 1 }] : []))}
                loop={loop}
                level={pattern.rowLevel[row]}
                muted={pattern.rowMuted[row]}
                silent={hushed('beat', row) || (!isSolo('beat', row) && (pattern.rowMuted[row] || (pattern.beatMuted && !isSolo('beat'))))}
                soloed={isSolo('beat', row)}
                onOpen={() => onOpen('beat', row)}
                onMute={() => onMute('beat', row)}
                onSolo={() => toggleSolo('beat', row)}
                onLevel={(level) => onLevel('beat', row, level)}
                {...gesture}
              />
            )),
          )}
          {group(
            'layers',
            'Layers',
            pattern.lanesMuted,
            lanes.length === 0 ? 'No layers yet.' : null,
            lanes.map((lane, index) => (
              <MasterRow
                key={index}
                kind={lane.kind}
                marks={copies(lane).flatMap((at) => lane.notes.map((note) => ({ start: at + note.start, length: note.length })))}
                loop={loop}
                level={levelOf(lane)}
                muted={lane.muted}
                silent={hushed('layers', index) || (!isSolo('layers', index) && (lane.muted || (pattern.lanesMuted && !isSolo('layers'))))}
                soloed={isSolo('layers', index)}
                onOpen={() => onOpen('layers', index)}
                onMute={() => onMute('layers', index)}
                onSolo={() => toggleSolo('layers', index)}
                onLevel={(level) => onLevel('layers', index, level)}
                {...gesture}
              />
            )),
          )}
          {group(
            'piano',
            'Piano',
            piano.muted,
            piano.notes.length === 0 ? 'No notes yet.' : null,
            piano.notes.length > 0 && (
              <MasterRow
                kind={piano.kind}
                marks={copies(piano).flatMap((at) => {
                  const offsets = piano.notes.map((note) => note.offset);
                  const [low, high] = [Math.min(...offsets), Math.max(...offsets)];
                  return piano.notes.map((note) => ({ start: at + note.start, length: note.length, at: high === low ? 0.5 : (high - note.offset) / (high - low) }));
                })}
                loop={loop}
                level={levelOf(piano)}
                muted={piano.muted}
                silent={hushed('piano') || (piano.muted && !isSolo('piano'))}
                soloed={isSolo('piano')}
                onOpen={() => onOpen('piano')}
                onMute={() => onMute('piano', 0)}
                onSolo={() => toggleSolo('piano')}
                onLevel={(level) => onLevel('piano', 0, level)}
                {...gesture}
              />
            ),
          )}
          {group('pads', 'Pads', padsMuted, 'Played live. Hits you record become tiles on Beat.', null)}
          <div className="masterOverlay" aria-hidden="true">
            <span />
            <div>
              <i ref={lineRef} hidden />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
