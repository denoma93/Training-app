import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { MUSCLE_GROUPS } from '../lib/seed';
import { latestTopSets } from '../lib/stats';
import { fmtNum, relativeDays } from '../lib/format';
import { useSettings } from '../lib/settings';
import { Icon } from '../components/Icon';
import { ExerciseForm } from '../components/ExerciseForm';

const FAV = 'Favorites';

export default function ExercisesPage() {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const { unit } = useSettings();
  const exercises = useLiveQuery(() => db.exercises.orderBy('name').toArray(), []);
  const latest = useLiveQuery(() => latestTopSets(), []);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (exercises ?? [])
      .filter((e) => !muscle || (muscle === FAV ? e.favorite : e.muscle === muscle))
      .filter((e) => !needle || e.name.toLowerCase().includes(needle))
      .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
  }, [exercises, q, muscle]);

  return (
    <div className="page">
      <div className="page-head">
        <h1>Exercise list</h1>
        <div className="btn-row tight">
          <Link className="btn btn-small" to="/discover">
            <Icon name="compass" size={16} /> Discover
          </Link>
          <button className="btn btn-accent btn-small" onClick={() => setCreating(true)}>
            <Icon name="plus" size={16} /> New
          </button>
        </div>
      </div>
      <div className="search">
        <Icon name="search" size={18} />
        <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips scroll-x">
        {[FAV, ...MUSCLE_GROUPS].map((m) => (
          <button key={m} className={`chip ${muscle === m ? 'on' : ''}`} onClick={() => setMuscle(muscle === m ? null : m)}>
            {m}
          </button>
        ))}
      </div>
      <ul className="list">
        {list.map((e) => {
          const l = latest?.get(e.id);
          return (
            <li key={e.id}>
              <Link to={`/exercises/${e.id}`} className="row">
                <div className="row-main">
                  <div className="row-title">
                    {e.favorite && (
                      <span className="star">
                        <Icon name="star" size={14} filled />
                      </span>
                    )}
                    {e.name} {e.videos.length > 0 && <span className="badge"><Icon name="play" size={10} /></span>}
                  </div>
                  <div className="row-sub">
                    {e.muscle}
                    {e.equipment ? ` · ${e.equipment}` : ''}
                  </div>
                </div>
                {l ? (
                  <div className="row-meta">
                    <div>
                      <strong>{fmtNum(l.set.weight)}</strong> {unit} × {fmtNum(l.set.reps)}
                    </div>
                    <div className="muted small">{relativeDays(l.date)}</div>
                  </div>
                ) : (
                  <Icon name="chevronRight" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {(q.trim() || list.length === 0) && (
        <Link className="row create-row" to={`/discover${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`}>
          <Icon name="compass" />
          <span>
            {q.trim() ? (
              <>
                Find “<strong>{q.trim()}</strong>” and videos in Discover
              </>
            ) : (
              'Find more exercises in Discover'
            )}
          </span>
        </Link>
      )}
      <ExerciseForm open={creating} onClose={() => setCreating(false)} onSaved={(id) => navigate(`/exercises/${id}`)} />
    </div>
  );
}
