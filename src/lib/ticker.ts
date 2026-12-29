/**
 * Interval ticks that keep working while the tab is hidden.
 * A tiny worker clock drives the callback; setInterval is the fallback.
 */
export function createTicker(callback: () => void, intervalMs: number): () => void {
  let worker: Worker | null = null;
  let url = '';
  let fallbackId: number | null = null;

  try {
    const source = `let id=null;onmessage=function(e){if(e.data==='start'){clearInterval(id);id=setInterval(function(){postMessage(0)},${intervalMs});}else{clearInterval(id);id=null;}}`;
    url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = callback;
    worker.postMessage('start');
  } catch {
    worker = null;
    fallbackId = window.setInterval(callback, intervalMs);
  }

  return () => {
    if (worker) {
      worker.onmessage = null;
      worker.postMessage('stop');
      worker.terminate();
      worker = null;
    }
    if (url) {
      URL.revokeObjectURL(url);
      url = '';
    }
    if (fallbackId !== null) {
      window.clearInterval(fallbackId);
      fallbackId = null;
    }
  };
}
