import { useEffect, useRef } from 'react';
import type { LooperApi } from '../hooks/useLooper';
import { spanLabel } from '../lib/looper';

/** The take as you play it: your notes, where you are, and where it will start again. */
export function TakeStrip({ looper, color }: { looper: LooperApi; color: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const { picture, stage } = looper;

  useEffect(() => {
    const canvas = canvasRef.current;
    const pen = canvas?.getContext('2d');
    if (!canvas || !pen) return;
    let frame = 0;
    const paint = () => {
      frame = requestAnimationFrame(paint);
      const scale = window.devicePixelRatio || 1;
      const { clientWidth: w, clientHeight: h } = canvas;
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, w, h);
      const view = picture();
      if (!view) return;
      const { notes, width, head, willLoop } = view;
      const x = (step: number) => (step / width) * w;
      for (let beat = 0; beat <= width; beat += 4) {
        pen.fillStyle = beat % 16 === 0 ? '#3a3b3f' : '#26272a';
        pen.fillRect(Math.min(w - 1, x(beat)), 0, 1, h);
      }
      const offsets = notes.map((note) => note.offset);
      const [low, high] = [Math.min(...offsets), Math.max(...offsets)];
      const row = Math.min(7, h / Math.max(4, high - low + 1));
      pen.fillStyle = color;
      for (const { start, length, offset } of notes) {
        const y = high === low ? h / 2 - row / 2 : ((high - offset) / (high - low)) * (h - row - 6) + 3;
        const size = Math.max(2, x(length) - 1);
        pen.fillRect(x(start), y, Math.min(size, w - x(start)), row);
        // Held over the join, it carries on from the left.
        if (x(start) + size > w && willLoop === null) pen.fillRect(0, y, x(start) + size - w, row);
      }
      if (willLoop !== null) {
        // Whatever falls outside is the blank space that gets cut.
        pen.fillStyle = 'rgba(8, 8, 9, 0.66)';
        pen.fillRect(x(willLoop), 0, w - x(willLoop), h);
        pen.fillStyle = '#f0ece2';
        pen.fillRect(0, 0, 2, h);
        pen.fillRect(Math.min(w - 2, x(willLoop) - 2), 0, 2, h);
      }
      if (head !== null) {
        pen.fillStyle = '#fff';
        pen.fillRect(Math.min(w - 2, x(head)), 0, 2, h);
      }
      if (textRef.current) {
        textRef.current.textContent = willLoop !== null ? `Loops every ${spanLabel(willLoop)}` : stage === 'adding' ? `Looping ${spanLabel(width)}` : 'Play when you’re ready';
      }
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [color, picture, stage]);

  return (
    <div className="takeStrip">
      <canvas ref={canvasRef} aria-hidden="true" />
      <span ref={textRef} role="status" />
    </div>
  );
}
