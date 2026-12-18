import type { Exercise, Workout } from './db';

/**
 * Exercise variations: grip, cable attachment, width, bench angle, stance… picked per session.
 * The chosen variation is stored on the workout (like per-exercise notes), so one exercise keeps a
 * single history, while "last time", progression targets and PRs prefer sessions done the same way.
 */
export type Variant = Record<string, string>;

export interface VariationDim {
  key: string;
  label: string;
  options: string[];
}

export const DIMENSIONS: VariationDim[] = [
  {
    key: 'attachment',
    label: 'Attachment',
    options: ['Straight bar', 'Rope', 'V-handle', 'D-handle', 'Wide lat bar', 'EZ bar', 'MAG grip', 'Ankle strap'],
  },
  { key: 'grip', label: 'Grip', options: ['Overhand', 'Underhand', 'Neutral', 'Mixed', 'Hook'] },
  { key: 'width', label: 'Width', options: ['Close', 'Shoulder', 'Wide'] },
  { key: 'angle', label: 'Bench', options: ['Flat', 'Low incline', 'Incline', 'Decline'] },
  { key: 'height', label: 'Pulley', options: ['Low', 'Mid', 'High'] },
  { key: 'stance', label: 'Stance', options: ['Narrow', 'Hip-width', 'Wide', 'Sumo', 'Staggered'] },
  { key: 'position', label: 'Position', options: ['Standing', 'Seated', 'Kneeling', 'Lying', 'Half-kneeling'] },
  { key: 'side', label: 'Sides', options: ['Both', 'Single-arm', 'Single-leg', 'Alternating'] },
];

export const DIM_BY_KEY = new Map(DIMENSIONS.map((d) => [d.key, d]));

const has = (name: string, re: RegExp) => re.test(name.toLowerCase());

type ExLike = Pick<Exercise, 'name' | 'equipment' | 'muscle'>;

const isLegs = (ex: ExLike) =>
  ['Legs', 'Glutes'].includes(ex.muscle) ||
  has(ex.name, /squat|leg press|lunge|step-up|calf|hip thrust|glute|leg curl|leg extension|hamstring|adduct|abduct|nordic/);
const isDeadliftish = (n: string) => has(n, /deadlift|rdl|rack pull|shrug|clean|snatch|farmer/);

/**
 * Which variation pickers an exercise shows when the user hasn't chosen: guessed from equipment and
 * name. Only the ones that actually change the lift (width on a lat pulldown, attachment on a cable
 * pushdown) are suggested; the rest can still be switched on per exercise.
 */
export function defaultDims(ex: ExLike): string[] {
  const n = ex.name;
  const legs = isLegs(ex);
  const pull = has(n, /pull-?up|chin|pulldown|row|pullover/);
  // Bench angle only for free-weight bench work whose name doesn't already fix the angle.
  const benchy = has(n, /bench press|fly|dumbbell press|chest press/) && !has(n, /incline|decline|smith|close-grip|machine/);
  const fixedGrip = has(n, /close-grip|wide-grip|neutral-grip|reverse|hammer|chin-up/);
  const out = new Set<string>();

  switch (ex.equipment) {
    case 'Cable':
      if (!has(n, /fly|crossover/)) out.add('attachment');
      if (has(n, /pulldown|row/)) out.add('grip').add('width');
      if (has(n, /fly|crossover|raise|kickback|woodchop|pallof/)) out.add('height');
      if (has(n, /row|raise|curl|kickback|extension|pushdown/) && !has(n, /pulldown/)) out.add('side');
      break;
    case 'Barbell':
      if (isDeadliftish(n)) out.add('stance').add('grip');
      else if (legs || has(n, /good morning/)) out.add('stance');
      else if (has(n, /row/)) out.add('grip').add('width');
      else if (has(n, /curl/)) out.add('grip');
      else if (has(n, /bench|press/)) out.add('width');
      break;
    case 'Dumbbell':
      if (legs) out.add('stance');
      else {
        if (has(n, /curl|press|row/) && !has(n, /hammer|arnold/)) out.add('grip');
        if (has(n, /row|curl|raise|extension|kickback/)) out.add('side');
      }
      break;
    case 'Machine':
      if (has(n, /leg press|hack|pendulum|calf|squat/)) out.add('stance');
      else if (pull) out.add('grip').add('width');
      if (has(n, /row|leg press|leg curl|leg extension/)) out.add('side');
      break;
    case 'Bodyweight':
      if (pull) out.add('grip').add('width');
      else if (has(n, /push-?up/)) out.add('width');
      else if (has(n, /squat|lunge|calf/)) out.add('stance').add('side');
      break;
    case 'Kettlebell':
      if (has(n, /swing|row|press|snatch|clean/)) out.add('side');
      break;
  }
  if (fixedGrip) out.delete('grip');
  if (benchy && (ex.equipment === 'Barbell' || ex.equipment === 'Dumbbell')) out.add('angle');
  if (has(n, /curl|extension|raise|shoulder press|overhead press|arnold/) && !legs && ex.equipment !== 'Machine') out.add('position');
  return DIMENSIONS.map((d) => d.key).filter((k) => out.has(k));
}

export function dimsFor(ex: Exercise): string[] {
  return ex.variationDims ?? defaultDims(ex);
}

/** The built-in options that make sense for this exercise (no hook grip on a bench press). */
export function sensibleOptions(ex: ExLike, key: string): string[] {
  const n = ex.name;
  const legs = isLegs(ex);
  const all = DIM_BY_KEY.get(key)?.options ?? [];
  const drop = new Set<string>();
  switch (key) {
    case 'grip':
      if (!isDeadliftish(n)) drop.add('Hook').add('Mixed');
      if (has(n, /bench|press|dip|push/)) drop.add('Underhand');
      if (has(n, /curl/)) drop.add('Mixed');
      break;
    case 'side':
      if (legs) drop.add('Single-arm');
      else drop.add('Single-leg');
      if (ex.equipment === 'Barbell') drop.add('Single-arm').add('Alternating');
      break;
    case 'stance':
      if (!has(n, /deadlift|squat/)) drop.add('Sumo');
      if (has(n, /leg press|hack|calf/)) drop.add('Staggered');
      break;
    case 'attachment':
      if (has(n, /pulldown|pull-?down|row/)) drop.add('Ankle strap');
      if (has(n, /curl|pushdown|extension|raise|kickback|face pull/)) drop.add('Wide lat bar').add('MAG grip');
      if (!has(n, /kickback|raise|abduct|adduct|leg|glute/)) drop.add('Ankle strap');
      break;
    case 'position':
      if (!has(n, /extension|skull|curl/)) drop.add('Lying');
      break;
  }
  return all.filter((o) => !drop.has(o));
}

export function optionsFor(ex: Exercise, key: string): string[] {
  const base = sensibleOptions(ex, key);
  const custom = ex.customVariants?.[key] ?? [];
  return [...base, ...custom.filter((c) => !base.includes(c))];
}

/** True if every value set in `filter` matches `v` ({width: 'Wide'} matches {width: 'Wide', grip: 'Overhand'}). */
export function matchesFilter(v: Variant | undefined, filter: Variant): boolean {
  const c = cleanVariant(v);
  return Object.entries(cleanVariant(filter)).every(([k, val]) => c[k] === val);
}

export function parseVariantKey(key: string): Variant {
  const out: Variant = {};
  for (const part of key.split('|')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}

/** Drops empty values so {} and {grip: ''} compare equal. */
export function cleanVariant(v: Variant | undefined): Variant {
  const out: Variant = {};
  for (const d of DIMENSIONS) if (v?.[d.key]) out[d.key] = v[d.key];
  for (const [k, val] of Object.entries(v ?? {})) if (val && !(k in out)) out[k] = val;
  return out;
}

export function variantKey(v: Variant | undefined): string {
  const c = cleanVariant(v);
  return Object.keys(c)
    .sort()
    .map((k) => `${k}=${c[k]}`)
    .join('|');
}

export function sameVariant(a: Variant | undefined, b: Variant | undefined) {
  return variantKey(a) === variantKey(b);
}

export function variantOf(workout: Pick<Workout, 'exerciseVariants'>, exerciseId: string): Variant {
  return cleanVariant(workout.exerciseVariants?.[exerciseId]);
}

/** "Rope · Neutral · Single-arm" in the canonical dimension order. Empty string when no variation. */
export function variantLabel(v: Variant | undefined): string {
  const c = cleanVariant(v);
  return Object.values(c).join(' · ');
}

/**
 * Sessions to compare against: the ones done with the same variation, or every session when this
 * variation has never been done before (so a new grip still gets a sensible starting point).
 */
export function pickHistory<T extends { workout: Pick<Workout, 'exerciseVariants'> }>(
  history: T[],
  exerciseId: string,
  variant: Variant | undefined,
): { sessions: T[]; exact: boolean } {
  const key = variantKey(variant);
  const same = history.filter((h) => variantKey(h.workout.exerciseVariants?.[exerciseId]) === key);
  return same.length ? { sessions: same, exact: true } : { sessions: history, exact: false };
}

/** Distinct variations used in a history, most used first. */
export function variantsUsed(history: { workout: Pick<Workout, 'exerciseVariants'> }[], exerciseId: string) {
  const counts = new Map<string, { variant: Variant; count: number }>();
  for (const h of history) {
    const v = variantOf(h.workout, exerciseId);
    const k = variantKey(v);
    const e = counts.get(k) ?? { variant: v, count: 0 };
    e.count++;
    counts.set(k, e);
  }
  return [...counts.entries()].map(([key, e]) => ({ key, ...e })).sort((a, b) => b.count - a.count);
}
