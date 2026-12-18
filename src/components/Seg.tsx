import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

/** Segmented control. A thumb slides to the button with class "on"; buttons can differ in width. */
export function Seg({ className = '', children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const place = () => {
    const el = ref.current;
    if (!el) return;
    const on = el.querySelector<HTMLElement>(':scope > button.on');
    el.style.setProperty('--x', `${on?.offsetLeft ?? 0}px`);
    el.style.setProperty('--w', `${on?.offsetWidth ?? 0}px`);
    el.classList.toggle('has-on', !!on);
    // Only animate after the first placement, so the thumb doesn't fly in from the left on mount.
    if (!el.classList.contains('ready')) {
      void el.offsetWidth;
      el.classList.add('ready');
    }
  };
  useLayoutEffect(place);
  useEffect(() => {
    const ro = new ResizeObserver(place);
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={`seg ${className}`}>
      {children}
    </div>
  );
}
