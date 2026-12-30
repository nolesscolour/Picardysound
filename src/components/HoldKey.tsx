import type { ReactNode } from 'react';

interface HoldKeyProps {
  on: boolean;
  /** When set, one press turns it on and the next turns it off. */
  latch: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}

/** Works while held, by finger, mouse or keyboard. */
export function HoldKey({ on, latch, disabled, onChange, children }: HoldKeyProps) {
  const press = () => onChange(latch ? !on : true);
  const release = () => {
    if (!latch) onChange(false);
  };
  return (
    <button
      type="button"
      className="holdKey"
      aria-pressed={on}
      disabled={disabled}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
          event.preventDefault();
          press();
        }
      }}
      onKeyUp={(event) => {
        if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          release();
        }
      }}
      onBlur={release}
    >
      {children}
    </button>
  );
}
