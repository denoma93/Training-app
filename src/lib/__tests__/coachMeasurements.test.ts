import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import {
  getCoachMeasurementEntries,
  getCoachMeasurementForm,
  saveCoachMeasurementEntry,
  saveCoachMeasurementForm,
  type CoachMeasurementForm,
} from '../coachMeasurements';

describe('coach measurements', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('replaces the current form without deleting recorded measurements', async () => {
    await saveCoachMeasurementForm({ fields: ['arm', 'waist'], unit: 'cm', questions: [], customFields: [] });
    await saveCoachMeasurementEntry({ fields: ['arm', 'waist'], unit: 'cm', questions: [], customFields: [] }, { arm: 32, waist: 74 }, '2026-12-17');

    await saveCoachMeasurementForm({ fields: ['chest', 'hips'], unit: 'in', questions: [], customFields: [] });

    expect(await getCoachMeasurementForm()).toEqual({ fields: ['chest', 'hips'], unit: 'in', questions: [], customFields: [] });
    expect(await getCoachMeasurementEntries()).toEqual([
      { date: '2026-12-14', unit: 'cm', values: { arm: 32, waist: 74 }, questions: [], answers: {}, customFields: [] },
    ]);
  });

  it('merges updates throughout a week and converts retained values when units change', async () => {
    await saveCoachMeasurementForm({ fields: ['arm', 'waist'], unit: 'cm', questions: [], customFields: [] });
    await saveCoachMeasurementEntry({ fields: ['arm', 'waist'], unit: 'cm', questions: [], customFields: [] }, { arm: 30, waist: 70 }, '2026-12-17');
    await saveCoachMeasurementEntry({ fields: ['arm'], unit: 'in', questions: [], customFields: [] }, { arm: 12 }, '2026-12-19');

    const entries = await getCoachMeasurementEntries();
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry.date).toBe('2026-12-14');
    expect(entry.unit).toBe('in');
    expect(entry.values.arm).toBe(12);
    expect(entry.values.waist).toBeCloseTo(70 / 2.54);
  });

  it('saves partial entries and rejects empty or invalid updates', async () => {
    const form: CoachMeasurementForm = { fields: ['arm', 'waist'], unit: 'cm', questions: [], customFields: [] };
    await saveCoachMeasurementEntry(form, { arm: 31 }, '2026-12-17');
    await saveCoachMeasurementEntry(form, { waist: 74 }, '2026-12-18');
    await expect(saveCoachMeasurementEntry(form, {}, '2026-12-19')).rejects.toThrow(/at least one/);
    await expect(saveCoachMeasurementEntry(form, { waist: Number.NaN }, '2026-12-19')).rejects.toThrow(/waist/);

    expect(await getCoachMeasurementEntries()).toEqual([
      { date: '2026-12-14', unit: 'cm', values: { arm: 31, waist: 74 }, questions: [], answers: {}, customFields: [] },
    ]);
  });

  it('keeps form questions across weeks and saves separate free-text answers by week', async () => {
    const questions = [{ id: 'q1', prompt: 'What went well this week?' }];
    const form: CoachMeasurementForm = { fields: ['arm'], unit: 'cm', questions, customFields: [] };
    await saveCoachMeasurementForm(form);
    await saveCoachMeasurementEntry(form, {}, '2026-12-17', { q1: 'I completed my plan.' });
    await saveCoachMeasurementEntry(form, {}, '2026-12-24', { q1: 'My recovery improved.' });

    expect(await getCoachMeasurementForm()).toEqual(form);
    expect(await getCoachMeasurementEntries()).toEqual([
      {
        date: '2026-12-14',
        unit: 'cm',
        values: {},
        questions,
        answers: { q1: 'I completed my plan.' },
        customFields: [],
      },
      {
        date: '2026-12-21',
        unit: 'cm',
        values: {},
        questions,
        answers: { q1: 'My recovery improved.' },
        customFields: [],
      },
    ]);
  });

  it('supports a question-only coach form', async () => {
    const form: CoachMeasurementForm = {
      fields: [],
      unit: 'cm',
      questions: [{ id: 'q1', prompt: 'How was your recovery?' }],
      customFields: [],
    };
    await saveCoachMeasurementForm(form);
    await saveCoachMeasurementEntry(form, {}, '2026-12-17', { q1: 'Better this week.' });

    expect(await getCoachMeasurementForm()).toEqual(form);
    expect(await getCoachMeasurementEntries()).toMatchObject([
      { date: '2026-12-14', values: {}, answers: { q1: 'Better this week.' } },
    ]);
  });

  it('saves Glutes and user-named body measurements in the current unit', async () => {
    const customFields = [{ id: 'custom:upper-glutes', label: 'Upper glutes' }] as const;
    const form: CoachMeasurementForm = {
      fields: ['glutes', 'custom:upper-glutes'],
      unit: 'cm',
      questions: [],
      customFields: [...customFields],
    };
    await saveCoachMeasurementForm(form);
    await saveCoachMeasurementEntry(form, { glutes: 98, 'custom:upper-glutes': 91 }, '2026-12-17');

    expect(await getCoachMeasurementForm()).toEqual(form);
    expect(await getCoachMeasurementEntries()).toMatchObject([
      {
        date: '2026-12-14',
        values: { glutes: 98, 'custom:upper-glutes': 91 },
        customFields: [...customFields],
      },
    ]);
  });
});
