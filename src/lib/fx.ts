// Small, dependency-free "juice": haptics and the OS reduce-motion check.

export function motionEnabled(): boolean {
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Time for a success pulse (.btn.confirmed) to play before moving on; none when motion is off. Under 400 ms. */
export function confirmPause(): Promise<void> {
  return new Promise((r) => setTimeout(r, motionEnabled() ? 320 : 0));
}

/**
 * Short buzz. Android uses the vibration API. iOS Safari has none, but toggling a native switch
 * (`<input type="checkbox" switch>`, iOS 18+) plays the system tick, so each pulse of the pattern is one tick there.
 */
export function haptic(pattern: number | number[] = 12) {
  if (document.documentElement.dataset.haptics === 'off') return;
  try {
    if ('vibrate' in navigator) return void navigator.vibrate(pattern);
    const p = Array.isArray(pattern) ? pattern : [pattern];
    for (let i = 0, at = 0; i < p.length; i += 2) {
      setTimeout(iosTick, at);
      at += p[i] + (p[i + 1] ?? 0);
    }
  } catch {
    /* unsupported */
  }
}

function iosTick() {
  const label = document.createElement('label');
  label.ariaHidden = 'true';
  label.style.display = 'none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  label.appendChild(input);
  document.head.appendChild(label);
  label.click();
  label.remove();
}
