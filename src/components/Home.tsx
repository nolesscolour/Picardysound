import { useMemo, type CSSProperties } from 'react';
import { GENRES, STEPS, getInstrument, type GenreId } from '../data/instruments';
import type { PatternSnapshot } from '../lib/state';

interface HomeProps {
  /** The loop waiting inside. The page is lit by it. */
  pattern: PatternSnapshot;
  /** Someone's link brought them here. */
  shared: boolean;
  /** There is a loop of theirs to go back to. */
  started: boolean;
  onEnter: () => void;
  onStyle: (id: GenreId) => void;
  /** Your own loop, put aside when a link opened. Missing when there isn't one. */
  onMine?: () => void;
  /** Go in with the loop playing. */
  onPlay: () => void;
  onNew: () => void;
  onGuide: () => void;
}

/** The way in: what this is, your loop running past as light, and one obvious button. */
export function Home({ pattern, shared, started, onEnter, onStyle, onMine, onPlay, onNew, onGuide }: HomeProps) {
  // One bar, at the loop's own tempo.
  const seconds = (60 / pattern.bpm) * 4;
  const cells = useMemo(
    () =>
      pattern.tiles.flatMap((row, index) => {
        const lit = !pattern.rowMuted[index];
        const { color } = getInstrument(pattern.rowInstruments[index]);
        return row.slice(0, STEPS).map((on, step) => (
          <i
            key={`${index}-${step}`}
            className={on && lit ? 'is-on' : undefined}
            style={on && lit ? ({ '--row-color': color, '--step': step } as CSSProperties) : undefined}
          />
        ));
      }),
    [pattern],
  );

  return (
    <main className="home">
      <div className="homeTray" style={{ '--bar': `${seconds}s` } as CSSProperties} aria-hidden="true">
        {cells}
      </div>
      <div className="homeFoot">
        <div className="homeWords">
          <h1>Picardysound</h1>
          <p>{shared ? 'Someone sent you a loop. Hear it, then make it yours.' : 'Tap tiles to make a beat. Hum a sound and play that too.'}</p>
        </div>
        <div className="homeActions">
          <button type="button" className="homeKey is-main" onClick={shared ? onPlay : onEnter}>
            {shared ? 'Play it' : started ? 'Keep going' : 'Make a beat'}
          </button>
          {shared && onMine ? (
            <button type="button" className="homeKey" onClick={onMine}>
              Back to my loop
            </button>
          ) : (
            <button type="button" className="homeKey" onClick={shared || started ? onNew : onGuide}>
              {shared || started ? 'New beat' : 'How it works'}
            </button>
          )}
        </div>
      </div>
      <div className="homeStyles" role="group" aria-label="Start from a style">
        <span>Or start from a style</span>
        <div>
          {GENRES.map(({ id, label }) => (
            <button type="button" className="homeStyle" key={id} onClick={() => onStyle(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
}
