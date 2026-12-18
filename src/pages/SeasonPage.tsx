import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { deactivateSeason } from '../lib/seasons';
import { getSeasonState, type SeasonPhase } from '../lib/seasonStorage';
import { Icon } from '../components/Icon';
import { SeasonProfileCard } from '../components/SeasonProfileCard';

const SEASONS = [
  { title: 'On prep', to: '/season/on-prep', description: 'Stay focused on your competition goal.' },
  { title: 'Reverse', to: '/season/reverse', description: 'Recover and build a sustainable lifestyle.' },
  { title: 'Off season', to: '/season/off-season', description: 'Build strength and muscle.' },
];

export default function SeasonPage() {
  const state = useLiveQuery(getSeasonState, []);
  const active = state?.profiles.find((profile) => profile.id === state.activeSeasonId);
  const [error, setError] = useState('');
  const [ending, setEnding] = useState(false);

  async function endSeason() {
    setEnding(true);
    setError('');
    try {
      await deactivateSeason();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setEnding(false);
    }
  }

  return (
    <div className="page">
      <h1>Seasons</h1>
      <p className="muted">
        Save long-term plans for different phases. Changes made in Today and My Plan are saved to the active phase.
      </p>

      <section className="card season-current">
        <h2 className="section-title flush">Current setup</h2>
        {active ? (
          <>
            <p><strong>{active.name}</strong> · {phaseTitle(active.phase)}</p>
            <p className="muted small">This phase's checklist and weekly plan are in use. Your changes are saved automatically to the profile.</p>
            <button className="btn btn-ghost" onClick={() => void endSeason()} disabled={ending}>
              {ending ? 'Ending phase…' : 'End phase and return to your own settings'}
            </button>
          </>
        ) : (
          <p className="muted small">No active phase. You can freely edit your checklist and weekly plan from their respective pages.</p>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
      </section>

      <nav className="season-options" aria-label="Training phases">
        {SEASONS.map(({ title, to, description }) => (
          <Link className="card season-option" key={to} to={to}>
            <div>
              <h2>{title}</h2>
              <p className="muted small">{description}</p>
            </div>
            <Icon name="chevronRight" />
          </Link>
        ))}
      </nav>

      <section className="season-saved">
        <h2 className="section-title">Saved profiles</h2>
        {!state ? (
          <p className="muted small">Loading saved profiles…</p>
        ) : state.profiles.length ? (
          state.profiles.map((profile) => (
            <SeasonProfileCard
              key={profile.id}
              profile={profile}
              active={profile.id === state.activeSeasonId}
            />
          ))
        ) : (
          <p className="muted small">Your saved phases will appear here.</p>
        )}
      </section>
    </div>
  );
}

function phaseTitle(phase: SeasonPhase) {
  return phase === 'on-prep' ? 'On prep' : phase === 'reverse' ? 'Reverse' : 'Off season';
}
