import { db } from './db';
import type { DailyChecklistTask } from './dailyChecklist';
import type { WeeklyPlan } from './weeklyPlan';

export type SeasonPhase = 'on-prep' | 'reverse' | 'off-season';

export interface SeasonConfig {
  checklistTasks: DailyChecklistTask[];
  weeklyPlan: WeeklyPlan | null;
}

export interface SeasonProfile extends SeasonConfig {
  id: string;
  name: string;
  phase: SeasonPhase;
  startedOn: string;
  competitionDate?: string;
  plannedWeeks?: number;
  extensionWeeks: number;
}

export interface SeasonState {
  profiles: SeasonProfile[];
  activeSeasonId: string | null;
  noSeasonConfig: SeasonConfig | null;
}

export const SEASON_STATE_KEY = 'seasonState';
const TASK_TYPES = ['weight', 'meal', 'gym', 'cardio', 'steps', 'other', 'check'];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isDayKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function normalizeTasks(value: unknown): DailyChecklistTask[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((item): DailyChecklistTask[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      typeof item.label !== 'string' ||
      !item.label.trim() ||
      typeof item.type !== 'string' ||
      !TASK_TYPES.includes(item.type) ||
      typeof item.enabled !== 'boolean'
    ) return [];
    ids.add(item.id);
    return [{
      id: item.id,
      label: item.label,
      type: item.type as DailyChecklistTask['type'],
      enabled: item.enabled,
      ...(typeof item.target === 'number' && Number.isFinite(item.target) ? { target: item.target } : {}),
    }];
  });
}

function isWeeklyPlan(value: unknown): value is WeeklyPlan {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    Array.isArray(value.workouts) &&
    isRecord(value.gymDays) &&
    isRecord(value.cardioDays);
}

function normalizeConfig(value: unknown): SeasonConfig | null {
  if (!isRecord(value) || !Array.isArray(value.checklistTasks)) return null;
  const workouts = value.weeklyPlan === null || value.weeklyPlan === undefined
    ? null
    : isWeeklyPlan(value.weeklyPlan) ? value.weeklyPlan : null;
  return { checklistTasks: normalizeTasks(value.checklistTasks), weeklyPlan: workouts };
}

function normalizeProfile(value: unknown): SeasonProfile | null {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !value.id ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 60 ||
    (value.phase !== 'on-prep' && value.phase !== 'reverse' && value.phase !== 'off-season') ||
    !isDayKey(value.startedOn)
  ) return null;
  const config = normalizeConfig(value);
  if (!config) return null;
  if (value.phase === 'on-prep' && !isDayKey(value.competitionDate)) return null;
  if (
    value.phase === 'reverse' &&
    (!Number.isInteger(value.plannedWeeks) || (value.plannedWeeks as number) < 1 || (value.plannedWeeks as number) > 104)
  ) return null;
  const extensionWeeks = Number.isInteger(value.extensionWeeks) && (value.extensionWeeks as number) >= 0
    ? value.extensionWeeks as number
    : 0;
  return {
    ...config,
    id: value.id,
    name: value.name.trim(),
    phase: value.phase,
    startedOn: value.startedOn,
    ...(value.phase === 'on-prep' ? { competitionDate: value.competitionDate as string } : {}),
    ...(value.phase === 'reverse' ? { plannedWeeks: value.plannedWeeks as number } : {}),
    extensionWeeks,
  };
}

export function normalizeSeasonState(value: unknown): SeasonState {
  if (!isRecord(value)) return { profiles: [], activeSeasonId: null, noSeasonConfig: null };
  const profiles = Array.isArray(value.profiles)
    ? value.profiles.flatMap((item): SeasonProfile[] => {
        const profile = normalizeProfile(item);
        return profile ? [profile] : [];
      })
    : [];
  const activeSeasonId = typeof value.activeSeasonId === 'string' && profiles.some((profile) => profile.id === value.activeSeasonId)
    ? value.activeSeasonId
    : null;
  return {
    profiles,
    activeSeasonId,
    noSeasonConfig: normalizeConfig(value.noSeasonConfig),
  };
}

export async function getSeasonState(): Promise<SeasonState> {
  return normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
}

export async function syncSeasonConfig(update: Partial<SeasonConfig>): Promise<void> {
  const row = await db.settings.get(SEASON_STATE_KEY);
  if (!row) return;
  const state = normalizeSeasonState(row.value);
  const active = state.profiles.find((profile) => profile.id === state.activeSeasonId);
  if (active) {
    state.profiles = state.profiles.map((profile) => profile.id === active.id
      ? { ...profile, ...update }
      : profile);
  } else if (state.noSeasonConfig) {
    state.noSeasonConfig = { ...state.noSeasonConfig, ...update };
  } else {
    return;
  }
  await db.settings.put({ key: SEASON_STATE_KEY, value: state });
}

