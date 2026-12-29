import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { MAX_SYNC_MS, type Bus } from '../audio/engine';
import {
  SYSTEM_OUTPUT,
  canPickOutputs,
  describeOutputError,
  guessHeadphones,
  guessRoom,
  hasOutputPrompt,
  requestOutputs,
  type OutputDevice,
} from '../audio/outputs';
import type { CueApi } from '../hooks/useCue';

interface CuePanelProps {
  cue: CueApi;
  onTest: (bus: Bus) => void;
  onClose: () => void;
}

export function CuePanel({ cue, onTest, onClose }: CuePanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [way, setWay] = useState<'devices' | 'split'>(() =>
    cue.mode === 'split' || !canPickOutputs() ? 'split' : 'devices',
  );
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const [roomId, setRoomId] = useState(SYSTEM_OUTPUT);
  const [headphonesId, setHeadphonesId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isOn = cue.mode !== 'off';
  const showSetup = !isOn || cue.headphonesLost;

  // Native modal dialogs trap focus, close on Esc and restore focus on their own.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(describeOutputError(reason));
    } finally {
      setBusy(false);
    }
  };

  const findDevices = () =>
    run(async () => {
      const found = await requestOutputs(devices);
      setDevices(found);
      const headphones = found.find((d) => d.id === headphonesId) ?? guessHeadphones(found);
      setHeadphonesId(headphones?.id ?? '');
      setRoomId(guessRoom(found, headphones?.id)?.id ?? SYSTEM_OUTPUT);
      if (found.length === 0) setError('No separate outputs found. Plug in your headphones and try again.');
    });

  return (
    <dialog
      ref={dialogRef}
      className="cuePanel"
      aria-labelledby="cue-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cueBody">
        <div className="cueTop">
          <h2 id="cue-title">Headphone cue</h2>
          <button type="button" className="modalClose" onClick={onClose} aria-label="Close headphone cue">
            <X size={18} />
          </button>
        </div>
        <p>You hear your edits in the headphones. The room keeps hearing the live loop until you drop them.</p>

        {showSetup && (
          <>
            <fieldset className="cueWays">
              <legend>How are you connected?</legend>
              <label>
                <input type="radio" name="cue-way" checked={way === 'devices'} disabled={!canPickOutputs()} onChange={() => setWay('devices')} />
                Two outputs, like speakers and headphones
              </label>
              <label>
                <input type="radio" name="cue-way" checked={way === 'split'} onChange={() => setWay('split')} />
                One output with a DJ splitter cable
              </label>
            </fieldset>

            {way === 'devices' ? (
              <>
                <p className="cueHint">
                  {hasOutputPrompt()
                    ? 'Your browser will ask which output to allow. Pick your headphones.'
                    : 'Your browser calls this microphone access. We only use it to find your headphones, and never record.'}
                </p>
                <button type="button" className="cueBtn" disabled={busy} onClick={() => void findDevices()}>
                  {devices.length ? 'Find devices again' : 'Find my devices'}
                </button>
                {devices.length > 0 && (
                  <>
                    <label className="cueField">
                      Room
                      <select value={roomId} onChange={(event) => setRoomId(event.target.value)}>
                        <option value={SYSTEM_OUTPUT}>System default output</option>
                        {devices.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="cueField">
                      Headphones
                      <select value={headphonesId} onChange={(event) => setHeadphonesId(event.target.value)}>
                        <option value="">Choose…</option>
                        {devices.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {roomId === SYSTEM_OUTPUT && (
                      <p className="cueHint">Computers often switch the default to headphones. Use the test buttons to check.</p>
                    )}
                    <button
                      type="button"
                      className="cueBtn is-main"
                      disabled={busy || !headphonesId}
                      onClick={() => void run(() => cue.connect({ mode: 'devices', roomId, headphonesId }))}
                    >
                      Connect headphones
                    </button>
                  </>
                )}
              </>
            ) : (
              <>
                <p className="cueHint">
                  Headphones play from the left channel and the room from the right. Both are mono.
                  {!canPickOutputs() && ' This browser can’t send sound to two outputs, so the cable is the only option here.'}
                </p>
                <button
                  type="button"
                  className="cueBtn is-main"
                  disabled={busy}
                  onClick={() => void run(() => cue.connect({ mode: 'split' }))}
                >
                  Connect splitter
                </button>
              </>
            )}
          </>
        )}

        {isOn && !cue.headphonesLost && (
          <>
            <div className="cueTests">
              <button type="button" className="cueBtn" onClick={() => onTest('live')}>
                Test room
              </button>
              <button type="button" className="cueBtn" onClick={() => onTest('cue')}>
                Test headphones
              </button>
            </div>
            <label className="cueField">
              Headphone volume
              <input type="range" min={0} max={1} step={0.01} value={cue.volume} onChange={(event) => cue.setVolume(Number(event.target.value))} />
            </label>
            {cue.mode === 'devices' && (
              <>
                <label className="cueField">
                  Timing: {cue.syncMs === 0 ? 'no delay' : cue.syncMs > 0 ? `room delayed ${cue.syncMs} ms` : `headphones delayed ${-cue.syncMs} ms`}
                  <input
                    type="range"
                    min={-MAX_SYNC_MS}
                    max={MAX_SYNC_MS}
                    step={5}
                    value={cue.syncMs}
                    onChange={(event) => cue.setSyncMs(Number(event.target.value))}
                  />
                </label>
                <p className="cueHint">Play the loop and listen to both. If the headphones are late, move right until they line up.</p>
              </>
            )}
          </>
        )}

        {isOn && (
          <>
            <button type="button" className="cueBtn" onClick={cue.disconnect}>
              Turn off cue
            </button>
            <p className="cueHint">Turning cue off sends your current edits to the room.</p>
          </>
        )}

        {error && (
          <p className="cueError" role="alert">
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}
