import { db, uid } from './db';
import { getDailyChecklistTasks, DAILY_CHECKLIST_TASKS_KEY, localDayKey } from './dailyChecklist';
import { archiveWeeklyPlanSnapshot, CURRENT_WEEKLY_PLAN_KEY, getCurrentWeeklyPlan } from './weeklyPlan';
import {
  isDayKey,
  normalizeSeasonState,
  SEASON_STATE_KEY,
  type SeasonConfig,
  type SeasonPhase,
  type SeasonProfile,
} from './seasonStorage';

export type NewSeasonInput =
  | { phase: 'on-prep'; name: string; competitionDate: string }
  | { phase: 'reverse'; name: string; plannedWeeks: number }
  | { phase: 'off-season'; name: string };

function dayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

function dateFromDayNumber(dayNumberValue: number): string {
  const date = new Date(dayNumberValue * 86_400_000);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

async function currentConfig(): Promise<SeasonConfig> {
  const [checklistTasks, weeklyPlan] = await Promise.all([getDailyChecklistTasks(), getCurrentWeeklyPlan()]);
  return { checklistTasks, weeklyPlan };
}

function validateInput(input: NewSeasonInput, startedOn: string) {
  const name = input.name.trim();
  if (!name || name.length > 60) throw new Error('Phase name must be between 1 and 60 characters.');
  if (!isDayKey(startedOn)) throw new Error('The phase start date is invalid.');
  if (input.phase === 'on-prep') {
    if (!isDayKey(input.competitionDate) || input.competitionDate < startedOn) {
      throw new Error('Choose a competition date that is today or later.');
    }
  }
  if (input.phase === 'reverse' && (!Number.isInteger(input.plannedWeeks) || input.plannedWeeks < 1 || input.plannedWeeks > 104)) {
    throw new Error('Reverse duration must be between 1 and 104 weeks.');
  }
  return name;
}

export async function createAndActivateSeason(input: NewSeasonInput, startedOn = localDayKey()): Promise<SeasonProfile> {
  const name = validateInput(input, startedOn);
  return db.transaction('rw', db.settings, async () => {
    const config = await currentConfig();
    const profile: SeasonProfile = {
      ...config,
      id: uid(),
      name,
      phase: input.phase,
      startedOn,
      ...(input.phase === 'on-prep' ? { competitionDate: input.competitionDate } : {}),
      ...(input.phase === 'reverse' ? { plannedWeeks: input.plannedWeeks } : {}),
      extensionWeeks: 0,
    };
    const state = normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
    if (state.activeSeasonId && config.weeklyPlan) await archiveWeeklyPlanSnapshot(config.weeklyPlan);
    await db.settings.put({
      key: SEASON_STATE_KEY,
      value: {
        ...state,
        profiles: [...state.profiles, profile],
        activeSeasonId: profile.id,
        noSeasonConfig: state.activeSeasonId ? state.noSeasonConfig : config,
      },
    });
    return profile;
  });
}

export async function activateSeason(id: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const config = await currentConfig();
    const state = normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
    const profile = state.profiles.find((item) => item.id === id);
    if (!profile) throw new Error('The saved phase could not be found.');
    if (state.activeSeasonId && state.activeSeasonId !== id && config.weeklyPlan) {
      await archiveWeeklyPlanSnapshot(config.weeklyPlan);
    }
    const nextState = {
      ...state,
      activeSeasonId: profile.id,
      noSeasonConfig: state.activeSeasonId ? state.noSeasonConfig : state.noSeasonConfig ?? config,
    };
    await db.settings.put({ key: DAILY_CHECKLIST_TASKS_KEY, value: profile.checklistTasks });
    if (profile.weeklyPlan) {
      await db.settings.put({ key: CURRENT_WEEKLY_PLAN_KEY, value: profile.weeklyPlan });
    } else {
      await db.settings.delete(CURRENT_WEEKLY_PLAN_KEY);
    }
    await db.settings.put({ key: SEASON_STATE_KEY, value: nextState });
  });
}

export async function deactivateSeason(): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
    if (!state.activeSeasonId) return;
    const currentPlan = await getCurrentWeeklyPlan();
    if (currentPlan) await archiveWeeklyPlanSnapshot(currentPlan);
    if (state.noSeasonConfig) await writeConfig(state.noSeasonConfig);
    await db.settings.put({
      key: SEASON_STATE_KEY,
      value: { ...state, activeSeasonId: null },
    });
  });
}

async function writeConfig(config: SeasonConfig): Promise<void> {
  await db.settings.put({ key: DAILY_CHECKLIST_TASKS_KEY, value: config.checklistTasks });
  if (config.weeklyPlan) {
    await db.settings.put({ key: CURRENT_WEEKLY_PLAN_KEY, value: config.weeklyPlan });
  } else {
    await db.settings.delete(CURRENT_WEEKLY_PLAN_KEY);
  }
}

export async function extendReverseSeason(id: string, weeks = 1): Promise<void> {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) {
    throw new Error('The extension must be between 1 and 52 weeks.');
  }
  await db.transaction('rw', db.settings, async () => {
    const state = normalizeSeasonState((await db.settings.get(SEASON_STATE_KEY))?.value);
    const profile = state.profiles.find((item) => item.id === id);
    if (!profile || profile.phase !== 'reverse') throw new Error('The Reverse phase could not be found.');
    state.profiles = state.profiles.map((item) => item.id === id
      ? { ...item, extensionWeeks: item.extensionWeeks + weeks }
      : item);
    await db.settings.put({ key: SEASON_STATE_KEY, value: state });
  });
}

export function prepProgress(profile: SeasonProfile, date: string) {
  if (profile.phase !== 'on-prep' || !profile.competitionDate || !isDayKey(date)) return null;
  const elapsedDays = dayNumber(date) - dayNumber(profile.startedOn);
  if (elapsedDays < 0) return null;
  const competitionDaysRemaining = dayNumber(profile.competitionDate) - dayNumber(date);
  const daysOut = Math.max(0, competitionDaysRemaining);
  return {
    day: elapsedDays + 1,
    week: Math.floor(elapsedDays / 7) + 1,
    daysOut,
    weeksOut: Math.floor(daysOut / 7),
    remainingDays: daysOut % 7,
    competitionPassed: competitionDaysRemaining < 0,
  };
}

export function prepReportProgress(profile: SeasonProfile, date: string) {
  const progress = prepProgress(profile, date);
  if (!progress) return null;
  return {
    week: progress.week,
    weeksOut: Math.ceil(progress.daysOut / 7),
    competitionPassed: progress.competitionPassed,
  };
}

export function reverseEndDate(profile: SeasonProfile): string | null {
  if (profile.phase !== 'reverse' || !profile.plannedWeeks) return null;
  return dateFromDayNumber(dayNumber(profile.startedOn) + (profile.plannedWeeks + profile.extensionWeeks) * 7);
}

export function phaseLabel(phase: SeasonPhase): string {
  return {
    'on-prep': 'On prep',
    reverse: 'Reverse',
    'off-season': 'Off season',
  }[phase];
}
