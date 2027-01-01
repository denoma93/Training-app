import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { ExerciseForm } from './ExerciseForm';
import { MUSCLE_GROUPS } from '../lib/seed';
import { latestTopSets } from '../lib/stats';
import { fmtNum, relativeDays } from '../lib/format';
import { useSettings } from '../lib/settings';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { useNavigate } from 'react-router-dom';

const FAV = 'Favorites';

export function ExercisePicker({
  open,
  onClose,
  onPick,
  exclude = [],
  title = 'Add exercise',
  onlyMuscle,
  allowCreate = true,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (exerciseId: string) => void;
  exclude?: string[];
  title?: string;
  onlyMuscle?: string;
  allowCreate?: boolean;
}) {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const exercises = useLiveQuery(() => db.exercises.orderBy('name').toArray(), []);
  const latest = useLiveQuery(() => latestTopSets(), []);
  const { unit } = useSettings();
  const navigate = useNavigate();

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (exercises ?? [])
      .filter((e) => !exclude.includes(e.id))
      .filter((e) => onlyMuscle ? e.muscle === onlyMuscle : !muscle || (muscle === FAV ? e.favorite : e.muscle === muscle))
      .filter((e) => !needle || e.name.toLowerCase().includes(needle))
      .sort(
        (a, b) =>
          Number(!!b.favorite) - Number(!!a.favorite) ||
          (latest?.get(b.id)?.date ?? 0) - (latest?.get(a.id)?.date ?? 0) ||
          a.name.localeCompare(b.name),
      );
  }, [exercises, latest, q, muscle, exclude, onlyMuscle]);

  const exact = exercises?.some((e) =>
    e.name.toLowerCase() === q.trim().toLowerCase() && (!onlyMuscle || e.muscle === onlyMuscle),
  );

  function pick(id: string) {
    onPick(id);
    setQ('');
    onClose();
  }

  const chipMuscle = muscle === FAV ? null : muscle;

  return (
    <>
    <Sheet open={open} onClose={onClose} title={title} tall>
      <div className="search">
        <Icon name="search" size={18} />
        <input placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!onlyMuscle && (
        <div className="chips scroll-x">
          {[FAV, ...MUSCLE_GROUPS].map((m) => (
            <button key={m} className={`chip ${muscle === m ? 'on' : ''}`} onClick={() => setMuscle(muscle === m ? null : m)}>
              {m}
            </button>
          ))}
        </div>
      )}
      {onlyMuscle && <p className="muted small">Choose an exercise targeting {onlyMuscle}.</p>}
      {allowCreate && q.trim() && !exact && (
        <button className="row create-row" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          <span>
            Create “<strong>{q.trim()}</strong>”{chipMuscle ? ` (${chipMuscle})` : ''}
          </span>
        </button>
      )}
      <ul className="list">
        {list.map((e) => {
          const l = latest?.get(e.id);
          return (
            <li key={e.id}>
              <button className="row" onClick={() => pick(e.id)}>
                <div className="row-main">
                  <div className="row-title">
                    {e.favorite && (
                      <span className="star">
                        <Icon name="star" size={14} filled />
                      </span>
                    )}
                    {e.name}
                  </div>
                  <div className="row-sub">
                    {e.muscle}
                    {e.equipment ? ` · ${e.equipment}` : ''}
                  </div>
                </div>
                {l && (
                  <div className="row-meta">
                    <div>
                      {fmtNum(l.set.weight)} {unit} × {fmtNum(l.set.reps)}
                    </div>
                    <div className="muted small">{relativeDays(l.date)}</div>
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      <button
        className="row create-row"
        onClick={() => {
          onClose();
          navigate(`/discover${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
        }}
      >
        <Icon name="compass" />
        <span>Discover more exercises &amp; videos</span>
      </button>
    </Sheet>
    <ExerciseForm
      open={creating}
      onClose={() => setCreating(false)}
      onSaved={pick}
      initialName={q.trim()}
      initialMuscle={onlyMuscle ?? chipMuscle ?? undefined}
      lockMuscle={!!onlyMuscle}
    />
    </>
  );
}
