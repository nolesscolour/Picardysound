/** These start their work on the press itself, so they never need a click made for them. */
const PLAYED = '[data-tile], .pad, .holdKey, .held, .noteKey, .panelHandle';

/**
 * Makes the page behave like an instrument under several fingers: no pinch zoom, and
 * buttons that answer to a second finger while the first is holding something.
 */
export function installTouchRules(): void {
  const block = (event: Event) => event.preventDefault();
  // Safari zooms on its own gesture events and ignores the viewport tag.
  document.addEventListener('gesturestart', block, { passive: false });
  document.addEventListener('gesturechange', block, { passive: false });
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.touches.length > 1 && event.cancelable) event.preventDefault();
    },
    { passive: false },
  );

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
