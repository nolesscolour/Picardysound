/** 16-bit stereo WAV, which every phone, editor and music app opens. */
export function encodeWav(channels: readonly Float32Array[], rate: number): Uint8Array<ArrayBuffer> {
  const count = channels.length;
  const frames = channels[0].length;
  const bytes = new Uint8Array(44 + frames * count * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, word: string) => [...word].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, bytes.length - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, frames * count * 2, true);
  let at = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (const channel of channels) {
      view.setInt16(at, Math.round(Math.max(-1, Math.min(1, channel[frame])) * 32767), true);
      at += 2;
    }
  }
  return bytes;
}

/** As loud as it goes without clipping, and never turned up so far that a quiet loop turns to hiss. */
export function raise(channels: readonly Float32Array[], peak = 0.94, most = 8): number {
  let top = 0;
  for (const channel of channels) for (let i = 0; i < channel.length; i++) top = Math.max(top, Math.abs(channel[i]));
  if (top === 0) return 0;
  const gain = Math.min(most, peak / top);
  for (const channel of channels) for (let i = 0; i < channel.length; i++) channel[i] *= gain;
  return top;
}

/** Blend the start of a loop with what would have come after its end, so the join can't click. */
export function joinUp(loop: Float32Array, after: Float32Array): void {
  for (let i = 0; i < after.length; i++) loop[i] = loop[i] * (i / after.length) + after[i] * (1 - i / after.length);
}

/** Cut the silence after the last echo, with a short fade so the cut itself is never heard. */
export function trimEnd(channels: readonly Float32Array[], from: number, fade: number, quiet = 0.0006): Float32Array[] {
  let end = from;
  for (const channel of channels) {
    let i = channel.length - 1;
    while (i > end && Math.abs(channel[i]) < quiet) i--;
    end = Math.max(end, i);
  }
  const length = Math.min(channels[0].length, end + fade);
  return channels.map((channel) => {
    const out = channel.slice(0, length);
    for (let i = 0; i < Math.min(fade, length); i++) out[length - 1 - i] *= i / fade;
    return out;
  });
}
