import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** Smoothly expands its content open and shrinks it closed. Content is unmounted once closed. */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(open);
  const [expanded, setExpanded] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    setExpanded(false);
    const t = setTimeout(() => setMounted(false), 320);
    return () => clearTimeout(t);
  }, [open]);
  // Just mounted closed: let the browser see the 0-height state first, then expand so it animates.
  useLayoutEffect(() => {
    if (!mounted || !open || expanded) return;
    void ref.current?.offsetHeight;
    setExpanded(true);
  }, [mounted, open, expanded]);
  if (!mounted) return null;
  return (
    <div ref={ref} className={`collapse ${expanded ? 'open' : ''}`}>
      <div className="collapse-inner">{children}</div>
    </div>
  );
}
