import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Workout, type WorkoutSet } from '../lib/db';
import { volume } from '../lib/stats';
import { findPRs, PR_LABEL, type PRKind } from '../lib/progression';
import { haptic } from '../lib/fx';
import { useCountUp } from '../lib/useCountUp';
import { fmtNum, formatDate } from '../lib/format';

/** Records set in this workout, compared with every earlier session of each exercise. */
async function workoutPRs(workout: Workout): Promise<{ set: WorkoutSet; kinds: PRKind[] }[]> {
  const mine = await db.sets.where('workoutId').equals(workout.id).toArray();
  const out: { set: WorkoutSet; kinds: PRKind[] }[] = [];
  for (const exId of workout.exerciseIds) {
    const prior = await db.sets
      .where('[exerciseId+performedAt]')
      .between([exId, -Infinity], [exId, workout.startedAt], true, false)
      .filter((s) => s.workoutId !== workout.id)
      .toArray();
    const current = mine.filter((s) => s.exerciseId === exId).sort((a, b) => a.order - b.order);
    for (const [id, kinds] of findPRs(prior, current)) out.push({ set: current.find((s) => s.id === id)!, kinds });
  }
  return out;
}

/** Full-screen "workout complete" moment shown right after finishing. */
export function Celebration({
  workout,
  sets,
  unit,
  onClose,
}: {
  workout: Workout;
  sets: WorkoutSet[];
  unit: string;
  onClose: () => void;
}) {
  const done = sets.filter((s) => s.done);
  const prs = useLiveQuery(() => workoutPRs(workout), [workout.id]);
  const names = useLiveQuery(() => db.exercises.bulkGet(workout.exerciseIds), [workout.exerciseIds.join()]);
  const weekCount = useLiveQuery(
    () => db.workouts.where('startedAt').above(Date.now() - 7 * 86400000).filter((w) => !!w.endedAt).count(),
    [],
  );

  const minutes = useCountUp(Math.round(((workout.endedAt ?? Date.now()) - workout.startedAt) / 60000), 900, 250);
  const setCount = useCountUp(done.length, 900, 400);
  const vol = useCountUp(Math.round(volume(sets)), 1300, 550);

  useEffect(() => {
    haptic([30, 60, 30, 60, 80]);
  }, []);

  const nameOf = (id: string) => names?.find((e) => e?.id === id)?.name ?? '';

  return createPortal(
    <div className="celebrate" role="dialog" aria-modal="true" aria-label="Workout complete">
      <div className="celebrate-body">
        <div className="eyebrow">{workout.name || formatDate(workout.startedAt)}</div>
        <h1>Workout complete</h1>

        <div className="celebrate-stats">
          <div className="cstat" style={{ animationDelay: '250ms' }}>
            <div className="cstat-val">{Math.round(minutes)}</div>
            <div className="kpi-label">minutes</div>
          </div>
          <div className="cstat" style={{ animationDelay: '400ms' }}>
            <div className="cstat-val">{Math.round(setCount)}</div>
            <div className="kpi-label">sets</div>
          </div>
          <div className="cstat" style={{ animationDelay: '550ms' }}>
            <div className="cstat-val">{Math.round(vol).toLocaleString()}</div>
            <div className="kpi-label">{unit} lifted</div>
          </div>
        </div>

        {!!prs?.length && (
          <div className="pr-list">
            <div className="pr-title">
              New personal records
            </div>
            {prs.slice(0, 5).map((p, i) => (
              <div key={p.set.id} className="pr-item" style={{ animationDelay: `${1100 + i * 120}ms` }}>
                <span>{nameOf(p.set.exerciseId)}</span>
                <strong>
                  {fmtNum(p.set.weight)} × {fmtNum(p.set.reps)}
                  <small> {PR_LABEL[p.kinds[0]].toLowerCase()}</small>
                </strong>
              </div>
            ))}
          </div>
        )}

        {!!weekCount && (
          <p className="muted week-line">
            {weekCount} workout{weekCount > 1 ? 's' : ''} in the last 7 days
          </p>
        )}

        <button className="btn btn-accent btn-block btn-big" onClick={onClose}>
          Done
        </button>
      </div>
    </div>,
    document.body,
  );
}
