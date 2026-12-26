import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Exercise, type Workout, type WorkoutSet } from '../lib/db';
import { exerciseHistory, type ExerciseSession } from '../lib/stats';
import { addDropStage, addExerciseToWorkout, addSet, addWarmupSet, deleteWorkoutSet, moveExercise, removeExerciseFromWorkout, replaceExerciseInWorkout, setExerciseVariant, toggleWorkoutSuperset } from '../lib/workout';
import { defaultDims, pickHistory, variantKey, variantLabel, variantOf } from '../lib/variations';
import { VariantPicker, VariationToggles } from './VariantPicker';
import { fmtNum, relativeDays } from '../lib/format';
import { useSettings } from '../lib/settings';
import {
  DEFAULT_REP_MAX,
  DEFAULT_REP_MIN,
  findPRs,
  PR_LABEL,
  type PRKind,
} from '../lib/progression';
import { ExercisePicker } from './ExercisePicker';
import { NumInput } from './NumInput';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { VideoPanel } from './VideoPanel';
import { RestTimer } from './RestTimer';
import { unlockAudio } from '../lib/device';
import { haptic } from '../lib/fx';
import { Help } from './Help';
import { Collapse } from './Collapse';
import { Clips } from './Clips';
import { isSupersetPair, supersetBlocks, supersetLabel } from '../lib/supersets';
import { exerciseTransitionRestSeconds } from '../lib/workoutTiming';
import { RepTargetEditor } from './RepTargetEditor';
import { MAX_DROP_STAGES } from '../lib/dropSets';

type Unit = 'kg' | 'lb';

export function WorkoutEditor({ workout, active }: { workout: Workout; active: boolean }) {
  const [picking, setPicking] = useState(false);
  const [replacement, setReplacement] = useState<{ exerciseId: string; muscle: string } | null>(null);
  const [rest, setRest] = useState<{
    id: number;
    endsAt: number;
    total: number;
    label: string;
    doneLabel: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState('');
  const settings = useSettings();
  const exercises = useLiveQuery(() => db.exercises.bulkGet(workout.exerciseIds), [workout.exerciseIds.join()]);
  const sets = useLiveQuery(() => db.sets.where('workoutId').equals(workout.id).toArray(), [workout.id]);
  const exerciseBlocks = supersetBlocks(workout.exerciseIds, workout.supersetPairs);

  const onSetDone = useCallback((exerciseId: string, setId: string) => {
    if (!active) return;
    const exerciseSets = (sets ?? []).filter((set) => set.exerciseId === exerciseId);
    const completesExercise = exerciseSets.length > 0 && exerciseSets.every((set) => set.id === setId || set.done);
    const hasNextExercise = workout.exerciseIds.indexOf(exerciseId) < workout.exerciseIds.length - 1;
    const transitionSeconds = exerciseTransitionRestSeconds(
      workout.timingEnabled !== false,
      completesExercise,
      hasNextExercise,
    );
    const betweenExercises = transitionSeconds != null;
    const seconds = transitionSeconds ?? settings.restSeconds;
    if (!seconds) return;
    setRest({
      id: Date.now(),
      endsAt: Date.now() + seconds * 1000,
      total: seconds,
      label: betweenExercises ? 'Between exercises' : 'Rest',
      doneLabel: betweenExercises ? 'Next exercise' : 'Next set',
    });
  }, [active, sets, settings.restSeconds, workout.exerciseIds, workout.timingEnabled]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <>
      {workout.exerciseIds.map((id, i) => {
        const ex = exercises?.[i];
        if (!ex) return null;
        const blockIndex = exerciseBlocks.findIndex((block) => block.includes(id));
        const nextId = workout.exerciseIds[i + 1];
        const linked = nextId ? isSupersetPair(workout.supersetPairs, id, nextId) : false;
        const handleReplace = () => {
          setPickerError('');
          setReplacement({ exerciseId: id, muscle: ex.muscle });
        };
        return (
          <Fragment key={id}>
          <ExerciseBlock
            workout={workout}
            exercise={ex}
            sets={(sets ?? []).filter((s) => s.exerciseId === id).sort((a, b) => a.order - b.order)}
            unit={settings.unit}
            onSetDone={(setId) => onSetDone(id, setId)}
            onPR={active ? setToast : undefined}
            onReplace={active ? handleReplace : undefined}
            isFirst={blockIndex === 0}
            isLast={blockIndex === exerciseBlocks.length - 1}
            supersetLabel={supersetLabel(workout.exerciseIds, workout.supersetPairs, id)}
            active={active}
          />
          {active && nextId && (
            <button
              className={`btn btn-ghost btn-small superset-link ${linked ? 'is-linked' : ''}`}
              onClick={() => {
                void toggleWorkoutSuperset(workout.id, id, nextId)
                  .then(() => setPickerError(''))
                  .catch((error: unknown) => setPickerError(`Could not update superset: ${error instanceof Error ? error.message : String(error)}`));
              }}
            >
              {linked ? 'Remove superset link' : `Link with ${exercises?.[i + 1]?.name ?? 'next exercise'} as superset`}
            </button>
          )}
          </Fragment>
        );
      })}

      <button className="btn btn-block btn-ghost add-ex" onClick={() => setPicking(true)}>
        <Icon name="plus" /> Add exercise
      </button>

      <ExercisePicker
        open={picking}
        onClose={() => setPicking(false)}
        exclude={workout.exerciseIds}
        onPick={(id) => addExerciseToWorkout(workout.id, id)}
      />
      <ExercisePicker
        open={!!replacement}
        onClose={() => setReplacement(null)}
        onPick={(newExerciseId) => {
          if (!replacement) return;
          void replaceExerciseInWorkout(workout.id, replacement.exerciseId, newExerciseId)
            .then(() => setPickerError(''))
            .catch((error) => setPickerError(`Could not replace exercise: ${error instanceof Error ? error.message : String(error)}`));
        }}
        exclude={workout.exerciseIds}
        title="Replace exercise"
        onlyMuscle={replacement?.muscle}
      />

      {toast && (
        <div key={toast} className="toast pr" role="status" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}

      {rest && (
        <RestTimer
          key={rest.id}
          endsAt={rest.endsAt}
          total={rest.total}
          label={rest.label}
          doneLabel={rest.doneLabel}
          onChange={(endsAt) => setRest({ ...rest, endsAt })}
          onDone={() => setRest(null)}
        />
      )}
      {pickerError && <p className="error small" role="alert">{pickerError}</p>}
    </>
  );
}

function ExerciseBlock({
  workout,
  exercise,
  sets,
  unit,
  onSetDone,
  onPR,
  onReplace,
  isFirst,
  isLast,
  supersetLabel: exerciseSupersetLabel,
  active,
}: {
  workout: Workout;
  exercise: Exercise;
  sets: WorkoutSet[];
  unit: Unit;
  onSetDone: (setId: string) => void;
  onPR?: (msg: string) => void;
  onReplace?: () => void;
  isFirst: boolean;
  isLast: boolean;
  supersetLabel?: string;
  active: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [video, setVideo] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [varSettings, setVarSettings] = useState(false);
  const [setError, setSetError] = useState('');
  const allHistory = useLiveQuery<ExerciseSession[]>(
    async () =>
      (await exerciseHistory(exercise.id, workout.id)).filter((h) => h.workout.startedAt < workout.startedAt),
    [exercise.id, workout.id, workout.startedAt],
  );
  // Compare against sessions done the same way (grip, attachment…) when there are any.
  const variant = variantOf(workout, exercise.id);
  const picked = allHistory ? pickHistory(allHistory, exercise.id, variant) : null;
  const history = picked?.sessions;
  const otherVariation = !!picked && !picked.exact && !!allHistory?.length;
  const prev = history?.[0] ?? null;
  const prevSets = prev?.sets.filter((set) => set.dropIndex == null && !set.warmup) ?? [];
  const prevWarmups = prev?.sets.filter((set) => set.dropIndex == null && !!set.warmup) ?? [];
  const prevDropSets = prev?.sets.filter((set) => set.dropIndex != null) ?? [];
  const currentMainSets = sets.filter((set) => set.dropIndex == null && !set.warmup);
  const currentWarmups = sets.filter((set) => set.dropIndex == null && !!set.warmup);
  const prevVariant = prev ? variantLabel(variantOf(prev.workout, exercise.id)) : '';
  const prevNote = prev?.workout.exerciseNotes?.[exercise.id];
  const note = workout.exerciseNotes?.[exercise.id] ?? '';

  function previousSetFor(set: WorkoutSet) {
    if (set.dropIndex != null) {
      return prevDropSets.find(
        (previous) => previous.dropGroupOrder === set.dropGroupOrder && previous.dropIndex === set.dropIndex,
      );
    }
    const current = set.warmup ? currentWarmups : currentMainSets;
    const previous = set.warmup ? prevWarmups : prevSets;
    return previous[current.findIndex((item) => item.id === set.id)];
  }

  // Each variation keeps its own records: the first wide-grip session isn't a PR over close-grip ones.
  const prs = history && picked?.exact ? findPRs(history.flatMap((h) => h.sets), sets) : new Map<string, PRKind[]>();

  // Announce records as they happen (not the ones already there when the screen opened).
  // Switching variation changes what counts as a record, so re-baseline instead of celebrating.
  const announced = useRef<Set<string> | null>(null);
  const announcedFor = useRef('');
  const vKey = variantKey(variant);
  useEffect(() => {
    if (!history) return;
    if (announced.current == null || announcedFor.current !== vKey) {
      announced.current = new Set(prs.keys());
      announcedFor.current = vKey;
      return;
    }
    for (const [id, kinds] of prs) {
      if (announced.current.has(id)) continue;
      announced.current.add(id);
      const s = sets.find((x) => x.id === id);
      if (s && onPR) {
        haptic([30, 50, 30, 50, 60]);
        onPR(`New personal record: ${exercise.name}, ${fmtNum(s.weight)} ${unit} × ${fmtNum(s.reps)} (${kinds.map((k, i) => (i ? PR_LABEL[k].charAt(0).toLowerCase() + PR_LABEL[k].slice(1) : PR_LABEL[k])).join(', ')})`);
      }
    }
  });

  function setNote(text: string) {
    db.workouts.update(workout.id, { exerciseNotes: { ...(workout.exerciseNotes ?? {}), [exercise.id]: text } });
  }

  // Celebrate the moment every set of this exercise gets ticked (not when opening an already-finished one).
  const complete = workout.endedAt == null && sets.length > 0 && sets.every((s) => s.done);
  const [collapsed, setCollapsed] = useState(false);
  const [justCompleted, setJustCompleted] = useState(false);
  const wasComplete = useRef(complete);
  useEffect(() => {
    setCollapsed(complete);
  }, [complete]);
  useEffect(() => {
    const became = complete && !wasComplete.current;
    wasComplete.current = complete;
    if (!became) return;
    setJustCompleted(true);
    haptic([20, 40, 20]);
    const t = setTimeout(() => setJustCompleted(false), 1200);
    return () => clearTimeout(t);
  }, [complete]);

  return (
    <section className={`card ex-block ${complete ? 'complete' : ''} ${justCompleted ? 'just-completed' : ''}`}>
      <header className="ex-head">
        <div className="ex-title">
          <Link to={`/exercises/${exercise.id}${vKey ? `?v=${encodeURIComponent(vKey)}` : ''}`}>{exercise.name}</Link>
          {complete && (
            <span className="ex-done-badge" aria-label="All sets done">
              <Icon name="check" size={12} />
            </span>
          )}
          {exerciseSupersetLabel && <span className="superset-badge">{exerciseSupersetLabel}</span>}
          {prev ? (
            <div className="last-line">
              Last {relativeDays(prev.workout.startedAt)}
              {otherVariation && prevVariant ? ` (${prevVariant})` : ''}: <strong>{lastSummary(prevSets, unit)}</strong>
              {otherVariation && <div className="muted small">First time with this variation — compared with your last session</div>}
            </div>
          ) : (
            <div className="last-line muted">First time — no history yet</div>
          )}
          {prevNote && <div className="last-note">{prevNote}</div>}
        </div>
        {workout.endedAt == null && (
          <button
            className="chip btn-small"
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${exercise.name}`}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? 'Show' : 'Hide'}
          </button>
        )}
        <button
          className={`icon-btn ${exercise.videos.length ? 'accent' : ''}`}
          onClick={() => {
            if (collapsed) setCollapsed(false);
            setVideo(true);
          }}
          aria-label="Form video"
        >
          <Icon name="play" />
        </button>
        <button
          className="icon-btn"
          onClick={() => {
            if (collapsed) setCollapsed(false);
            setMenu(!menu);
          }}
          aria-label="Exercise options"
        >
          <Icon name="more" />
        </button>
      </header>

      <Collapse open={!collapsed}>
      <>
      <VariantPicker
        exercise={exercise}
        variant={variant}
        onChange={(v) => setExerciseVariant(workout.id, exercise.id, v)}
      />

      <Collapse open={menu}>
        <div className="ex-menu">
          <button className="chip" onClick={() => { setNoteOpen(true); setMenu(false); }}>
            <Icon name="edit" size={16} /> Note
          </button>
          <button className="chip" onClick={() => { setVarSettings(!varSettings); setMenu(false); }}>
            <Icon name="settings" size={16} /> Variations
          </button>
          {onReplace && (
            <button className="chip" onClick={() => { onReplace(); setMenu(false); }}>
              Replace exercise
            </button>
          )}
          <button className="chip" disabled={isFirst} onClick={() => moveExercise(workout.id, exercise.id, -1)}>
            <Icon name="up" size={16} /> Move up
          </button>
          <button className="chip" disabled={isLast} onClick={() => moveExercise(workout.id, exercise.id, 1)}>
            <Icon name="down" size={16} /> Move down
          </button>
          <button
            className="chip danger"
            onClick={() => {
              if (confirm(`Remove ${exercise.name} from this workout?`)) removeExerciseFromWorkout(workout.id, exercise.id);
            }}
          >
            <Icon name="trash" size={16} /> Remove
          </button>
        </div>
      </Collapse>

      <Collapse open={varSettings}>
        <div className="var-settings">
          <div className="set-menu-row">
            <strong className="small">Variations for {exercise.name}</strong>
            <button className="chip" onClick={() => setVarSettings(false)}>
              Done
            </button>
          </div>
          <VariationToggles
            value={exercise.variationDims ?? null}
            suggested={defaultDims(exercise)}
            onChange={(dims) => db.exercises.update(exercise.id, { variationDims: dims ?? undefined })}
          />
        </div>
      </Collapse>

      {(noteOpen || note) && (
        <textarea
          className="ex-note"
          placeholder="Note for this exercise today (seat height, grip, how it felt…)"
          value={note}
          autoFocus={noteOpen && !note}
          onChange={(e) => setNote(e.target.value)}
        />
      )}

      <div className="warmup-bar">
        <button className="chip" onClick={() => {
          void addWarmupSet(workout.id, exercise.id).then(() => setSetError('')).catch((reason: unknown) =>
            setSetError(`Could not add warm-up: ${reason instanceof Error ? reason.message : String(reason)}`));
        }}>
          <Icon name="plus" size={14} /> Warm-up set
        </button>
      </div>
      <p className="muted small">Tap a set number to delete it or add drop stages. Edit each target below the set.</p>
      {setError && <p className="error small" role="alert">{setError}</p>}
      <div className="sets">
        <div className="set-row set-head">
          <span>Set</span>
          <span>Previous</span>
          <span>{unit}</span>
          <span>Reps</span>
          <span />
        </div>
        {sets.map((s, i) => (
          <SetRow
            key={s.id}
            set={s}
            label={
              s.warmup
                ? 'W'
                : s.dropIndex != null
                  ? `D${s.dropIndex}`
                  : String(sets.slice(0, i + 1).filter((x) => !x.warmup && x.dropIndex == null).length)
            }
            prev={previousSetFor(s)}
            dropStage={s.dropIndex}
            pr={prs.get(s.id)}
            onDone={onSetDone}
            fallbackTarget={{ min: exercise.repMin ?? DEFAULT_REP_MIN, max: exercise.repMax ?? DEFAULT_REP_MAX }}
            dropCount={s.dropGroupId ? sets.filter((item) => item.dropGroupId === s.dropGroupId && item.dropIndex != null).length : 0}
            active={active}
          />
        ))}
      </div>
      <div className="ex-foot">
        <button className="btn btn-ghost" onClick={() => {
          void addSet(workout.id, exercise.id).then(() => setSetError('')).catch((reason: unknown) =>
            setSetError(`Could not add set: ${reason instanceof Error ? reason.message : String(reason)}`));
        }}>
          <Icon name="plus" size={16} /> Add set
        </button>
      </div>

      <Sheet open={video} onClose={() => setVideo(false)} title={exercise.name} tall>
        <VideoPanel exercise={exercise} />
      </Sheet>
      </>
      </Collapse>
    </section>
  );
}

const RPE_VALUES = [6, 7, 8, 9, 10];

function SetRow({
  set,
  label,
  prev,
  dropStage,
  pr,
  onDone,
  fallbackTarget,
  dropCount,
  active,
}: {
  set: WorkoutSet;
  label: string;
  prev?: WorkoutSet;
  dropStage?: number;
  pr?: PRKind[];
  onDone: (setId: string) => void;
  fallbackTarget: { min: number; max: number };
  dropCount: number;
  active: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState('');
  // 'pr' when a tick turned out to be a record. Plain ticks don't animate: they happen dozens of times a
  // session, so they must feel instant. Cleared by timer so it also resets when motion is reduced.
  const [pop, setPop] = useState<'' | 'pr'>('');
  const hadPR = useRef(!!pr);
  useEffect(() => {
    if (pr && !hadPR.current) setPop('pr');
    hadPR.current = !!pr;
  }, [pr]);
  useEffect(() => {
    if (!pop) return;
    const t = setTimeout(() => setPop(''), 1500);
    return () => clearTimeout(t);
  }, [pop]);
  const update = (patch: Partial<WorkoutSet>) => db.sets.update(set.id, patch);

  return (
    <>
      <div data-set={set.id} className={`set-row ${set.done ? 'done' : ''} ${set.warmup ? 'warmup' : ''} ${pop}`}>
        <button
          className="set-num"
          onClick={() => setMenu(!menu)}
          aria-label={dropStage != null ? `Drop set stage ${dropStage} options` : `Set ${label} options`}
        >
          {label}
          {pr && <span className="pr-badge" title={pr.map((k) => PR_LABEL[k]).join(', ')}>PR</span>}
        </button>
        <span className="prev" title="Previous session reference">
          {prev ? `${fmtNum(prev.weight)} × ${fmtNum(prev.reps)}` : '—'}
        </span>
        <NumInput
          className="num"
          ariaLabel="Weight"
          value={set.weight}
          placeholder="0"
          onCommit={(weight) => update({ weight })}
        />
        <NumInput
          className="num"
          ariaLabel="Reps"
          decimals={false}
          value={set.reps}
          placeholder="0"
          onCommit={(reps) => update({ reps })}
        />
        <button
          className={`check ${set.done ? 'on' : ''}`}
          aria-label={set.done ? 'Mark not done' : 'Mark done'}
          onClick={() => {
            unlockAudio();
            const done = !set.done;
            update({ done });
            if (done) onDone(set.id);
          }}
        >
          <Icon name="check" size={18} />
        </button>
      </div>

      <button
        className="set-target"
        aria-label={`Edit target reps for ${dropStage != null ? `drop stage ${dropStage}` : set.warmup ? 'warm-up set' : `set ${label}`}`}
        onClick={() => setMenu(true)}
      >
        Target {set.repTarget?.min ?? fallbackTarget.min}–{set.repTarget?.max ?? fallbackTarget.max} reps · Edit
      </button>

      <Collapse open={!!(set.rpe || set.note || pr) && !menu}>
        <div className="set-meta" onClick={() => setMenu(true)}>
          {pr && <span className="pr-text">{`PR · ${pr.map((k) => PR_LABEL[k]).join(' · ')}`}</span>}
          {set.rpe && <span className="rpe">RPE {set.rpe}</span>}
          {set.note && <span className="muted">{set.note}</span>}
        </div>
      </Collapse>

      <Collapse open={menu}>
        <div className="set-menu">
          <RepTargetEditor
            label={`Target reps · ${dropStage != null ? `drop stage ${dropStage}` : set.warmup ? 'warm-up' : `set ${label}`}`}
            target={set.repTarget}
            fallback={fallbackTarget}
            onSave={async (repTarget) => {
              if (!await update({ repTarget })) throw new Error('The set no longer exists.');
            }}
          />
          <div className="set-menu-row">
            <span className="muted small">
              Effort (RPE) <Help>Reps you had left: 10 = none · 9 = 1 · 8 = 2 · 7 = 3.</Help>
            </span>
            <div className="chips">
              {RPE_VALUES.map((v) => (
                <button key={v} className={`chip ${set.rpe === v ? 'on' : ''}`} onClick={() => update({ rpe: set.rpe === v ? undefined : v })}>
                  {v}
                </button>
              ))}
            </div>
          </div>
          <input
            className="set-note"
            placeholder="Set note (optional)"
            defaultValue={set.note ?? ''}
            onChange={(e) => update({ note: e.target.value || undefined })}
          />
          <Clips exerciseId={set.exerciseId} setId={set.id} />
          <div className="chips">
            {dropStage == null && dropCount === 0 && (
              <button className="chip" onClick={() => update({ warmup: !set.warmup })}>
                {set.warmup ? 'Mark as working set' : 'Mark as warm-up'}
              </button>
            )}
            {active && dropStage == null && !set.warmup && (
              <button
                className="chip"
                disabled={dropCount >= MAX_DROP_STAGES}
                onClick={() => {
                  void addDropStage(set.id).then(() => setError('')).catch((reason: unknown) =>
                    setError(`Could not add drop stage: ${reason instanceof Error ? reason.message : String(reason)}`));
                }}
              >
                <Icon name="plus" size={16} /> Add drop stage
              </button>
            )}
            <button className="chip danger" onClick={() => {
              if (dropStage == null && dropCount > 0 && !confirm('Delete this set and its drop stages?')) return;
              void deleteWorkoutSet(set.id).catch((reason: unknown) =>
                setError(`Could not delete set: ${reason instanceof Error ? reason.message : String(reason)}`));
            }}>
              <Icon name="trash" size={16} /> Delete set
            </button>
            <button className="chip" onClick={() => setMenu(false)}>
              Done
            </button>
          </div>
          {error && <p className="error small" role="alert">{error}</p>}
        </div>
      </Collapse>
    </>
  );
}

/** "3 × 10 @ 34 kg" when every set matched, else "34×10, 32×8 kg" (unit kept on the same line). */
function lastSummary(sets: { weight: number | null; reps: number | null }[], unit: string) {
  if (sets.length > 1 && sets.every((s) => s.weight === sets[0].weight && s.reps === sets[0].reps))
    return `${sets.length} × ${fmtNum(sets[0].reps)} @ ${fmtNum(sets[0].weight)} ${unit}`;
  return sets.map((s) => `${fmtNum(s.weight)}×${fmtNum(s.reps)}`).join(', ') + ` ${unit}`;
}
