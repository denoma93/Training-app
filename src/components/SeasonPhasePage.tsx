import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Icon } from './Icon';
import { SeasonProfileCard } from './SeasonProfileCard';
import { createAndActivateSeason } from '../lib/seasons';
import { getSeasonState, type SeasonPhase } from '../lib/seasonStorage';
import { localDayKey } from '../lib/dailyChecklist';

const PURPOSE: Record<SeasonPhase, string> = {
  'on-prep': 'Stay focused on your competition and simplify everyday life when energy and motivation are low.',
  reverse: 'Prioritize recovery, purposeful weight gain, and building a sustainable lifestyle.',
  'off-season': 'Focus on building strength and muscle. Customize your checklist and weekly plan to suit you.',
};

export function SeasonPhasePage({ title, phase }: { title: string; phase: SeasonPhase }) {
  const state = useLiveQuery(getSeasonState, []);
  const [name, setName] = useState(title);
  const [competitionDate, setCompetitionDate] = useState('');
  const [plannedWeeks, setPlannedWeeks] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const today = localDayKey();
  const activeId = state?.activeSeasonId;
  const profiles = state?.profiles.filter((profile) => profile.phase === phase) ?? [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (phase === 'on-prep') {
        await createAndActivateSeason({ phase, name, competitionDate });
      } else if (phase === 'reverse') {
        await createAndActivateSeason({ phase, name, plannedWeeks: Number(plannedWeeks) });
      } else {
        await createAndActivateSeason({ phase, name });
      }
      setMessage(`“${name.trim()}” has been saved and activated. You can still change your checklist and weekly plan.`);
      setName(title);
      setCompetitionDate('');
      setPlannedWeeks('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <Link className="back" to="/season">
        <Icon name="chevronLeft" /> Seasons
      </Link>
      <h1>{title}</h1>
      <section className="card season-placeholder">
        <p className="muted">{PURPOSE[phase]}</p>
        <p className="muted small">
          New profiles start with your current Today and My Plan settings. Changes made while a profile is active are saved to it.
        </p>
      </section>

      <form className="card form season-create" onSubmit={(event) => void submit(event)}>
        <h2 className="section-title flush">Create a phase profile</h2>
        <label htmlFor="season-name">Profile name</label>
        <input
          id="season-name"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          required
        />
        {phase === 'on-prep' && (
          <>
            <label htmlFor="season-competition-date">Competition date</label>
            <input
              id="season-competition-date"
              type="date"
              min={today}
              value={competitionDate}
              onChange={(event) => setCompetitionDate(event.target.value)}
              required
            />
          </>
        )}
        {phase === 'reverse' && (
          <>
            <label htmlFor="season-reverse-weeks">Estimated duration (weeks)</label>
            <input
              id="season-reverse-weeks"
              type="number"
              min="1"
              max="104"
              step="1"
              value={plannedWeeks}
              onChange={(event) => setPlannedWeeks(event.target.value)}
              required
            />
            <p className="muted small">You can extend the phase later without creating a new profile.</p>
          </>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
        {message && <p className="muted small" role="status">{message}</p>}
        <button className="btn btn-accent" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save and activate'}
        </button>
      </form>

      <section className="season-saved">
        <h2 className="section-title">Saved phase profiles</h2>
        {!state ? (
          <p className="muted small">Loading saved profiles…</p>
        ) : profiles.length ? (
          profiles.map((profile) => (
            <SeasonProfileCard key={profile.id} profile={profile} active={profile.id === activeId} />
          ))
        ) : (
          <p className="muted small">No saved profiles yet.</p>
        )}
      </section>
    </div>
  );
}
