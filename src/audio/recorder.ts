import type { AudioEngine } from './engine';
import { peakOf } from './sampleMaths';

export const MAX_TAKE = 8;

export interface Take {
  /** Loudness right now, 0 to 1. Works before the take begins, so you can see the microphone hears you. */
  level: () => number;
  /** Start keeping what is heard. The microphone is open before this. */
  begin: () => void;
  /** Ends the take and hands back what was heard. */
  stop: () => Promise<{ data: Float32Array; rate: number }>;
  cancel: () => void;
}

type AudioSessionNavigator = Navigator & { audioSession?: { type: string } };

export function canRecord(): boolean {
  return Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined';
}

export function describeMicError(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError')
    return 'The microphone is blocked for this site. In Safari, open the menu in the address bar, then Website Settings, and set Microphone to Allow. In Chrome, press the icon beside the address.';
  if (name === 'NotFoundError') return 'No microphone found. Plug one in and try again.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
  if (error instanceof Error && error.message === 'silence') return 'I couldn’t hear anything. Move closer to the microphone and try again.';
  // The name is there so a report from someone's device says what went wrong.
  const cause = name && name !== 'Error' ? name : error instanceof Error ? error.message : '';
  return `That recording didn’t come through. Try again.${cause ? ` (${cause})` : ''}`;
}

/** Phones can cut a recording off without ever saying so. */
function within<T>(work: Promise<T>, ms: number, step: string): Promise<T> {
  return Promise.race([
    work,
    new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error(`${step} timed out`)), ms)),
  ]);
}

/** Open the microphone. Call straight from a press, because browsers only ask for the microphone then. */
export async function startTake(engine: AudioEngine): Promise<Take> {
  const session = (navigator as AudioSessionNavigator).audioSession;
  const sessionBefore = session?.type;
  try {
    // iPhone and iPad need telling, or recording cuts the app's own sound.
    if (session) session.type = 'play-and-record';
  } catch {
    // Older versions sort it out themselves.
  }
  const restore = () => {
    try {
      if (session && sessionBefore) session.type = sessionBefore;
    } catch {
      // As above.
    }
    // Phones often pause the audio engine when the microphone closes.
    void engine.unlock();
  };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // Call processing is made for speech on the phone. It gates and warbles anything musical.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (error) {
    restore();
    throw error;
  }

  await engine.unlock();
  const ctx = engine.getContext();
  const chunks: Blob[] = [];
  let recorder: MediaRecorder;
  try {
    if (!ctx) throw new Error('no audio');
    recorder = new MediaRecorder(stream);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    restore();
    throw error;
  }
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const ended = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  let meter: { source: MediaStreamAudioSourceNode; node: AnalyserNode; data: Float32Array<ArrayBuffer> } | null = null;
  try {
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createAnalyser();
    node.fftSize = 1024;
    source.connect(node);
    meter = { source, node, data: new Float32Array(1024) };
  } catch {
    // Some browsers refuse when the microphone runs at another rate. Only the level display is lost.
  }

  const close = () => {
    meter?.source.disconnect();
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  };

  return {
    begin: () => recorder.start(),
    level: () => {
      if (!meter) return 0;
      meter.node.getFloatTimeDomainData(meter.data);
      return Math.min(1, peakOf(meter.data) * 1.4);
    },
    stop: async () => {
      if (recorder.state !== 'inactive') recorder.stop();
      try {
        await within(ended, 3000, 'saving');
      } finally {
        close();
        restore();
      }
      const file = await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer();
      const sound = await within(ctx.decodeAudioData(file), 6000, 'reading');
      const mono = new Float32Array(sound.length);
      for (let channel = 0; channel < sound.numberOfChannels; channel++) {
        const part = sound.getChannelData(channel);
        for (let i = 0; i < mono.length; i++) mono[i] += part[i] / sound.numberOfChannels;
      }
      // Leave out the tap on the stop button. Nothing is pressed at the start: the count-in begins the take.
      const tail = Math.min(Math.floor(sound.sampleRate * 0.1), mono.length >> 3);
      const data = mono.slice(0, mono.length - tail);
      if (peakOf(data) < 0.006) throw new Error('silence');
      return { data, rate: sound.sampleRate };
    },
    cancel: () => {
      close();
      restore();
    },
  };
}
