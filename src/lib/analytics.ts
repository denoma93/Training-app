import type { Exercise, Workout, WorkoutSet } from './db';
import { CATALOG, type CatalogExercise } from './catalog';
import { e1rm } from './stats';
import { findPRs, isStalled, sessionBest, type PRKind } from './progression';
import { cleanVariant, variantKey, variantLabel, type Variant } from './variations';
import { workoutDurationMs } from './workoutTiming';

const DAY = 86400000;

/** Weekly working-set targets per muscle group (roughly the 10–20 sets/week hypertrophy guideline, scaled for small muscles). */
export const MUSCLE_TARGETS: Record<string, number> = {
  Chest: 10,
  Back: 12,
  Shoulders: 8,
  Legs: 12,
  Glutes: 6,
  Biceps: 6,
  Triceps: 6,
  Core: 6,
};
export const MAJOR_MUSCLES = Object.keys(MUSCLE_TARGETS);

/** How a set counts toward muscle groups. Compound "Full body" work is split. */
export function muscleShare(muscle: string): [string, number][] {
  if (muscle === 'Full body') return [['Legs', 0.5], ['Back', 0.5], ['Glutes', 0.5]];
  return MUSCLE_TARGETS[muscle] != null ? [[muscle, 1]] : [];
}

export interface Data {
  workouts: Workout[];
  sets: WorkoutSet[];
  exercises: Exercise[];
}

const working = (s: WorkoutSet) => s.done && !s.warmup;

export function startOfWeek(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day);
  return d.getTime();
}

// ---------- Volume & frequency ----------

export function muscleSets(data: Data, since: number, until = Infinity): Record<string, number> {
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  const out: Record<string, number> = Object.fromEntries(MAJOR_MUSCLES.map((m) => [m, 0]));
  for (const s of data.sets) {
    if (!working(s) || s.performedAt < since || s.performedAt >= until) continue;
    const ex = byId.get(s.exerciseId);
    if (!ex) continue;
    for (const [m, f] of muscleShare(ex.muscle)) out[m] += f;
  }
  return out;
}

export function lastTrained(data: Data): Record<string, number | undefined> {
  const byId = new Map(data.exercises.map((e) => [e.id, e]));
  const out: Record<string, number | undefined> = {};
  for (const s of data.sets) {
    if (!working(s)) continue;
    const ex = byId.get(s.exerciseId);
    if (!ex) continue;
    for (const [m] of muscleShare(ex.muscle)) out[m] = Math.max(out[m] ?? 0, s.performedAt);
  }
  return out;
}

export interface WeekStat {
  weekStart: number;
  workouts: number;
  minutes: number;
  sets: number;
  volume: number;
}

export function weeklyStats(data: Data, weeks: number, now = Date.now()): WeekStat[] {
  const first = startOfWeek(now) - (weeks - 1) * 7 * DAY;
  const out: WeekStat[] = Array.from({ length: weeks }, (_, i) => ({
    weekStart: first + i * 7 * DAY,
    workouts: 0,
    minutes: 0,
    sets: 0,
    volume: 0,
  }));
  const idx = (ts: number) => Math.round((startOfWeek(ts) - first) / (7 * DAY));
  for (const w of data.workouts) {
    if (!w.endedAt) continue;
    const i = idx(w.startedAt);
    if (i < 0 || i >= weeks) continue;
    out[i].workouts++;
    out[i].minutes += workoutDurationMs(w) / 60000;
  }
  for (const s of data.sets) {
    if (!working(s)) continue;
    const i = idx(s.performedAt);
    if (i < 0 || i >= weeks) continue;
    out[i].sets++;
    out[i].volume += (s.weight ?? 0) * (s.reps ?? 0);
  }
  return out;
}

/** Consecutive weeks (up to this week, or last week if this week is still empty) with at least one workout. */
export function weekStreak(data: Data, now = Date.now()): number {
  const weeks = new Set(data.workouts.filter((w) => w.endedAt).map((w) => startOfWeek(w.startedAt)));
  let wk = startOfWeek(now);
  if (!weeks.has(wk)) wk -= 7 * DAY;
  let n = 0;
  while (weeks.has(wk)) {
    n++;
    wk = startOfWeek(wk - 3 * DAY);
  }
  return n;
}

// ---------- Per-exercise trends & PRs ----------

export type TrendStatus = 'progressing' | 'stalled' | 'declining' | 'steady' | 'new';

export interface ExerciseTrend {
  exercise: Exercise;
  /** The variation (grip, width…) this trend is for; each variation is tracked as its own lift. */
  variant: Variant;
  variantKey: string;
  /** "Lat Pulldown · Wide" */
  label: string;
  sessions: number;
  lastDate: number;
  bestE1rm: number;
  currentE1rm: number;
  /** % change of best est. 1RM in the last 30 days vs the 30 days before */
  change30: number | null;
  status: TrendStatus;
}

function sessionsByExercise(data: Data): Map<string, { date: number; sets: WorkoutSet[] }[]> {
  const map = new Map<string, Map<string, { date: number; sets: WorkoutSet[] }>>();
  for (const s of data.sets) {
    if (!s.done) continue;
    let byW = map.get(s.exerciseId);
    if (!byW) map.set(s.exerciseId, (byW = new Map()));
    let sess = byW.get(s.workoutId);
    if (!sess) byW.set(s.workoutId, (sess = { date: s.performedAt, sets: [] }));
    sess.sets.push(s);
  }
  const out = new Map<string, { date: number; sets: WorkoutSet[] }[]>();
  for (const [id, byW] of map) {
    const list = [...byW.values()].sort((a, b) => b.date - a.date);
    list.forEach((l) => l.sets.sort((a, b) => a.order - b.order));
    out.set(id, list);
  }
  return out;
}

/** Sessions per exercise, split by variation: each grip/width/attachment combo is its own lift. */
function sessionsByVariant(data: Data) {
  const variants = new Map(data.workouts.map((w) => [w.id, w.exerciseVariants]));
  const byEx = new Map(data.exercises.map((e) => [e.id, e]));
  const out: { exercise: Exercise; variant: Variant; variantKey: string; label: string; list: { date: number; sets: WorkoutSet[] }[] }[] = [];
  for (const [id, list] of sessionsByExercise(data)) {
    const exercise = byEx.get(id);
    if (!exercise) continue;
    const groups = new Map<string, { variant: Variant; list: typeof list }>();
    for (const sess of list) {
      const variant = cleanVariant(variants.get(sess.sets[0].workoutId)?.[id]);
      const k = variantKey(variant);
      const g = groups.get(k) ?? { variant, list: [] };
      g.list.push(sess);
      groups.set(k, g);
    }
    for (const [k, g] of groups) {
      const v = variantLabel(g.variant);
      out.push({ exercise, variant: g.variant, variantKey: k, label: v ? `${exercise.name} · ${v}` : exercise.name, list: g.list });
    }
  }
  return out;
}

export function exerciseTrends(data: Data, now = Date.now()): ExerciseTrend[] {
  const out: ExerciseTrend[] = [];
  for (const { exercise: ex, variant, variantKey: vk, label, list } of sessionsByVariant(data)) {
    if (!list.length) continue;
    const bests = list.map((l) => ({ date: l.date, best: sessionBest(l.sets)?.e1rm ?? 0 }));
    if (bests.every((b) => b.best === 0)) continue;
    const bestE1rm = Math.max(...bests.map((b) => b.best));
    const recent = bests.filter((b) => b.date >= now - 30 * DAY).map((b) => b.best);
    const before = bests.filter((b) => b.date < now - 30 * DAY && b.date >= now - 60 * DAY).map((b) => b.best);
    const change30 = recent.length && before.length ? (Math.max(...recent) / Math.max(...before) - 1) * 100 : null;
    let status: TrendStatus;
    if (list.length < 3) status = 'new';
    else if (isStalled(list.map((l) => l.sets))) status = 'stalled';
    else {
      const last3 = bests.slice(0, 3).map((b) => b.best);
      const older = Math.max(...bests.slice(3).map((b) => b.best), 0);
      if (older && Math.max(...last3) > older + 0.01) status = 'progressing';
      else if (older && Math.max(...last3) < older * 0.95) status = 'declining';
      else status = bests[0].best > bests[bests.length - 1].best ? 'progressing' : 'steady';
    }
    out.push({ exercise: ex, variant, variantKey: vk, label, sessions: list.length, lastDate: list[0].date, bestE1rm, currentE1rm: bests[0].best, change30, status });
  }
  return out.sort((a, b) => b.sessions - a.sessions || b.bestE1rm - a.bestE1rm);
}

export interface PREvent {
  exercise: Exercise;
  /** "Lat Pulldown · Wide": records are kept per variation. */
  label: string;
  set: WorkoutSet;
  kinds: PRKind[];
  date: number;
}

export function prTimeline(data: Data): PREvent[] {
  const out: PREvent[] = [];
  for (const { exercise: ex, label, list } of sessionsByVariant(data)) {
    const chrono = [...list].reverse();
    const prior: WorkoutSet[] = [];
    for (const sess of chrono) {
      for (const [setId, kinds] of findPRs(prior, sess.sets)) {
        out.push({ exercise: ex, label, set: sess.sets.find((s) => s.id === setId)!, kinds, date: sess.date });
      }
      prior.push(...sess.sets);
    }
  }
  return out.sort((a, b) => b.date - a.date);
}

// ---------- Recommendations ----------

export interface SuggestedItem {
  name: string;
  muscle: string;
  equipment?: string;
  exerciseId?: string;
}

export interface WorkoutSuggestion {
  title: string;
  muscles: string[];
  reason: string;
  items: SuggestedItem[];
}

/** Behind-ness of each muscle: share of weekly target still missing, boosted by days since last trained. */
export function muscleNeeds(data: Data, now = Date.now()) {
  const week = muscleSets(data, now - 7 * DAY);
  const last = lastTrained(data);
  return MAJOR_MUSCLES.map((m) => {
    const target = MUSCLE_TARGETS[m];
    const done = week[m];
    const daysSince = last[m] ? (now - last[m]!) / DAY : Infinity;
    const recovering = daysSince < 2 && done >= 4;
    const deficit = Math.max(0, target - done) / target;
    const score = recovering ? -1 : deficit + Math.min(daysSince, 14) / 14;
    return { muscle: m, target, done, daysSince, recovering, score };
  }).sort((a, b) => b.score - a.score);
}

const PAIRS: Record<string, string[]> = {
  Chest: ['Triceps', 'Shoulders'],
  Back: ['Biceps'],
  Shoulders: ['Triceps', 'Chest'],
  Legs: ['Glutes', 'Core'],
  Glutes: ['Legs', 'Core'],
  Biceps: ['Back'],
  Triceps: ['Chest'],
  Core: ['Legs'],
};

/** Suggest the next session: the most neglected muscle group plus compatible groups that are also behind. */
export function suggestNextWorkout(data: Data, now = Date.now(), catalog: CatalogExercise[] = CATALOG): WorkoutSuggestion {
  const needs = muscleNeeds(data, now);
  const needBy = new Map(needs.map((n) => [n.muscle, n]));
  const lead = needs[0].muscle;
  const muscles = [lead];
  for (const m of PAIRS[lead] ?? []) {
    const n = needBy.get(m)!;
    if (!n.recovering && muscles.length < 3 && n.score > 0.3) muscles.push(m);
  }
  if (muscles.length === 1) {
    const next = needs.find((n) => n.muscle !== lead && !n.recovering);
    if (next) muscles.push(next.muscle);
  }

  const sessions = sessionsByExercise(data);
  const used = (id: string) => sessions.get(id)?.length ?? 0;
  const lastDone = (id: string) => sessions.get(id)?.[0]?.date ?? 0;
  const perMuscle = (m: string) => (m === lead ? (['Legs', 'Back', 'Chest'].includes(m) ? 3 : 2) : ['Legs', 'Back', 'Chest'].includes(m) ? 2 : 1);

  const items: SuggestedItem[] = [];
  for (const m of muscles) {
    const mine = data.exercises
      .filter((e) => e.muscle === m && now - lastDone(e.id) > 2 * DAY)
      .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || used(b.id) - used(a.id));
    const pick: SuggestedItem[] = mine
      .filter((e) => e.favorite || used(e.id) > 0)
      .slice(0, perMuscle(m))
      .map((e) => ({ name: e.name, muscle: e.muscle, equipment: e.equipment, exerciseId: e.id }));
    // Fill with well-known exercises (from the user's list first, then the catalog), varying equipment.
    const names = new Set(pick.map((p) => p.name.toLowerCase()));
    const pool: SuggestedItem[] = [
      ...mine.map((e) => ({ name: e.name, muscle: e.muscle, equipment: e.equipment, exerciseId: e.id })),
      ...catalog.filter((c) => c.muscle === m).map((c) => ({ ...c, exerciseId: data.exercises.find((e) => e.name.toLowerCase() === c.name.toLowerCase())?.id })),
    ];
    for (const p of pool) {
      if (pick.length >= perMuscle(m)) break;
      if (names.has(p.name.toLowerCase())) continue;
      if (pick.some((x) => x.equipment && x.equipment === p.equipment) && pool.some((q) => !names.has(q.name.toLowerCase()) && q.equipment !== p.equipment && !pick.some((x) => x.equipment === q.equipment))) continue;
      names.add(p.name.toLowerCase());
      pick.push(p);
    }
    items.push(...pick);
  }

  const n = needBy.get(lead)!;
  const reason =
    n.daysSince === Infinity
      ? `You haven't trained ${lead.toLowerCase()} yet`
      : `${lead}: ${fmt(n.done)}/${n.target} sets this week, last trained ${Math.floor(n.daysSince)} days ago`;
  return { title: muscles.join(' & '), muscles, reason, items };
}

export interface Insight {
  tone: 'good' | 'warn' | 'tip';
  title: string;
  detail: string;
  exerciseId?: string;
  muscle?: string;
}

export function insights(data: Data, now = Date.now(), opts: { skipNeglected?: boolean } = {}): Insight[] {
  const out: Insight[] = [];
  const finished = data.workouts.filter((w) => w.endedAt);
  if (!finished.length) {
    out.push({ tone: 'tip', title: 'Log your first workout', detail: 'Stats, PRs and suggestions appear once you have some history.' });
    return out;
  }

  const thisWeek = finished.filter((w) => w.startedAt >= now - 7 * DAY).length;
  if (thisWeek === 0) out.push({ tone: 'warn', title: 'No workouts in the last 7 days', detail: 'Even one short session keeps your progress going.' });
  else if (thisWeek < 3) out.push({ tone: 'tip', title: `${thisWeek} workout${thisWeek > 1 ? 's' : ''} in the last 7 days`, detail: 'Training each muscle about twice a week (3–4 sessions) tends to build strength and size faster.' });
  else out.push({ tone: 'good', title: `${thisWeek} workouts in the last 7 days`, detail: 'Training each muscle about twice a week (3–4 sessions) tends to build strength and size faster.' });

  const needs = muscleNeeds(data, now);
  const neglected = opts.skipNeglected ? [] : needs.filter((n) => n.daysSince > 7 || n.done < n.target / 2);
  for (const n of neglected.slice(0, 3)) {
    out.push({
      tone: 'warn',
      muscle: n.muscle,
      title: n.daysSince === Infinity ? `${n.muscle} not trained yet` : `${n.muscle} is behind`,
      detail:
        n.daysSince === Infinity
          ? `Add some ${n.muscle.toLowerCase()} work for a balanced body. Aim for ~${n.target} sets a week.`
          : `${fmt(n.done)} of ~${n.target} sets this week, last trained ${Math.floor(n.daysSince)} days ago.`,
    });
  }

  const wk = muscleSets(data, now - 28 * DAY);
  const push = wk.Chest + wk.Shoulders + wk.Triceps;
  const pull = wk.Back + wk.Biceps;
  if (push + pull >= 12) {
    if (push > pull * 1.5)
      out.push({ tone: 'tip', title: 'More pushing than pulling', detail: `Last 4 weeks: ${fmt(push)} push vs ${fmt(pull)} pull sets. Add rows or pull-ups to balance your shoulders and posture.`, muscle: 'Back' });
    else if (pull > push * 1.5)
      out.push({ tone: 'tip', title: 'More pulling than pushing', detail: `Last 4 weeks: ${fmt(pull)} pull vs ${fmt(push)} push sets. Add some presses.`, muscle: 'Chest' });
  }
  const upper = push + pull;
  if (upper >= 12 && wk.Legs + wk.Glutes < upper * 0.4)
    out.push({ tone: 'tip', title: 'Upper body is getting most of the work', detail: `Last 4 weeks: ${fmt(upper)} upper vs ${fmt(wk.Legs + wk.Glutes)} leg/glute sets.`, muscle: 'Legs' });

  const trends = exerciseTrends(data, now);
  const stalled = trends.filter((t) => t.status === 'stalled');
  if (stalled.length === 1) {
    out.push({
      tone: 'warn',
      exerciseId: stalled[0].exercise.id,
      title: `${stalled[0].label} has stalled`,
      detail: 'No new best in 3 sessions. The app will suggest a ~10% deload next time. Also check sleep, food and rest between sets, or try a variation.',
    });
  } else if (stalled.length > 1) {
    out.push({
      tone: 'warn',
      title: `${stalled.length} lifts have stalled`,
      detail: `${stalled.map((t) => t.label).join(', ')}: no new best in 3 sessions. The app suggests a ~10% deload on these next time. Also check sleep, food and rest, or swap in a variation.`,
    });
  }
  for (const t of trends.filter((t) => t.status === 'progressing' && t.change30 != null && t.change30 > 2).slice(0, 2)) {
    out.push({ tone: 'good', exerciseId: t.exercise.id, title: `${t.label} up ${t.change30!.toFixed(0)}%`, detail: 'Estimated 1RM vs the month before. Progressive overload is working.' });
  }

  const recentPRs = prTimeline(data).filter((p) => p.date >= now - 7 * DAY);
  if (recentPRs.length) out.push({ tone: 'good', title: `${recentPRs.length} PR${recentPRs.length > 1 ? 's' : ''} this week`, detail: [...new Set(recentPRs.map((p) => p.label))].slice(0, 4).join(', ') });

  return out;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export { e1rm };
