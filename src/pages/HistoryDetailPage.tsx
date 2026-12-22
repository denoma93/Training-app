import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { deleteWorkout, setWorkoutTimes } from '../lib/workout';
import { defaultWorkoutName, formatDate, formatDurationShort } from '../lib/format';
import { volume } from '../lib/stats';
import { useSettings } from '../lib/settings';
import { WorkoutEditor } from '../components/WorkoutEditor';
import { Icon } from '../components/Icon';
import { Celebration } from '../components/Celebration';
import { DailyCelebration } from '../components/DailyCelebration';
import { workoutDurationMs } from '../lib/workoutTiming';

function toLocalInput(ts: number) {
  const d = new Date(ts);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function HistoryDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { unit } = useSettings();
  const [editTimes, setEditTimes] = useState(false);
  const [params, setParams] = useSearchParams();
  const workout = useLiveQuery(async () => (await db.workouts.get(id!)) ?? null, [id]);
  const sets = useLiveQuery(() => db.sets.where('workoutId').equals(id!).toArray(), [id]);

  // Render once both queries land so the page eases in whole instead of popping in piece by piece.
  if (workout === undefined || sets === undefined) return null;
  if (workout === null) return <div className="page muted">Workout not found.</div>;
  const done = sets.filter((s) => s.done);
  const duration = workoutDurationMs(workout);
  const durationLabel = workout.timingEnabled === false && duration === 0
    ? 'Not timed'
    : formatDurationShort(duration);
  const showWorkoutCelebration = params.has('celebrate') && !!workout.endedAt && sets.length > 0;
  const dailyCelebrationPending = params.get('daily') === '1';
  const showDailyCelebration = dailyCelebrationPending && !showWorkoutCelebration;

  return (
    <div className="page">
      <button className="back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" /> Back
      </button>
      <input
        className="title-input big"
        value={workout.name ?? ''}
        placeholder={defaultWorkoutName(workout.startedAt)}
        onChange={(e) => db.workouts.update(workout.id, { name: e.target.value })}
      />
      <div className="stats-line">
        <span>{formatDate(workout.startedAt, { withTime: true })}</span>
        <button className="link-btn" onClick={() => setEditTimes(!editTimes)}>
          <Icon name="clock" size={14} /> {durationLabel}
        </button>
        <span>{done.length} sets</span>
        <span>
          {Math.round(volume(sets)).toLocaleString()} {unit}
        </span>
      </div>

      {editTimes && (
        <div className="card time-edit">
          <label>
            Started
            <input
              type="datetime-local"
              value={toLocalInput(workout.startedAt)}
              onChange={(e) => e.target.value && setWorkoutTimes(workout.id, new Date(e.target.value).getTime(), workout.endedAt)}
            />
          </label>
          <label>
            Ended
            <input
              type="datetime-local"
              value={workout.endedAt ? toLocalInput(workout.endedAt) : ''}
              onChange={(e) => e.target.value && setWorkoutTimes(workout.id, workout.startedAt, new Date(e.target.value).getTime())}
            />
          </label>
        </div>
      )}

      <textarea
        className="notes"
        placeholder="Notes (how it felt, gym, etc.)"
        value={workout.notes ?? ''}
        onChange={(e) => db.workouts.update(workout.id, { notes: e.target.value })}
      />

      <WorkoutEditor workout={workout} active={workout.endedAt == null} />

      <button
        className="btn btn-block btn-text danger"
        onClick={async () => {
          if (!confirm('Delete this workout permanently?')) return;
          await deleteWorkout(workout.id);
          navigate('/history');
        }}
      >
        Delete workout
      </button>

      {showWorkoutCelebration && (
        <Celebration
          workout={workout}
          sets={sets}
          unit={unit}
          onClose={() => setParams(dailyCelebrationPending ? { daily: '1' } : {}, { replace: true })}
        />
      )}
      {showDailyCelebration && (
        <DailyCelebration onClose={() => setParams({}, { replace: true })} />
      )}
    </div>
  );
}
