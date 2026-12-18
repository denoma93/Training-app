import { db } from './db';
import { localDayKey, weekStartLocalDayKey } from './dailyChecklist';

export const MEASUREMENT_FIELDS = [
  { key: 'arm', label: 'Arm' },
  { key: 'chest', label: 'Chest' },
  { key: 'waist', label: 'Waist' },
  { key: 'hips', label: 'Hips' },
  { key: 'thigh', label: 'Thigh' },
  { key: 'glutes', label: 'Glutes' },
] as const;

export type BuiltInMeasurementField = typeof MEASUREMENT_FIELDS[number]['key'];
export type MeasurementField = BuiltInMeasurementField | `custom:${string}`;
export type MeasurementUnit = 'cm' | 'in';
export type MeasurementValues = Partial<Record<MeasurementField, number>>;

export interface CustomMeasurementField {
  id: `custom:${string}`;
  label: string;
}

export interface CoachCheckInQuestion {
  id: string;
  prompt: string;
}

export interface CoachMeasurementForm {
  fields: MeasurementField[];
  unit: MeasurementUnit;
  questions: CoachCheckInQuestion[];
  customFields: CustomMeasurementField[];
}

export interface CoachMeasurementEntry {
  date: string;
  unit: MeasurementUnit;
  values: MeasurementValues;
  questions: CoachCheckInQuestion[];
  answers: Record<string, string>;
  customFields: CustomMeasurementField[];
}

const FORM_KEY = 'coachMeasurementForm';
const ENTRY_PREFIX = 'coachMeasurementEntry:';
const FIELD_KEYS = MEASUREMENT_FIELDS.map(({ key }) => key);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBuiltInField(value: unknown): value is BuiltInMeasurementField {
  return typeof value === 'string' && FIELD_KEYS.some((key) => key === value);
}

function isCustomFieldId(value: unknown): value is `custom:${string}` {
  return typeof value === 'string' && value.startsWith('custom:') && value.length > 'custom:'.length;
}

function normalizeCustomFields(value: unknown): CustomMeasurementField[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((item): CustomMeasurementField[] => {
    if (
      !isRecord(item) ||
      !isCustomFieldId(item.id) ||
      ids.has(item.id) ||
      typeof item.label !== 'string' ||
      !item.label.trim() ||
      item.label.length > 60
    ) return [];
    ids.add(item.id);
    return [{ id: item.id, label: item.label.trim() }];
  });
}

function normalizeForm(value: unknown): CoachMeasurementForm | null {
  if (!isRecord(value) || !Array.isArray(value.fields) || (value.unit !== 'cm' && value.unit !== 'in')) return null;
  const customFields = normalizeCustomFields(value.customFields ?? []);
  const customIds = new Set(customFields.map((field) => field.id));
  const fields = [...new Set(value.fields.filter((field): field is MeasurementField =>
    isBuiltInField(field) || (isCustomFieldId(field) && customIds.has(field)),
  ))];
  const questions = normalizeQuestions(value.questions ?? []);
  return fields.length || questions.length
    ? { fields, unit: value.unit, questions, customFields }
    : null;
}

function normalizeQuestions(value: unknown): CoachCheckInQuestion[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.flatMap((item): CoachCheckInQuestion[] => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      typeof item.prompt !== 'string' ||
      !item.prompt.trim()
    ) return [];
    ids.add(item.id);
    return [{ id: item.id, prompt: item.prompt.trim() }];
  });
}

function normalizeAnswers(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

function normalizeEntry(value: unknown, date: string): CoachMeasurementEntry | null {
  if (!isRecord(value) || value.date !== date || (value.unit !== 'cm' && value.unit !== 'in') || !isRecord(value.values)) return null;
  const values: MeasurementValues = {};
  for (const [field, measurement] of Object.entries(value.values)) {
    if (
      (isBuiltInField(field) || isCustomFieldId(field)) &&
      typeof measurement === 'number' &&
      Number.isFinite(measurement) &&
      measurement > 0
    ) {
      values[field] = measurement;
    }
  }
  const answers = normalizeAnswers(value.answers);
  if (!Object.values(answers).some((answer) => answer.trim()) && !Object.keys(values).length) return null;
  return {
    date,
    unit: value.unit,
    values,
    questions: normalizeQuestions(value.questions),
    answers,
    customFields: normalizeCustomFields(value.customFields),
  };
}

export function measurementFieldLabel(field: MeasurementField, customFields: CustomMeasurementField[] = []): string {
  return MEASUREMENT_FIELDS.find((option) => option.key === field)?.label ??
    customFields.find((option) => option.id === field)?.label ??
    field;
}

export async function getCoachMeasurementForm(): Promise<CoachMeasurementForm | null> {
  return normalizeForm((await db.settings.get(FORM_KEY))?.value);
}

export async function saveCoachMeasurementForm(form: CoachMeasurementForm): Promise<void> {
  const normalized = normalizeForm(form);
  if (
    !normalized ||
    normalized.fields.length !== form.fields.length ||
    normalized.questions.length !== form.questions.length ||
    normalized.customFields.length !== form.customFields.length ||
    (!normalized.fields.length && !normalized.questions.length)
  ) {
    throw new Error('Choose at least one valid measurement or add a non-empty check-in question.');
  }
  await db.settings.put({ key: FORM_KEY, value: normalized });
}

export async function getCoachMeasurementEntries(): Promise<CoachMeasurementEntry[]> {
  const rows = await db.settings.toArray();
  return rows.flatMap((row) => {
    if (!row.key.startsWith(ENTRY_PREFIX)) return [];
    const date = row.key.slice(ENTRY_PREFIX.length);
    const entry = normalizeEntry(row.value, date);
    return entry ? [entry] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export async function saveCoachMeasurementEntry(
  form: CoachMeasurementForm,
  values: MeasurementValues,
  date: string,
  answers: Record<string, string> = {},
): Promise<void> {
  const normalizedForm = normalizeForm(form);
  if (
    !normalizedForm ||
    normalizedForm.fields.length !== form.fields.length ||
    normalizedForm.questions.length !== form.questions.length ||
    normalizedForm.customFields.length !== form.customFields.length ||
    (!normalizedForm.fields.length && !normalizedForm.questions.length)
  ) {
    throw new Error('Create a coach form with at least one measurement or check-in question first.');
  }
  const submitted: MeasurementValues = {};
  for (const field of normalizedForm.fields) {
    const value = values[field];
    if (value === undefined) continue;
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`Enter a valid ${field} measurement.`);
    }
    submitted[field] = value;
  }
  const questionIds = new Set(normalizedForm.questions.map((question) => question.id));
  const submittedAnswers: Record<string, string> = {};
  for (const [id, answer] of Object.entries(answers)) {
    if (!questionIds.has(id) || typeof answer !== 'string') continue;
    submittedAnswers[id] = answer;
  }
  if (!Object.keys(submitted).length && !Object.keys(submittedAnswers).length) {
    throw new Error('Enter at least one measurement or check-in answer to save.');
  }

  const weekStart = weekStartLocalDayKey(date);
  const weekEndDate = new Date(`${weekStart}T12:00:00`);
  weekEndDate.setDate(weekEndDate.getDate() + 6);
  const weekEnd = localDayKey(weekEndDate);
  const key = `${ENTRY_PREFIX}${weekStart}`;
  await db.transaction('rw', db.settings, async () => {
    const rows = await db.settings.toArray();
    const weekEntries = rows.flatMap((row) => {
      if (!row.key.startsWith(ENTRY_PREFIX)) return [];
      const entryDate = row.key.slice(ENTRY_PREFIX.length);
      if (entryDate < weekStart || entryDate > weekEnd) return [];
      const entry = normalizeEntry(row.value, entryDate);
      return entry ? [{ key: row.key, entry }] : [];
    }).sort((a, b) => a.entry.date.localeCompare(b.entry.date));
    const previousValues: MeasurementValues = {};
    const previousAnswers: Record<string, string> = {};
    const previousQuestions = new Map<string, CoachCheckInQuestion>();
    const previousCustomFields = new Map<string, CustomMeasurementField>();
    for (const { entry } of weekEntries) {
      for (const [field, value] of Object.entries(entry.values)) {
        if (value != null && (isBuiltInField(field) || isCustomFieldId(field))) {
          previousValues[field] = convertMeasurement(value, entry.unit, normalizedForm.unit);
        }
      }
      Object.assign(previousAnswers, entry.answers);
      for (const question of entry.questions) previousQuestions.set(question.id, question);
      for (const customField of entry.customFields) previousCustomFields.set(customField.id, customField);
    }
    for (const question of normalizedForm.questions) previousQuestions.set(question.id, question);
    for (const customField of normalizedForm.customFields) previousCustomFields.set(customField.id, customField);
    await db.settings.put({
      key,
      value: {
        date: weekStart,
        unit: normalizedForm.unit,
        values: { ...previousValues, ...submitted },
        questions: [...previousQuestions.values()],
        answers: { ...previousAnswers, ...submittedAnswers },
        customFields: [...previousCustomFields.values()],
      } satisfies CoachMeasurementEntry,
    });
    for (const { key: oldKey } of weekEntries) {
      if (oldKey !== key) await db.settings.delete(oldKey);
    }
  });
}

export function convertMeasurement(value: number, from: MeasurementUnit, to: MeasurementUnit): number {
  if (from === to) return value;
  return from === 'cm' ? value / 2.54 : value * 2.54;
}
