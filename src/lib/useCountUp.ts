import { useEffect, useState } from 'react';
import { motionEnabled } from './fx';

/** Animates a number from 0 to `target` with an ease-out curve. */
export function useCountUp(target: number, duration = 1100, delay = 0): number {
  const [value, setValue] = useState(() => (motionEnabled() ? 0 : target));
  useEffect(() => {
    if (!motionEnabled()) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now() + delay;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration, delay]);
  return value;
}
