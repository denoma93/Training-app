import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

const openSheets: symbol[] = [];
let bodyOverflowBeforeSheets = '';

export function Sheet({
  open,
  title,
  onClose,
  children,
  tall,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  tall?: boolean;
}) {
  // Stay mounted briefly after closing so the slide-down animation can play.
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    const t = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const sheetId = Symbol();
    if (openSheets.length === 0) bodyOverflowBeforeSheets = document.body.style.overflow;
    openSheets.push(sheetId);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && openSheets[openSheets.length - 1] === sheetId) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      const index = openSheets.indexOf(sheetId);
      if (index >= 0) openSheets.splice(index, 1);
      if (openSheets.length === 0) document.body.style.overflow = bodyOverflowBeforeSheets;
    };
  }, [open, onClose]);

  // Swipe the header down to dismiss: tracks the finger 1:1, resists (0.3x) when pulled up,
  // and springs back unless pulled far enough or flicked down.
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; lastY: number; lastT: number; v: number } | null>(null);
  const move = (dy: number) => {
    if (sheetRef.current) sheetRef.current.style.transform = dy ? `translateY(${dy > 0 ? dy : dy * 0.3}px)` : '';
  };
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button') || !sheetRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
    sheetRef.current.style.transition = 'none';
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    d.v = (e.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastT); // px per ms
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    move(e.clientY - d.startY);
  };
  const onPointerUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !sheetRef.current) return;
    const v = e.timeStamp - d.lastT > 80 ? 0 : d.v; // finger paused before lifting: no flick
    if (d.lastY - d.startY > 120 || v > 0.6) return onClose(); // slides out from where it is
    sheetRef.current.style.transition = 'transform 0.4s cubic-bezier(.34, 1.56, .64, 1)';
    move(0);
  };

  if (!open && !mounted) return null;
  return createPortal(
    <div className={`sheet-backdrop ${open ? '' : 'closing'}`} onClick={onClose}>
      <div
        ref={sheetRef}
        className={`sheet ${tall ? 'tall' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header
          className="sheet-head"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
