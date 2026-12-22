import { useEffect, useState } from 'react';
import { formatDuration } from '../lib/format';
import { alertDone } from '../lib/device';

export function RestTimer({
  endsAt,
  total,
  label = 'Rest',
  doneLabel = 'Next set',
  onChange,
  onDone,
}: {
  endsAt: number;
  total: number;
  label?: string;
  doneLabel?: string;
  onChange: (endsAt: number) => void;
  onDone: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const [phase, setPhase] = useState<'run' | 'go' | 'out'>('run');
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = endsAt - now;
  const finished = left <= 0;

  useEffect(() => {
    if (!finished || phase !== 'run') return;
    alertDone();
    setPhase('go');
  }, [finished]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show the "GO" burst briefly, then slide out.
  useEffect(() => {
    if (phase === 'go') {
      const t = setTimeout(() => setPhase('out'), 1300);
      return () => clearTimeout(t);
    }
    if (phase === 'out') {
      const t = setTimeout(onDone, 220);
      return () => clearTimeout(t);
    }
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = Math.max(0, Math.min(1, left / (total * 1000)));
  const urgent = !finished && left <= 5000;
  const secs = Math.ceil(left / 1000);

  return (
    <div className={`rest ${urgent ? 'urgent' : ''} ${phase}`}>
      <div className="rest-bar" style={{ width: `${pct * 100}%` }} />
      {phase === 'run' ? (
        <>
          <span className="rest-label">{label}</span>
          <button className="chip" onClick={() => onChange(endsAt - 15000)}>
            −15
          </button>
          <strong key={urgent ? secs : 'n'} className={`rest-time ${urgent ? 'tick' : ''}`}>
            {formatDuration(left)}
          </strong>
          <button className="chip" onClick={() => onChange(endsAt + 15000)}>
            +15
          </button>
          <button className="chip" onClick={() => setPhase('out')}>
            Skip
          </button>
        </>
      ) : (
        <strong className="rest-go">{doneLabel}</strong>
      )}
    </div>
  );
}
