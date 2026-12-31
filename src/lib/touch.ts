/** These start their work on the press itself, so they never need a click made for them. */
const PLAYED = '[data-tile], .pad, .holdKey, .held, .noteKey, .pianoKey, .panelHandle';

/**
 * The page never zooms. Safari ignores the viewport tag, so each way in is shut separately:
 * its own gesture events, the second finger as it lands and as it moves, and a trackpad pinch.
 * Styles do the rest: `touch-action` on everything, and 16px text in fields, because
 * Safari zooms in on anything smaller when it is tapped.
 */
function lockZoom(): void {
  const early = { capture: true, passive: false } as const;
  const block = (event: Event) => {
    if (event.cancelable) event.preventDefault();
  };
  for (const name of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(name, block, early);
  const several = (event: TouchEvent) => {
    if (event.touches.length > 1) block(event);
  };
  // Stopping the second finger as it lands matters most: once a scroll is under way, its moves can't be stopped.
  document.addEventListener('touchstart', several, early);
  document.addEventListener('touchmove', several, early);
  window.addEventListener(
    'wheel',
    (event) => {
      // A trackpad pinch arrives as a wheel with Ctrl held. Layers and Piano use it to zoom their own timeline.
      if (event.ctrlKey) block(event);
    },
    early,
  );

  // If a browser zooms in spite of all that, put it back. Writing the tag again makes Safari apply its limits.
  const view = window.visualViewport;
  const tag = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!view || !tag) return;
  const { content } = tag;
  let timer = 0;
  view.addEventListener('resize', () => {
    window.clearTimeout(timer);
    if (view.scale <= 1.01) return;
    timer = window.setTimeout(() => {
      tag.content = `${content}, minimum-scale=1.0`;
      window.setTimeout(() => {
        tag.content = content;
      }, 60);
    }, 120);
  });
}

/** Whether something under the finger has further to go in the direction it is moving. */
function canScroll(from: EventTarget | null, sideways: boolean): boolean {
  for (let node = from as Element | null; node && node !== document.body; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const style = sideways ? overflowX : overflowY;
    if (style !== 'auto' && style !== 'scroll') continue;
    if (sideways ? node.scrollWidth > node.clientWidth + 1 : node.scrollHeight > node.clientHeight + 1) return true;
  }
  return false;
}

/**
 * The page can't be pulled, so it can't be refreshed by accident in the middle of a loop. Styles say so too,
 * but Safari only listens to them on things that scroll. A drag is judged once, by its first move:
 * after that a browser has already decided whether it is scrolling.
 */
function lockPage(): void {
  let start: { x: number; y: number } | null = null;
  let scrolling: boolean | null = null;
  document.addEventListener(
    'touchstart',
    (event) => {
      const [touch] = event.touches;
      start = { x: touch.clientX, y: touch.clientY };
      scrolling = null;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'touchmove',
    (event) => {
      const [touch] = event.touches;
      if (!start || !touch) return;
      scrolling ??= canScroll(event.target, Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y));
      if (!scrolling && event.cancelable) event.preventDefault();
    },
    { capture: true, passive: false },
  );
}

/**
 * Makes the page behave like an instrument under several fingers: no zoom, and
 * buttons that answer to a second finger while the first is holding something.
 */
export function installTouchRules(): void {
  lockZoom();
  lockPage();

  // Browsers only turn the first finger into clicks, and drop some of those when a tap follows
  // a drag closely. A clean press on a button always counts here, exactly once.
  const pressed = new Map<number, { button: HTMLElement; x: number; y: number }>();
  let waiting: { button: HTMLElement; timer: number } | null = null;
  let made: { button: HTMLElement; until: number } | null = null;
  const press = (button: HTMLElement) => {
    if (!button.isConnected) return;
    made = { button, until: performance.now() + 600 };
    button.click();
  };
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType !== 'touch') return;
      const button = (event.target as Element).closest?.<HTMLElement>('button');
      if (button && !button.matches(PLAYED)) pressed.set(event.pointerId, { button, x: event.clientX, y: event.clientY });
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'pointerup',
    (event) => {
      const start = pressed.get(event.pointerId);
      pressed.delete(event.pointerId);
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 14) return;
      const { button } = start;
      if (!event.isPrimary) {
        press(button);
        return;
      }
      // Leave the first finger to the browser if it does its job: the microphone and outputs need a real click.
      if (waiting) window.clearTimeout(waiting.timer);
      waiting = {
        button,
        timer: window.setTimeout(() => {
          waiting = null;
          press(button);
        }, 120),
      };
    },
    { capture: true, passive: true },
  );
  document.addEventListener('pointercancel', (event) => pressed.delete(event.pointerId), { capture: true, passive: true });
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      const target = event.target as Node;
      if (waiting?.button.contains(target)) {
        window.clearTimeout(waiting.timer);
        waiting = null;
      } else if (made && performance.now() < made.until && made.button.contains(target)) {
        event.stopImmediatePropagation();
        event.preventDefault();
        made = null;
      }
    },
    { capture: true },
  );
}
