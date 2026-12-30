/** Fires on window when a newer version has downloaded but the page is in use. */
export const UPDATE_READY = 'picardy-update-ready';

/**
 * The app is cached so it works offline, which means a visit shows the old version while the new
 * one downloads. Swap straight over if nothing has been touched yet. Otherwise let the app offer it.
 */
export function installUpdates(): void {
  const worker = navigator.serviceWorker;
  // Without a worker already in charge this is a first visit, and it is up to date.
  if (!worker?.controller) return;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  window.addEventListener('pointerdown', touch, { capture: true, once: true, passive: true });
  window.addEventListener('keydown', touch, { capture: true, once: true });
  worker.addEventListener('controllerchange', () => {
    if (touched) window.dispatchEvent(new Event(UPDATE_READY));
    else window.location.reload();
  });
  // An app on the home screen can stay open for days.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void worker.getRegistration().then((found) => found?.update()).catch(() => undefined);
  });
}
