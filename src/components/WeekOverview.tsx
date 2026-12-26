import { useLiveQuery } from 'dexie-react-hooks';
import {
  getDailyChecklistEntriesBetween,
  getDailyChecklistTasks,
  isoWeekNumber,
  scheduledDailyTasks,
  shiftLocalDayKey,
  weekLocalDayKeys,
  weekStartLocalDayKey,
} from '../lib/dailyChecklist';
import { getCurrentWeeklyPlan, weekdayForDate, workoutTemplateForDay } from '../lib/weeklyPlan';
import { Icon } from './Icon';

export function WeekOverview({
  today,
  weekStart,
  onWeekChange,
  onSelectDay,
}: {
  today: string;
  weekStart: string;
  onWeekChange: (date: string) => void;
  onSelectDay: (date: string) => void;
}) {
  const days = weekLocalDayKeys(weekStart);
  const data = useLiveQuery(async () => {
    const [entries, tasks, plan] = await Promise.all([
      getDailyChecklistEntriesBetween(days[0], days[6]),
      getDailyChecklistTasks(),
      getCurrentWeeklyPlan(),
    ]);
    return { entries, tasks, plan, weekStart };
  }, [weekStart]);
  const rangeFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <section className="week-overview">
      <header className="week-header">
        <div>
          <h1>Today</h1>
          <p className="muted small">Choose a day to see its tasks.</p>
        </div>
        <div className="week-navigation">
          <button className="icon-btn" aria-label="Previous week" onClick={() => onWeekChange(shiftLocalDayKey(weekStart, -7))}>
            <Icon name="chevronLeft" />
          </button>
          <strong>Week {isoWeekNumber(weekStart)}</strong>
          <button className="icon-btn" aria-label="Next week" onClick={() => onWeekChange(shiftLocalDayKey(weekStart, 7))}>
            <Icon name="chevronRight" />
          </button>
        </div>
      </header>
      <div className="week-range">
        <span className="muted small">{rangeFormat.format(new Date(`${days[0]}T12:00:00`))} – {rangeFormat.format(new Date(`${days[6]}T12:00:00`))}</span>
        {weekStart !== weekStartLocalDayKey(today) && (
          <button className="chip" onClick={() => onWeekChange(weekStartLocalDayKey(today))}>This week</button>
        )}
      </div>
      {data?.weekStart === weekStart ? (
        <div className="week-days">
          {days.map((day) => {
            const date = new Date(`${day}T12:00:00`);
            const weekday = weekdayForDate(day);
            const tasks = scheduledDailyTasks(data.tasks, data.plan, day);
            const entry = data.entries.find((item) => item.date === day);
            const completed = tasks.filter((task) => entry?.completedIds.includes(task.id)).length;
            const workoutId = data.plan?.gymDays[weekday];
            const workout = workoutTemplateForDay(data.plan, weekday);
            const cardio = data.plan?.cardioDays[weekday];
            const activities = [
              ...(workoutId ? [workout ? `Gym: ${workout.name}` : 'Gym: workout missing'] : []),
              ...(cardio ? [`Cardio: ${cardio.minutes} min`] : []),
            ];
            return (
              <button
                key={day}
                className={`week-day card ${day === today ? 'is-today' : ''}`}
                onClick={() => onSelectDay(day)}
                aria-current={day === today ? 'date' : undefined}
              >
                <span className="week-day-date">
                  <strong>{new Intl.DateTimeFormat('en-US', { weekday: 'short', day: 'numeric', month: 'short' }).format(date)}</strong>
                  {day === today && <span className="week-today">Today</span>}
                </span>
                <span className="week-day-details">
                  <span>{activities.length ? activities.join(' · ') : 'Rest day'}</span>
                  <span>{completed} of {tasks.length} done</span>
                </span>
                <Icon name="chevronRight" size={18} />
              </button>
            );
          })}
        </div>
      ) : <p className="muted small" role="status">Loading week…</p>}
      <p className="muted small week-plan-note">Tasks and training reflect your current checklist and plan.</p>
    </section>
  );
}
