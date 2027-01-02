import { useEffect, useRef } from 'react';
import type { MidiApi } from '../hooks/useMidi';
import { AudioLines, CircleHelp, Download, Ear, EarOff, Eraser, FolderOpen, Headphones, House, KeyboardMusic, Maximize, Minimize, Redo2, RefreshCw, Share2, Undo2, X } from 'lucide-react';

const MIDI_TEXT: Record<MidiApi['state'], string> = {
  unsupported: 'Safari can’t use one. Chrome, Edge and Firefox on a computer can',
  off: 'Plug one in, then press here',
  waiting: 'Waiting for your browser',
  on: 'Connected',
  blocked: 'Your browser blocked it. Allow MIDI for this site',
};

interface ToolsDrawerProps {
  midi: MidiApi;
  canUndo: boolean;
  canRedo: boolean;
  hoverSound: boolean;
  audioUnlocked: boolean;
  muted: boolean;
  onClear: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onHoverToggle: () => void;
  onShare: () => void;
  onDownload: () => void;
  /** Missing when there is nothing to hear. */
  onAudio?: () => void;
  onImport: () => void;
  /** Put back the loop you had before a shared one opened. Missing when there isn't one. */
  onMine?: () => void;
  onOpenCue: () => void;
  onOpenGuide: () => void;
  /** The page being edited decides what Clear clears. */
  clearing: 'tiles' | 'layers' | 'piano';
  /** A newer version has downloaded and is waiting for a reload. */
  updateReady: boolean;
  isFullscreen: boolean;
  onFullscreen: () => void;
  onHome: () => void;
  onClose: () => void;
}

export function ToolsDrawer({
  midi,
  updateReady,
  onHome,
  onDownload,
  onAudio,
  onImport,
  onMine,
  canUndo,
  canRedo,
  hoverSound,
  audioUnlocked,
  muted,
  onClear,
  onUndo,
  onRedo,
  onHoverToggle,
  onShare,
  onOpenCue,
  onOpenGuide,
  clearing,
  isFullscreen,
  onFullscreen,
  onClose,
}: ToolsDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !drawerRef.current.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !drawerRef.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [onClose]);

  const audioText = !audioUnlocked
    ? 'Sound starts on your first click or key press.'
    : muted
      ? 'The room is muted. Press M to unmute it.'
      : 'Sound is on.';

  return (
    <div className="drawerLayer">
      <div
        className="drawerBackdrop"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div className="toolsDrawer" role="dialog" aria-modal="true" aria-labelledby="tools-title" ref={drawerRef}>
        <div className="drawerTop">
          <div>
            <h2 id="tools-title">Tools</h2>
          </div>
          <button type="button" className="key" onClick={onClose} aria-label="Close toolbox" ref={closeRef}>
            <X size={18} />
          </button>
        </div>

        <div className="toolRow">
          <button type="button" className="toolSquare" onClick={onUndo} disabled={!canUndo}>
            <Undo2 size={16} aria-hidden="true" />
            <span>Undo</span>
            <kbd>⌘Z</kbd>
          </button>
          <button type="button" className="toolSquare" onClick={onRedo} disabled={!canRedo}>
            <Redo2 size={16} aria-hidden="true" />
            <span>Redo</span>
            <kbd>⇧⌘Z</kbd>
          </button>
        </div>

        {updateReady && (
          <button type="button" className="toolLine" onClick={() => window.location.reload()}>
            <span className="toolLineIcon" aria-hidden="true">
              <RefreshCw size={17} />
            </span>
            <span className="toolText">
              <strong>Load the new version</strong>
              <small>Your loop and recordings stay as they are</small>
            </span>
          </button>
        )}

        {onMine && (
          <button type="button" className="toolLine" onClick={onMine}>
            <span className="toolLineIcon" aria-hidden="true">
              <Undo2 size={17} />
            </span>
            <span className="toolText">
              <strong>Back to my loop</strong>
              <small>The one you had before you opened a link</small>
            </span>
          </button>
        )}

        <button type="button" className="toolLine" onClick={onShare}>
          <span className="toolLineIcon" aria-hidden="true">
            <Share2 size={17} />
          </span>
          <span className="toolText">
            <strong>Share loop</strong>
            <small>Copy a link with your tiles, layers and tuning</small>
          </span>
        </button>

        <button type="button" className="toolLine" disabled={!onAudio} onClick={onAudio}>
          <span className="toolLineIcon" aria-hidden="true">
            <AudioLines size={17} />
          </span>
          <span className="toolText">
            <strong>Download as audio</strong>
            <small>{onAudio ? 'For videos, messages and other apps' : 'Nothing to hear yet'}</small>
          </span>
        </button>

        <button type="button" className="toolLine" onClick={onDownload}>
          <span className="toolLineIcon" aria-hidden="true">
            <Download size={17} />
          </span>
          <span className="toolText">
            <strong>Download loop</strong>
            <small>To open again here, pads and recordings too</small>
          </span>
        </button>

        <button type="button" className="toolLine" onClick={onImport}>
          <span className="toolLineIcon" aria-hidden="true">
            <FolderOpen size={17} />
          </span>
          <span className="toolText">
            <strong>Import loop</strong>
            <small>Opens files downloaded from Picardysound</small>
          </span>
        </button>

        <button type="button" className="toolLine" onClick={onOpenCue}>
          <span className="toolLineIcon" aria-hidden="true">
            <Headphones size={17} />
          </span>
          <span className="toolText">
            <strong>Headphone cue</strong>
            <small>Hear edits before the room does</small>
          </span>
        </button>

        <button type="button" className="toolLine" disabled={midi.state === 'unsupported' || midi.state === 'waiting'} onClick={() => void midi.connect()}>
          <span className="toolLineIcon" aria-hidden="true">
            <KeyboardMusic size={17} />
          </span>
          <span className="toolText">
            <strong>MIDI keyboard</strong>
            <small role="status">{midi.state === 'on' ? midi.names.join(', ') || 'Nothing plugged in yet' : MIDI_TEXT[midi.state]}</small>
          </span>
        </button>

        <button type="button" className="toolLine" onClick={onOpenGuide}>
          <span className="toolLineIcon" aria-hidden="true">
            <CircleHelp size={17} />
          </span>
          <span className="toolText">
            <strong>How it works</strong>
            <small>The moves and the keyboard shortcuts (?)</small>
          </span>
        </button>

        {document.fullscreenEnabled && (
          <button type="button" className="toolLine" onClick={onFullscreen}>
            <span className="toolLineIcon" aria-hidden="true">
              {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </span>
            <span className="toolText">
              <strong>{isFullscreen ? 'Leave full screen' : 'Full screen'}</strong>
              <small>Hide the browser bars (F)</small>
            </span>
          </button>
        )}

        <button type="button" className="toolLine" onClick={onHome}>
          <span className="toolLineIcon" aria-hidden="true">
            <House size={17} />
          </span>
          <span className="toolText">
            <strong>Home page</strong>
            <small>Your loop stays saved</small>
          </span>
        </button>

        <button type="button" className="toolLine toolDanger" onClick={onClear}>
          <span className="toolLineIcon" aria-hidden="true">
            <Eraser size={17} />
          </span>
          <span className="toolText">
            <strong>{clearing === 'layers' ? 'Delete all layers' : clearing === 'piano' ? 'Clear piano notes' : 'Clear tiles'}</strong>
            <small>{clearing !== 'tiles' ? 'Undo brings them back' : 'Keeps your sounds. Undo brings them back'}</small>
          </span>
        </button>

        <div className="drawerSection">
          <span className="drawerSecLabel">Playback</span>
          <button
            type="button"
            className="toolToggle"
            role="switch"
            aria-checked={hoverSound}
            onClick={onHoverToggle}
          >
            <span className="toolLineIcon" aria-hidden="true">
              {hoverSound ? <Ear size={17} /> : <EarOff size={17} />}
            </span>
            <span className="toolText">
              <strong>Hover sounds</strong>
              <small>{hoverSound ? 'Gliding over tiles plays each note' : 'Hover previews are silent'}</small>
            </span>
            <span className={`switch ${hoverSound ? 'is-on' : ''}`} aria-hidden="true">
              <i />
            </span>
          </button>
          <p className={`audioNote ${audioUnlocked && !muted ? 'is-live' : ''}`}>
            <span className="statusDot" aria-hidden="true" />
            {audioText}
          </p>
        </div>

        <p className="drawerFoot">Your loop and pads save on this device by themselves. Version {__BUILD__}.</p>
      </div>
    </div>
  );
}
