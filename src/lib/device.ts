// iPhone-friendly helpers: iOS Safari has no navigator.vibrate, so the rest timer
// also plays a short beep. Audio must be unlocked from a user tap first.

let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    /* audio unavailable */
  }
}

export function alertDone() {
  navigator.vibrate?.([200, 100, 200]);
  if (!ctx) return;
  const t = ctx.currentTime;
  [880, 880, 1320].forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.frequency.value = freq;
    osc.connect(gain).connect(ctx!.destination);
    const start = t + i * 0.22;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.4, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
    osc.start(start);
    osc.stop(start + 0.2);
  });
}

/** Effect: keep the screen on while a workout is running (iOS 16.4+, Android Chrome). */
export function wakeLockEffect() {
  let lock: { release: () => Promise<void> } | null = null;
  let disposed = false;
  const acquire = async () => {
    try {
      const l = (await (navigator as any).wakeLock?.request('screen')) ?? null;
      if (disposed) void l?.release();
      else lock = l;
    } catch {
      lock = null;
    }
  };
  const onVisible = () => document.visibilityState === 'visible' && !disposed && acquire();
  void acquire();
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    disposed = true;
    document.removeEventListener('visibilitychange', onVisible);
    void lock?.release().catch(() => {});
  };
}

export const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandalone =
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
