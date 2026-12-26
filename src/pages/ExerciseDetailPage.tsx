import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { e1rm, exerciseHistory, summarize, topSet } from '../lib/stats';
import { defaultWorkoutName, fmtNum, formatDate, relativeDays } from '../lib/format';
import { useSettings } from '../lib/settings';
import { Icon } from '../components/Icon';
import { VideoPanel } from '../components/VideoPanel';
import { ExerciseForm } from '../components/ExerciseForm';
import { ProgressChart, type Point } from '../components/ProgressChart';
import { toggleFavorite } from '../lib/exercises';
import { headsForExercise, HEAD_BY_KEY } from '../lib/anatomy';
import {
  cleanVariant,
  DIMENSIONS,
  matchesFilter,
  parseVariantKey,
  variantKey,
  variantLabel,
  variantOf,
  variantsUsed,
  type Variant,
} from '../lib/variations';
import { repMax } from '../lib/progression';
import { Help } from '../components/Help';

type Metric = 'weight' | 'e1rm' | 'volume';

export default function ExerciseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { unit } = useSettings();
  const [editing, setEditing] = useState(false);
  const [metric, setMetric] = useState<Metric>('weight');
  const [params] = useSearchParams();
  const [filter, setFilter] = useState<Variant>(() => parseVariantKey(params.get('v') ?? ''));
  const exercise = useLiveQuery(async () => (await db.exercises.get(id!)) ?? null, [id]);
  const history = useLiveQuery(() => exerciseHistory(id!), [id]);

  if (exercise === undefined) return null;
  if (exercise === null) return <div className="page muted">Exercise not found.</div>;
  const allFinished = (history ?? []).filter((h) => h.workout.endedAt);
  const used = variantsUsed(allFinished, exercise.id);
  // Per-dimension filter options: every value of each dimension you've actually used.
  const dimValues = DIMENSIONS.map((d) => {
    const counts = new Map<string, number>();
    for (const h of allFinished) {
      const val = variantOf(h.workout, exercise.id)[d.key];
      if (val) counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    return { dim: d, values: [...counts].sort((a, b) => b[1] - a[1]) };
  }).filter((d) => d.values.length > 1 || (d.values.length === 1 && d.values[0][1] < allFinished.length));
  const active = cleanVariant(filter);
  const targetHeads = headsForExercise(exercise.name, exercise.targetHead);
  const filtered = Object.keys(active).length > 0;
  const finished = filtered ? allFinished.filter((h) => matchesFilter(variantOf(h.workout, exercise.id), active)) : allFinished;
  const sum = summarize(finished);
  const tagOf = (h: (typeof finished)[number]) => (used.length > 1 ? variantLabel(variantOf(h.workout, exercise.id)) : '');
  const toggle = (key: string, value: string) => setFilter((f) => ({ ...f, [key]: f[key] === value ? '' : value }));

  const points: Point[] = [...finished].reverse().flatMap((h) => {
    const working = h.sets.filter((s) => !s.warmup && s.weight != null && s.reps != null);
    if (!working.length) return [];
    if (metric === 'weight') {
      const t = topSet(working)!;
      return [{ t: h.workout.startedAt, v: t.weight!, label: `${fmtNum(t.weight)} × ${fmtNum(t.reps)}` }];
    }
    if (metric === 'e1rm') {
      const best = Math.max(...working.map((s) => e1rm(s.weight!, s.reps!)));
      return [{ t: h.workout.startedAt, v: best, label: 'est. 1RM' }];
    }
    const vol = working.reduce((a, s) => a + s.weight! * s.reps!, 0);
    return [{ t: h.workout.startedAt, v: vol, label: `${working.length} sets volume` }];
  });

  async function remove() {
    const used = await db.sets.where('exerciseId').equals(exercise!.id).count();
    if (!confirm(used ? `Delete ${exercise!.name} and its ${used} logged sets?` : `Delete ${exercise!.name}?`)) return;
    await db.transaction('rw', db.exercises, db.sets, db.workouts, db.clips, async () => {
      await db.clips.where('exerciseId').equals(exercise!.id).delete();
      await db.sets.where('exerciseId').equals(exercise!.id).delete();
      await db.workouts.toCollection().modify((w) => {
        w.exerciseIds = w.exerciseIds.filter((x) => x !== exercise!.id);
      });
      await db.exercises.delete(exercise!.id);
    });
    navigate('/exercises');
  }

  return (
    <div className="page">
      <button className="back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" /> Back
      </button>
      <div className="page-head">
        <div>
          <h1>{exercise.name}</h1>
          <div className="muted">
            {exercise.muscle}
            {exercise.equipment ? ` · ${exercise.equipment}` : ''}
          </div>
        </div>
        <div className="head-actions">
          <button
            className={`icon-btn ${exercise.favorite ? 'accent' : ''}`}
            onClick={() => toggleFavorite(exercise)}
            aria-label={exercise.favorite ? 'Remove from favorites' : 'Add to favorites'}
          >
            <Icon name="star" filled={exercise.favorite} />
          </button>
          <button className="icon-btn" onClick={() => setEditing(true)} aria-label="Edit">
            <Icon name="edit" />
          </button>
        </div>
      </div>
      {targetHeads.length > 0 && (
        <div className="heads">
          <span className="muted small">Targets:</span>
          {targetHeads.map((k, i) => {
            const h = HEAD_BY_KEY.get(k)!;
            return (
              <span key={k} className={`head ${i === 0 ? 'prio' : ''}`} title={h.tip}>
                {h.muscle !== exercise.muscle ? `${h.muscle} · ` : ''}
                {h.label}
              </span>
            );
          })}
        </div>
      )}
      {exercise.notes && <p className="notes-view">{exercise.notes}</p>}

      {used.length > 1 && (
        <section className="card">
          <div className="card-head">
            <h2 className="section-title flush">
              All forms <Help>Stats combine every form unless you filter. Each form keeps its own records and targets during workouts.</Help>
            </h2>
            {filtered && (
              <button className="chip" onClick={() => setFilter({})}>
                Show all
              </button>
            )}
          </div>
          <table className="forms-table">
            <tbody>
              {used.map((u) => {
                const s = summarize(allFinished.filter((h) => variantKey(variantOf(h.workout, exercise.id)) === u.key));
                return (
                  <tr key={u.key}>
                    <td>
                      <button onClick={() => setFilter(u.variant)}>{variantLabel(u.variant) || 'No variation set'}</button>
                    </td>
                    <td className="num muted">{u.count}×</td>
                    <td className="num">
                      {s?.bestWeight ? `${fmtNum(s.bestWeight.weight)} × ${fmtNum(s.bestWeight.reps)}` : '–'}
                    </td>
                    <td className="num muted">{s?.bestE1rm ? `~${Math.round(s.bestE1rm.value)} 1RM` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {dimValues.length > 0 && (
            <div className="var-filters" role="group" aria-label="Filter by variation">
              {dimValues.map(({ dim, values }) => (
                <div key={dim.key} className="chips scroll-x">
                  <span className="var-filter-dim">{dim.label}</span>
                  <button className={`chip ${!active[dim.key] ? 'on' : ''}`} onClick={() => setFilter((f) => ({ ...f, [dim.key]: '' }))}>
                    All
                  </button>
                  {values.map(([val, count]) => (
                    <button key={val} className={`chip ${active[dim.key] === val ? 'on' : ''}`} onClick={() => toggle(dim.key, val)}>
                      {val} <span className="chip-sub">{count}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
          {filtered && (
            <p className="muted small flush-p">
              Showing {variantLabel(active)} only ({finished.length} sessions).
            </p>
          )}
        </section>
      )}

      {sum ? (
        <>
          <section className="card last-card">
            <div className="last-card-head">
              <span className="eyebrow">
                Last time · {relativeDays(sum.lastDate)}
                {tagOf(finished[0]) ? ` · ${tagOf(finished[0])}` : ''}
              </span>
              <span className="muted small">{formatDate(sum.lastDate)}</span>
            </div>
            <div className="last-big">
              {fmtNum(sum.lastTop?.weight)} <small>{unit}</small> × {fmtNum(sum.lastTop?.reps)}
            </div>
            <div className="set-pills">
              {sum.lastSets.map((s) => (
                <span key={s.id} className={`pill ${s.warmup ? 'warm' : ''}`}>
                  {fmtNum(s.weight)} × {fmtNum(s.reps)}
                </span>
              ))}
            </div>
          </section>

          <div className="kpis three">
            <div className="kpi">
              <div className="kpi-val">
                {fmtNum(sum.bestWeight?.weight)} <small>{unit}</small>
              </div>
              <div className="kpi-label">heaviest (× {fmtNum(sum.bestWeight?.reps)})</div>
            </div>
            <div className="kpi">
              <div className="kpi-val">
                {sum.bestE1rm ? fmtNum(Math.round(sum.bestE1rm.value * 10) / 10) : '–'} <small>{unit}</small>
              </div>
              <div className="kpi-label">best est. 1RM</div>
            </div>
            <div className="kpi">
              <div className="kpi-val">{sum.sessions}</div>
              <div className="kpi-label">sessions</div>
            </div>
          </div>

          {sum.bestE1rm && (
            <section className="card">
              <h2 className="section-title flush">
                Estimated rep maxes{' '}
                <Help>
                  Based on your best set, {fmtNum(sum.bestE1rm.set.weight)} {unit} × {fmtNum(sum.bestE1rm.set.reps)}. Less accurate above ~10 reps.
                </Help>
              </h2>
              <div className="repmax">
                {[1, 3, 5, 8, 10, 12].map((r) => (
                  <div key={r}>
                    <div className="repmax-val">{fmtNum(Math.round(repMax(sum.bestE1rm!.value, r) * 2) / 2)}</div>
                    <div className="muted small">{r === 1 ? '1RM' : `${r} reps`}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <div className="chips">
              {(
                [
                  ['weight', 'Top weight'],
                  ['e1rm', 'Est. 1RM'],
                  ['volume', 'Volume'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className={`chip ${metric === k ? 'on' : ''}`} onClick={() => setMetric(k)}>
                  {label}
                </button>
              ))}
            </div>
            <ProgressChart points={points} unit={unit} />
          </section>
        </>
      ) : (
        <p className="muted">No sets logged yet. Add it to a workout to start tracking.</p>
      )}

      <section className="card">
        <h2 className="section-title flush">
          <Icon name="play" size={16} /> Form videos
        </h2>
        <VideoPanel exercise={exercise} />
      </section>

      {finished.length > 0 && (
        <>
          <h2 className="section-title">History</h2>
          <ul className="list cards">
            {finished.map((h) => (
              <li key={h.workout.id}>
                <Link to={`/history/${h.workout.id}`} className="card hist-row">
                  <div className="history-top">
                    <strong>{formatDate(h.workout.startedAt)}</strong>
                    <span className="muted small">{h.workout.name || defaultWorkoutName(h.workout.startedAt)}</span>
                  </div>
                  {variantLabel(variantOf(h.workout, exercise.id)) && (
                    <span className="var-tag">{variantLabel(variantOf(h.workout, exercise.id))}</span>
                  )}
                  {h.workout.exerciseNotes?.[exercise.id] && (
                    <div className="last-note">{h.workout.exerciseNotes[exercise.id]}</div>
                  )}
                  <table className="hist-table">
                    <tbody>
                      {h.sets.map((s, i) => (
                        <tr key={s.id} className={s.warmup ? 'warm' : ''}>
                          <td className="muted">{s.warmup ? 'W' : i + 1 - h.sets.slice(0, i).filter((x) => x.warmup).length}</td>
                          <td>
                            {fmtNum(s.weight)} {unit}
                          </td>
                          <td>× {fmtNum(s.reps)}</td>
                          <td className="muted small">
                            {s.rpe ? `RPE ${s.rpe} ` : ''}
                            {s.weight && s.reps && !s.warmup ? `~${Math.round(e1rm(s.weight, s.reps))} 1RM` : ''}
                            {s.note ? ` · ${s.note}` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <button className="btn btn-block btn-text danger" onClick={remove}>
        Delete exercise
      </button>
      <ExerciseForm open={editing} onClose={() => setEditing(false)} exercise={exercise} />
    </div>
  );
}
