import { useEffect, useRef, useState } from 'react';
import { useEvent } from './useEvent';

export type MidiState = 'unsupported' | 'off' | 'waiting' | 'on' | 'blocked';

/** Plugged-in keyboards and pad controllers. Safari has no support for them, on any device. */
export function useMidi(onNote: (note: number, isDown: boolean) => void) {
  const [state, setState] = useState<MidiState>(() => ('requestMIDIAccess' in navigator ? 'off' : 'unsupported'));
  const [names, setNames] = useState<string[]>([]);
  const accessRef = useRef<MIDIAccess | null>(null);
  const handleNote = useEvent(onNote);

  const connect = useEvent(async () => {
    setState('waiting');
    try {
      const access = await navigator.requestMIDIAccess();
      accessRef.current = access;
      const listen = () => {
        const inputs = [...access.inputs.values()].filter((input) => input.state === 'connected');
        inputs.forEach((input) => {
          input.onmidimessage = (event) => {
            const [status = 0, note = 0, velocity = 0] = event.data ?? [];
            const command = status & 0xf0;
            // Many keyboards send "on, with no force" instead of "off".
            if (command === 0x90) handleNote(note, velocity > 0);
            else if (command === 0x80) handleNote(note, false);
          };
        });
        setNames(inputs.map((input) => input.name ?? 'MIDI keyboard'));
      };
      access.onstatechange = listen;
      listen();
      setState('on');
    } catch {
      setState('blocked');
    }
  });

  useEffect(
    () => () => {
      const access = accessRef.current;
      if (!access) return;
      access.onstatechange = null;
      access.inputs.forEach((input) => {
        input.onmidimessage = null;
      });
    },
    [],
  );

  return { state, names, connect };
}

export type MidiApi = ReturnType<typeof useMidi>;
