import { useState } from 'react';
import { activateSeason, extendReverseSeason, phaseLabel, reverseEndDate } from '../lib/seasons';
import type { SeasonProfile } from '../lib/seasonStorage';
import { localDayKey } from '../lib/dailyChecklist';

export function SeasonProfileCard({
  profile,
  active,
}: {
  profile: SeasonProfile;
  active: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function run(action: () => Promise<void>, successMessage: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
      setMessage(successMessage);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  const reverseEnd = reverseEndDate(profile);

  return (
    <article className={`card season-profile ${active ? 'is-active' : ''}`}>
      <div>
        <div className="season-profile-title">
          <h3>{profile.name}</h3>
          {active && <span className="daily-status">Active</span>}
        </div>
        <p className="muted small">
          {phaseLabel(profile.phase)} · started {formatDay(profile.startedOn)}
          {profile.competitionDate && ` · competition ${formatDay(profile.competitionDate)}`}
          {profile.phase === 'reverse' && reverseEnd &&
            ` · ${(profile.plannedWeeks ?? 0) + profile.extensionWeeks} weeks total · planned end ${formatDay(reverseEnd)}`}
        </p>
        {profile.phase === 'reverse' && profile.extensionWeeks > 0 && (
          <p className="muted small">Extended by {profile.extensionWeeks} {profile.extensionWeeks === 1 ? 'week' : 'weeks'}.</p>
        )}
        {profile.phase === 'reverse' && reverseEnd && reverseEnd < localDayKey() && (
          <p className="muted small">The planned phase has passed its end date. Extend it or end it when you're ready.</p>
        )}
      </div>
      <div className="season-profile-actions">
        {!active && (
          <button
            className="btn btn-accent btn-small"
            disabled={busy}
            onClick={() => void run(() => activateSeason(profile.id), `“${profile.name}” is now active.`)}
          >
            Activate
          </button>
        )}
        {profile.phase === 'reverse' && (
          <button
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => void run(() => extendReverseSeason(profile.id), 'Reverse phase extended by one week.')}
          >
            Extend by 1 week
          </button>
        )}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      {message && <p className="muted small" role="status">{message}</p>}
    </article>
  );
}

function formatDay(value: string) {
  return new Intl.DateTimeFormat('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(`${value}T12:00:00`));
}
