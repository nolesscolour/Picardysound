import { useMemo, type CSSProperties } from 'react';
import { homeShow } from '../lib/homeLights';
import type { PatternSnapshot } from '../lib/state';

interface HomeProps {
  /** The loop waiting inside. The page is lit by it. */
  pattern: PatternSnapshot;
  /** Someone's link brought them here. */
  shared: boolean;
  /** There is a loop of theirs to go back to. */
  started: boolean;
  onEnter: () => void;
  /** Your own loop, put aside when a link opened. Missing when there isn't one. */
  onMine?: () => void;
  /** Go in with the loop playing. */
  onPlay: () => void;
  /** Asks how to begin: empty, or from a style. */
  onNew: () => void;
  onGuide: () => void;
}

/** The way in: what this is, a loop running past as light, and one obvious button. */
export function Home({ pattern, shared, started, onEnter, onMine, onPlay, onNew, onGuide }: HomeProps) {
  const { bpm, cells } = useMemo(() => {
    const show = homeShow(pattern);
    return {
      bpm: show.bpm,
      cells: show.lights.flatMap((row, index) =>
        row.map((color, step) => (
          <i key={`${index}-${step}`} className={color ? 'is-on' : undefined} style={color ? ({ '--row-color': color, '--step': step } as CSSProperties) : undefined} />
        )),
      ),
    };
  }, [pattern]);

  const key = (label: string, onClick: () => void, main = false) => (
    <button type="button" className={`homeKey ${main ? 'is-main' : ''}`} onClick={onClick}>
      {label}
    </button>
  );

  return (
    <main className="home">
      {/* One bar, at the loop's own tempo. */}
      <div className="homeTray" style={{ '--bar': `${(60 / bpm) * 4}s` } as CSSProperties} aria-hidden="true">
        {cells}
        <b />
      </div>
      <div className="homeFoot">
        <div className="homeWords">
          <h1>Picardysound</h1>
          <p>{shared ? 'Someone sent you a loop. Hear it, then make it yours.' : 'Tap tiles to make a beat. Hum a sound and play that too.'}</p>
        </div>
        <div className="homeActions">
          {shared ? key('Play it', onPlay, true) : started ? key('Keep going', onEnter, true) : key('New beat', onNew, true)}
          {shared && onMine ? key('Back to my loop', onMine) : shared || started ? key('New beat', onNew) : key('How it works', onGuide)}
        </div>
      </div>
    </main>
  );
}
