import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  deleteDailyChecklistTemplate,
  createCustomDailyTask,
  DEFAULT_DAILY_TASKS,
  emptyDailyChecklistEntry,
  getDailyChecklistEntry,
  getDailyChecklistTasks,
  getDailyChecklistTemplates,
  localDayKey,
  scheduledDailyTasks,
  saveDailyChecklistTemplate,
  saveDailyChecklistTasks,
  setDailyTaskCompletion,
  updateDailyChecklistEntry,
  type DailyChecklistEntry,
  type DailyChecklistTask,
} from '../lib/dailyChecklist';
import { uid } from '../lib/db';
import { startWorkout, startWorkoutFromTemplate } from '../lib/workout';
import { useSettings } from '../lib/settings';
import { getCurrentWeeklyPlan, weekdayForDate, workoutTemplateForDay } from '../lib/weeklyPlan';
import { Icon } from './Icon';
import { NumInput } from './NumInput';
import { Sheet } from './Sheet';
import { DailyCelebration } from './DailyCelebration';
import { getSeasonState } from '../lib/seasonStorage';
import { prepProgress } from '../lib/seasons';

export function DailyChecklist({
  workoutActive = false,
  compact = false,
  date,
  onWorkoutStarted,
}: {
  workoutActive?: boolean;
  compact?: boolean;
  date?: string;
  onWorkoutStarted?: () => void;
}) {
  const [today, setToday] = useState(localDayKey);
  const day = date ?? today;
  const isToday = day === today;
  const configuredTasks = useLiveQuery(getDailyChecklistTasks, []);
  const entryResult = useLiveQuery(() => getDailyChecklistEntry(day), [day]);
  const currentPlan = useLiveQuery(getCurrentWeeklyPlan, []);
  const seasonState = useLiveQuery(getSeasonState, []);
  const { unit } = useSettings();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(!compact);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [celebrating, setCelebrating] = useState(false);
  const previousCompletion = useRef<{ date: string; signature: string; done: boolean } | null>(null);
  const tasks = configuredTasks ?? DEFAULT_DAILY_TASKS;
  const entry = entryResult?.date === day ? entryResult : emptyDailyChecklistEntry(day);
  const weekday = weekdayForDate(day);
  const activeSeason = seasonState?.profiles.find((profile) => profile.id === seasonState.activeSeasonId);
  const prep = activeSeason ? prepProgress(activeSeason, day) : null;
  const cardioPlan = currentPlan?.cardioDays[weekday];
  const mealSlots = currentPlan?.mealSlots ?? [];
  const gymTemplate = workoutTemplateForDay(currentPlan ?? null, weekday);
  const plannedGymId = currentPlan?.gymDays[weekday];
  const enabledTasks = scheduledDailyTasks(tasks, currentPlan ?? null, day);
  const completedTasks = enabledTasks.filter((task) => entry.completedIds.includes(task.id));
  const pendingTasks = enabledTasks.filter((task) => !entry.completedIds.includes(task.id));
  const completedCount = completedTasks.length;
  const allDone = enabledTasks.length > 0 && completedCount === enabledTasks.length;
  const taskSignature = enabledTasks.map((task) => task.id).join('|');
  const closeCelebration = useCallback(() => setCelebrating(false), []);

  useEffect(() => {
    if (configuredTasks === undefined || entryResult === undefined || currentPlan === undefined) return;
    const previous = previousCompletion.current;
    if (
      previous?.date === day &&
      previous.signature === taskSignature &&
      !previous.done &&
      allDone &&
      isToday
    ) setCelebrating(true);
    previousCompletion.current = { date: day, signature: taskSignature, done: allDone };
  }, [allDone, configuredTasks, currentPlan, day, entryResult, isToday, taskSignature]);

  useEffect(() => {
    const refreshDay = () => setToday(localDayKey());
    const timer = window.setInterval(refreshDay, 30_000);
    window.addEventListener('focus', refreshDay);
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshDay);
      document.removeEventListener('visibilitychange', refreshDay);
    };
  }, []);

  function updateEntry(update: (current: DailyChecklistEntry) => DailyChecklistEntry) {
    setError('');
    void updateDailyChecklistEntry(day, update).catch((reason: unknown) => {
      setError(`Couldn't save this day's checklist: ${reason instanceof Error ? reason.message : String(reason)}`);
    });
  }

  function toggleTask(task: DailyChecklistTask, checked: boolean) {
    updateEntry((current) => setDailyTaskCompletion(current, task, checked));
  }

  function chooseMeal(mealId: string, optionId: string) {
    updateEntry((current) => {
      const mealChoices = { ...current.mealChoices };
      if (optionId) mealChoices[mealId] = optionId;
      else delete mealChoices[mealId];
      return { ...current, mealChoices };
    });
  }

  async function beginWorkout() {
    setStarting(true);
    setError('');
    try {
      if (plannedGymId && !gymTemplate) throw new Error('Workout plan missing. Choose another plan in My Plan.');
      if (gymTemplate) await startWorkoutFromTemplate(gymTemplate);
      else await startWorkout();
      onWorkoutStarted?.();
    } catch (reason) {
      setError(`Couldn't start workout: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setStarting(false);
    }
  }

  function renderTask(task: DailyChecklistTask) {
    const checked = entry.completedIds.includes(task.id);
    return (
      <section className={`daily-task card ${checked ? 'is-done' : ''}`} key={task.id}>
        <label className="daily-task-check">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => toggleTask(task, event.target.checked)}
            aria-label={`${checked ? 'Unmark' : 'Mark'} ${task.label}`}
          />
        </label>
        <div className="daily-task-content">
          <div className="daily-task-heading">
            <strong>{task.label}</strong>
            {task.type === 'gym' && workoutActive && isToday && <span className="daily-status">Workout in progress</span>}
          </div>
          {task.type === 'weight' && (
            <div className="daily-task-input">
              <NumInput
                value={entry.morningWeight}
                onCommit={(value) => updateEntry((current) => ({ ...current, morningWeight: value }))}
                placeholder="Enter weight"
                ariaLabel="Morning weight"
              />
              <span>{unit}</span>
            </div>
          )}
          {task.type === 'gym' && !isToday && (
            <p className="muted small">Workouts can be started from today's checklist.</p>
          )}
          {task.type === 'gym' && isToday && !workoutActive && (
            <>
              {plannedGymId && !gymTemplate && <p className="error small" role="alert">Workout plan is missing. Choose another plan in My Plan.</p>}
              <button
                className="btn btn-accent btn-small daily-action"
                onClick={() => void beginWorkout()}
                disabled={starting || (!!plannedGymId && !gymTemplate)}
              >
                <Icon name="play" size={16} />
                {starting ? 'Starting…' : gymTemplate ? `Start ${gymTemplate.name}` : checked ? 'Start again' : 'Start workout'}
              </button>
            </>
          )}
          {task.type === 'cardio' && cardioPlan && (
            <p className="muted small">Planned: {cardioPlan.minutes} min</p>
          )}
          {task.type === 'steps' && (
            <>
              <div className="daily-task-input">
                <NumInput
                  value={entry.steps}
                  onCommit={(value) => updateEntry((current) => ({ ...current, steps: value }))}
                  placeholder="Enter steps"
                  decimals={false}
                  ariaLabel="Step count"
                />
                <span>/ {(task.target ?? 10_000).toLocaleString('en-US')} steps</span>
              </div>
              <p className="muted small">If left blank, completing this task uses the step goal in Stats.</p>
            </>
          )}
          {task.type === 'other' && (
            <input
              value={entry.otherTask}
              onChange={(event) => updateEntry((current) => ({ ...current, otherTask: event.target.value }))}
              placeholder="Posing, stretching, vacuums, yoga, mindfulness or other"
              aria-label="Other task"
            />
          )}
        </div>
      </section>
    );
  }

  const content = (
    <>
      {mealSlots.length > 0 && (
        <section className="card daily-meal-plan">
          <h2>{isToday ? "Today's meal plan" : 'Meal plan'}</h2>
          {mealSlots.map((meal) => {
            const selected = meal.options.find((option) => option.id === entry.mealChoices[meal.id]);
            return (
              <div className="daily-meal-slot" key={meal.id}>
                <label>
                  {meal.name}
                  <select
                    aria-label={`Choose ${meal.name}`}
                    value={selected?.id ?? ''}
                    disabled={!meal.options.length}
                    onChange={(event) => chooseMeal(meal.id, event.target.value)}
                  >
                    <option value="">{meal.options.length ? 'Choose a meal option' : 'Add options in My Plan'}</option>
                    {meal.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </label>
                {selected && (
                  <div className="daily-meal-details">
                    {selected.ingredients.length > 0 && (
                      <ul>
                        {selected.ingredients.map((ingredient) => (
                          <li key={ingredient.id}>
                            <strong>{ingredient.name}</strong> · {ingredient.amount} {ingredient.unit}
                            {ingredient.nutritionSource && (
                              <span className="muted small"> · Estimated using {ingredient.nutritionSource.name}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                    {selected.instructions && <p>{selected.instructions}</p>}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}
      <div className="daily-task-list">{pendingTasks.map(renderTask)}</div>
      {enabledTasks.length === 0 && <p className="muted center">Your list is empty. Add tasks using Edit.</p>}
      {allDone && <p className="daily-complete" role="status">{isToday ? 'Everything is done for today! The list resets tomorrow.' : 'Everything is done for this day!'}</p>}
      {error && <p className="error small" role="alert">{error}</p>}
    </>
  );

  return (
    <>
      <section className={`daily-checklist ${compact ? 'daily-checklist-compact' : ''}`}>
        <header className="daily-checklist-head">
          <div>
            <h1>{compact ? "Today's checklist" : 'COMPanion'}</h1>
            <p className="muted small">
              {new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(`${day}T12:00:00`))}
              {!compact && (isToday ? " · Today's tasks" : ' · Daily tasks')}
            </p>
            {prep && (
              <p className="season-countdown" role="status">
                Day {prep.day} · Week {prep.week} ·{' '}
                {prep.competitionPassed
                  ? 'The competition has passed'
                  : prep.daysOut === 0
                  ? 'Competition day is here!'
                  : `${prep.weeksOut} ${prep.weeksOut === 1 ? 'week' : 'weeks'} ${prep.remainingDays} ${prep.remainingDays === 1 ? 'day' : 'days'} until competition`}
              </p>
            )}
          </div>
          <button className="btn btn-ghost btn-small" onClick={() => setEditing(true)} disabled={!configuredTasks}>
            <Icon name="edit" size={16} /> Edit
          </button>
        </header>
        <div className="card daily-progress">
          <div className="daily-progress-copy">
            <strong>{completedCount} of {enabledTasks.length} done</strong>
            {compact && enabledTasks.length > 0 && (
              <button className="link-btn" onClick={() => setExpanded((value) => !value)}>
                {expanded ? 'Hide' : 'Show'}
              </button>
            )}
          </div>
          <progress value={completedCount} max={Math.max(enabledTasks.length, 1)} aria-label={isToday ? "Today's completed tasks" : 'Completed tasks for this day'} />
          {completedTasks.length > 0 && (
            <details className="daily-completed">
              <summary>Completed tasks ({completedTasks.length})</summary>
              <div className="daily-completed-list">{completedTasks.map(renderTask)}</div>
            </details>
          )}
        </div>
        {(!compact || expanded) && content}
      </section>
      <DailyChecklistEditor
        open={editing}
        tasks={tasks}
        onClose={() => setEditing(false)}
        onSave={saveDailyChecklistTasks}
      />
      {celebrating && <DailyCelebration onClose={closeCelebration} />}
    </>
  );
}

function DailyChecklistEditor({
  open,
  tasks,
  onClose,
  onSave,
}: {
  open: boolean;
  tasks: DailyChecklistTask[];
  onClose: () => void;
  onSave: (tasks: DailyChecklistTask[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState(tasks);
  const [error, setError] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [templateStatus, setTemplateStatus] = useState('');
  const templates = useLiveQuery(getDailyChecklistTemplates, []) ?? [];
  const draftRef = useRef(draft);
  const tasksRef = useRef(tasks);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const dragRef = useRef<{ id: string; pointerId: number; startY: number; started: boolean } | null>(null);
  const saveTimer = useRef<number | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  tasksRef.current = tasks;

  useEffect(() => {
    if (open) {
      const current = tasksRef.current.map((task) => ({ ...task }));
      draftRef.current = current;
      setDraft(current);
      setError('');
      setSaveStatus('saved');
      setSelectedTemplateId('');
      setTemplateName('');
      setTemplateStatus('');
    }
  }, [open]);

  useEffect(() => () => {
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
  }, []);

  function persist(next: DailyChecklistTask[]): Promise<boolean> {
    const snapshot = next.map((task) => ({ ...task }));
    setSaveStatus('saving');
    const queued = saveQueue.current.catch(() => {}).then(() => onSave(snapshot));
    saveQueue.current = queued;
    return queued.then(
      () => {
        if (JSON.stringify(draftRef.current) === JSON.stringify(snapshot)) setSaveStatus('saved');
        setError('');
        return true;
      },
      (reason: unknown) => {
        setError(`Couldn't save the list: ${reason instanceof Error ? reason.message : String(reason)}`);
        setSaveStatus('error');
        return false;
      },
    );
  }

  function scheduleSave(next: DailyChecklistTask[]) {
    if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = null;
      void persist(next);
    }, 350);
  }

  function commitDraft(next: DailyChecklistTask[]) {
    draftRef.current = next;
    setDraft(next);
    setSaveStatus('saving');
    scheduleSave(next);
  }

  function updateTask(id: string, update: Partial<DailyChecklistTask>) {
    commitDraft(draftRef.current.map((task) => task.id === id ? { ...task, ...update } : task));
  }

  function moveTask(from: number, to: number) {
    const current = draftRef.current;
    if (to < 0 || to >= current.length || from === to) return;
    const next = [...current];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    commitDraft(next);
  }

  function onDragStart(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { id, pointerId: event.pointerId, startY: event.clientY, started: false };
  }

  function onDragMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.started && Math.abs(event.clientY - drag.startY) < 6) return;
    drag.started = true;
    setDraggingId(drag.id);

    const current = draftRef.current;
    const from = current.findIndex((task) => task.id === drag.id);
    if (from < 0) return;
    let insertAt = current.findIndex((task) => {
      const rect = rowRefs.current.get(task.id)?.getBoundingClientRect();
      return rect ? event.clientY < rect.top + rect.height / 2 : false;
    });
    if (insertAt < 0) insertAt = current.length;
    if (insertAt > from) insertAt--;
    if (insertAt === from) return;

    const next = [...current];
    const [item] = next.splice(from, 1);
    next.splice(insertAt, 0, item);
    commitDraft(next);
  }

  function onDragEnd(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDraggingId(null);
    if (saveTimer.current != null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (drag.started) void persist(draftRef.current);
  }

  async function closeEditor() {
    if (saveTimer.current != null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    if (await persist(draftRef.current)) onClose();
  }

  function addTask() {
    commitDraft([...draftRef.current, createCustomDailyTask()]);
  }

  function removeTask(id: string) {
    commitDraft(draftRef.current.filter((task) => task.id !== id));
  }

  function resetTasks() {
    commitDraft(DEFAULT_DAILY_TASKS.map((task) => ({ ...task })));
  }

  function selectTemplate(id: string) {
    setSelectedTemplateId(id);
    setTemplateStatus('');
    const template = templates.find((item) => item.id === id);
    setTemplateName(template?.name ?? '');
  }

  function applyTemplate() {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) {
      setTemplateStatus('Choose a template first.');
      return;
    }
    commitDraft(template.tasks.map((task) => ({ ...task })));
    setTemplateStatus(`Template “${template.name}” applied.`);
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) {
      setTemplateStatus('Enter a template name.');
      return;
    }
    if (draftRef.current.length === 0) {
      setTemplateStatus('A template must contain at least one task.');
      return;
    }
    try {
      const id = selectedTemplateId || uid();
      await saveDailyChecklistTemplate({ id, name, tasks: draftRef.current });
      setSelectedTemplateId(id);
      setTemplateName(name);
      setTemplateStatus(`Template “${name}” saved.`);
    } catch (reason) {
      setTemplateStatus(`Couldn't save template: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }

  async function deleteTemplate() {
    const template = templates.find((item) => item.id === selectedTemplateId);
    if (!template) return;
    if (!confirm(`Delete the “${template.name}” template?`)) return;
    await deleteDailyChecklistTemplate(template.id);
    setSelectedTemplateId('');
    setTemplateName('');
    setTemplateStatus(`Template “${template.name}” deleted.`);
  }

  function onHandleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'ArrowUp' && index > 0) {
      event.preventDefault();
      moveTask(index, index - 1);
    } else if (event.key === 'ArrowDown' && index < draftRef.current.length - 1) {
      event.preventDefault();
      moveTask(index, index + 1);
    }
  }

  return (
    <Sheet open={open} title="Edit today's list" onClose={() => void closeEditor()} tall>
      <p className="muted small">Drag the handle to reorder. Changes save automatically and apply to future days.</p>
      <section className="daily-template card">
        <strong>Templates</strong>
        <div className="daily-template-row">
          <select
            value={selectedTemplateId}
            onChange={(event) => selectTemplate(event.target.value)}
            aria-label="Choose a task template"
          >
            <option value="">Choose template</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>{template.name}</option>
            ))}
          </select>
          <button className="btn btn-ghost btn-small" onClick={applyTemplate} disabled={!selectedTemplateId}>
            Apply
          </button>
        </div>
        <div className="daily-template-row">
          <input
            value={templateName}
            maxLength={60}
            onChange={(event) => setTemplateName(event.target.value)}
            placeholder="Template name"
            aria-label="Template name"
          />
          <button className="btn btn-accent btn-small" onClick={() => void saveTemplate()}>
            Save template
          </button>
        </div>
        <div className="daily-template-actions">
          <button
            className="link-btn"
            onClick={() => {
              setSelectedTemplateId('');
              setTemplateName('');
              setTemplateStatus('');
            }}
          >
            New template
          </button>
          {selectedTemplateId && (
            <button className="link-btn danger" onClick={() => void deleteTemplate()}>
              Delete template
            </button>
          )}
        </div>
        {templateStatus && <p className="muted small" role="status">{templateStatus}</p>}
      </section>
      <div className="daily-editor-list">
        {draft.map((task, index) => (
          <div
            className={`daily-editor-row ${draggingId === task.id ? 'is-dragging' : ''}`}
            key={task.id}
            ref={(element) => {
              if (element) rowRefs.current.set(task.id, element);
              else rowRefs.current.delete(task.id);
            }}
          >
            <button
              className="daily-drag-handle"
              onPointerDown={(event) => onDragStart(event, task.id)}
              onPointerMove={onDragMove}
              onPointerUp={onDragEnd}
              onPointerCancel={onDragEnd}
              onLostPointerCapture={onDragEnd}
              onKeyDown={(event) => onHandleKeyDown(event, index)}
              aria-label={`Drag ${task.label} to reorder`}
              aria-roledescription="sortable item"
              title="Drag to reorder"
            >
              <Icon name="grip" size={18} />
            </button>
            <input
              type="checkbox"
              checked={task.enabled}
              onChange={(event) => updateTask(task.id, { enabled: event.target.checked })}
              aria-label={`Show ${task.label}`}
            />
            <div className="daily-editor-fields">
              <input
                value={task.label}
                maxLength={80}
                onChange={(event) => updateTask(task.id, { label: event.target.value })}
                aria-label={`Name for ${task.label}`}
              />
              {task.type === 'steps' && (
                <label className="daily-goal">
                  Step goal
                  <input
                    type="number"
                    min="1"
                    value={task.target ?? 10_000}
                    onChange={(event) => updateTask(task.id, { target: Number(event.target.value) })}
                  />
                </label>
              )}
            </div>
            <div className="daily-editor-actions">
              <button
                className="icon-btn danger"
                onClick={() => removeTask(task.id)}
                aria-label={`Delete ${task.label}`}
              >
                <Icon name="trash" size={18} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <button className="btn btn-block btn-ghost" onClick={addTask}>
        <Icon name="plus" size={16} /> Add task
      </button>
      <button className="btn btn-block btn-text" onClick={resetTasks}>
        Reset to default list
      </button>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="daily-editor-footer muted small" role="status">
        {saveStatus === 'saving' ? 'Saving changes…' : saveStatus === 'error' ? "Couldn't save changes" : 'All changes saved'}
      </div>
    </Sheet>
  );
}
