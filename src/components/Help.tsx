import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A small "?" button. Tapping it grows an explanation bubble out of the button; it shrinks back on close. */
export function Help({ children, label = 'More info' }: { children: ReactNode; label?: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  // Stay mounted briefly after closing so the shrink animation can play (same as Sheet).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (open) return setMounted(true);
    const t = setTimeout(() => setMounted(false), 180);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const toggle = () => {
    if (open) return setOpen(false);
    const r = btn.current!.getBoundingClientRect();
    const vw = window.innerWidth;
    const w = Math.min(300, vw - 24);
    const cx = r.left + r.width / 2;
    const left = Math.min(Math.max(cx - w / 2, 12), vw - w - 12);
    // Open below the button, or above it when the button sits in the lower half of the screen.
    const below = r.top < window.innerHeight / 2;
    setStyle({
      width: w,
      left,
      ...(below ? { top: r.bottom + 8 } : { bottom: window.innerHeight - r.top + 8 }),
      transformOrigin: `${cx - left}px ${below ? 'top' : 'bottom'}`,
    });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`help-btn ${open ? 'on' : ''}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          e.preventDefault(); // inside a <label>, don't also focus the field
          toggle();
        }}
      >
        ?
      </button>
      {mounted &&
        createPortal(
          <div
            ref={pop}
            id={id}
            role="note"
            className={`help-pop ${open ? '' : 'closing'}`}
            style={style}
            onClick={(e) => (e.target as HTMLElement).closest('a') && setOpen(false)}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
