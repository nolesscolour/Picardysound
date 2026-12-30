import { Children, useCallback, useRef, useState, type ReactNode } from 'react';

const TABS = ['Sound', 'Perform', 'Pads'];

/** Tabs over one sideways strip: press a tab or swipe. On phones each panel is its own stop. */
export function Deck({ children }: { children: ReactNode }) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState(0);

  const startOf = (page: Element) => {
    const strip = stripRef.current!;
    const first = page.firstElementChild ?? page;
    return first.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
  };

  const handleScroll = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const middle = strip.scrollLeft + strip.clientWidth / 2;
    const pages = Array.from(strip.children);
    setTab(pages.reduce((current, page, index) => (startOf(page) <= middle ? index : current), 0));
  }, []);

  const show = (index: number) => {
    const strip = stripRef.current;
    if (!strip) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    strip.scrollTo({ left: startOf(strip.children[index]), behavior: calm ? 'auto' : 'smooth' });
  };

  return (
    <section className="deck" aria-label="Controls">
      <nav className="deckTabs" aria-label="Control panels">
        {TABS.map((name, index) => (
          <button type="button" key={name} aria-current={tab === index ? 'true' : undefined} onClick={() => show(index)}>
            {name}
          </button>
        ))}
      </nav>
      <div className="deckStrip" ref={stripRef} onScroll={handleScroll}>
        {Children.toArray(children)}
      </div>
    </section>
  );
}
