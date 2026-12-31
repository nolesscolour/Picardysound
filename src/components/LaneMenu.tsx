import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface LaneMenuItem {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  /** Marks the current choice in a list. */
  checked?: boolean;
  onPick: () => void;
}

interface LaneMenuProps {
  name: string;
  anchor: HTMLElement;
  items: LaneMenuItem[];
  onClose: () => void;
}

/** The options behind a layer's three dots. */
export function LaneMenu({ name, anchor, items, onClose }: LaneMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: -9999, top: -9999 });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const from = anchor.getBoundingClientRect();
    const below = from.bottom + 4;
    setPlace({
      left: Math.max(8, Math.min(from.left, window.innerWidth - menu.offsetWidth - 8)),
      top: below + menu.offsetHeight > window.innerHeight - 8 ? Math.max(8, from.top - menu.offsetHeight - 4) : below,
    });
  }, [anchor]);

  useEffect(() => {
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true });
    // Resizing or turning the tablet leaves the menu pointing at nothing.
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('resize', onClose);
      if (anchor.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      className="menuLayer"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="laneMenu"
        role="menu"
        aria-label={`${name} options`}
        ref={menuRef}
        style={place}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape' || event.key === 'Tab') {
            event.preventDefault();
            onClose();
            return;
          }
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
          const index = options.indexOf(document.activeElement as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1);
          options[(index + options.length) % options.length]?.focus();
        }}
      >
        {items.map((item) => (
          <button
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            key={item.label}
            className={item.danger ? 'is-danger' : ''}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onPick();
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
