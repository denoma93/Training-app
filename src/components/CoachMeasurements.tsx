import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Sheet } from './Sheet';
import {
  convertMeasurement,
  getCoachMeasurementEntries,
  getCoachMeasurementForm,
  MEASUREMENT_FIELDS,
  measurementFieldLabel,
  saveCoachMeasurementEntry,
  saveCoachMeasurementForm,
  type CoachCheckInQuestion,
  type CustomMeasurementField,
  type CoachMeasurementForm,
  type MeasurementField,
  type MeasurementUnit,
  type MeasurementValues,
} from '../lib/coachMeasurements';
import { weekStartLocalDayKey } from '../lib/dailyChecklist';
import { uid } from '../lib/db';

export function CoachMeasurements({ today }: { today: string }) {
  const formResult = useLiveQuery(getCoachMeasurementForm, []);
  const entriesResult = useLiveQuery(getCoachMeasurementEntries, []);
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Partial<Record<MeasurementField, string>>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const form = formResult ?? null;
  const entries = entriesResult ?? [];
  const currentWeekEntry = entries.find((entry) => entry.date === weekStartLocalDayKey(today));

  useEffect(() => {
    if (!form) {
      setValues({});
      return;
    }
    const next: Partial<Record<MeasurementField, string>> = {};
    const nextAnswers: Record<string, string> = {};
    const weekStart = weekStartLocalDayKey(today);
    for (const entry of entriesResult ?? []) {
      if (entry.date < weekStart || entry.date > today) continue;
      for (const field of form.fields) {
        const value = entry.values[field];
        if (value != null) {
          next[field] = String(Math.round(convertMeasurement(value, entry.unit, form.unit) * 10) / 10);
        }
      }
      Object.assign(nextAnswers, entry.answers);
    }
    setValues(next);
    setAnswers(nextAnswers);
  }, [form, entriesResult, today]);

  async function saveToday() {
    if (!form || saving) return;
    setError('');
    setMessage('');
    const measurements: MeasurementValues = {};
    for (const field of form.fields) {
      const input = values[field]?.trim();
      if (!input) continue;
      const value = Number(input);
      if (!Number.isFinite(value) || value <= 0) {
        setError(`Enter a valid ${field} measurement.`);
        return;
      }
      measurements[field] = value;
    }
    const activeQuestionIds = new Set(form.questions.map((question) => question.id));
    const hasCheckInAnswer = Object.keys(answers).some((id) => activeQuestionIds.has(id));
    if (!Object.keys(measurements).length && !hasCheckInAnswer) {
      setError('Enter at least one measurement or check-in answer to save.');
      return;
    }
    setSaving(true);
    try {
      await saveCoachMeasurementEntry(form, measurements, today, answers);
      setMessage(`Check-in saved for the week of ${weekStartLocalDayKey(today)}.`);
    } catch (reason) {
      setError(`Could not save measurements: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setSaving(false);
    }
  }

  async function shareWithCoach() {
    if (!form || !currentWeekEntry) return;
    const lines = form.fields.flatMap((field) => {
      const value = currentWeekEntry.values[field];
      if (value == null) return [];
      const label = measurementFieldLabel(field, currentWeekEntry.customFields);
      return [`${label}: ${convertMeasurement(value, currentWeekEntry.unit, form.unit).toFixed(1)} ${form.unit}`];
    });
    const questions = currentWeekEntry.questions.length ? currentWeekEntry.questions : form.questions;
    const answers = questions.flatMap((question) => {
      const answer = currentWeekEntry.answers[question.id];
      return answer?.trim() ? [`${question.prompt}: ${answer}`] : [];
    });
    if (!lines.length && !answers.length) {
      setError('There are no saved measurements or check-in answers to share yet.');
      return;
    }
    const text = [
      `Weekly check-in for coach · ${currentWeekEntry.date}`,
      ...(lines.length ? ['', 'Measurements', ...lines] : []),
      ...(answers.length ? ['', 'Check-in answers', ...answers] : []),
    ].join('\n');
    setError('');
    setMessage('');
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Measurements for coach', text });
        setMessage('Measurements shared.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setMessage('Measurements copied. Paste them into a message to your coach.');
      } else {
        throw new Error('Sharing and clipboard are unavailable in this browser.');
      }
    } catch (reason) {
      if (reason instanceof Error && reason.name === 'AbortError') return;
      setError(`Could not share measurements: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }

  async function saveForm(next: CoachMeasurementForm): Promise<boolean> {
    if (!next.fields.length && !next.questions.some((question) => question.prompt.trim())) {
      setError('Choose at least one measurement or add a check-in question.');
      return false;
    }
    const changed = !!form && (
      form.unit !== next.unit ||
      form.fields.join('|') !== next.fields.join('|') ||
      JSON.stringify(form.questions) !== JSON.stringify(next.questions) ||
      JSON.stringify(form.customFields) !== JSON.stringify(next.customFields)
    );
    if (changed && !confirm('Warning: this replaces your current form. Previous form versions are not saved. Previously recorded measurements and check-in answers remain in their weekly entries. Continue?')) {
      return false;
    }
    try {
      await saveCoachMeasurementForm(next);
      setEditing(false);
      setError('');
      setMessage('Coach form saved.');
      return true;
    } catch (reason) {
      throw new Error(`Could not save form: ${reason instanceof Error ? reason.message : String(reason)}`);
    }
  }

  return (
    <>
      <section className="card coach-measurements">
        <div className="coach-measurements-head">
          <div>
            <h2 className="section-title flush">Coach form &amp; measurements</h2>
            <p className="muted small">Fill in measurements and coach check-in answers throughout the week, then send them to your coach when ready.</p>
          </div>
          <button className="btn btn-ghost btn-small" onClick={() => setEditing(true)} disabled={formResult === undefined}>
            {form ? 'Change form' : 'Create form'}
          </button>
        </div>
        {formResult === undefined ? (
          <p className="muted small">Loading form…</p>
        ) : form ? (
          <>
            <p className="muted small">
              {form.fields.length
                ? `Selected: ${form.fields.map((field) => measurementFieldLabel(field, form.customFields)).join(', ')} · ${form.unit}`
                : 'Check-in questions only'}
            </p>
            <div className="coach-measurement-inputs">
              {form.fields.map((field) => (
                <label key={field}>
                  {measurementFieldLabel(field, form.customFields)} ({form.unit})
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={values[field] ?? ''}
                    onChange={(event) => setValues((current) => ({ ...current, [field]: event.target.value }))}
                    aria-label={`${measurementFieldLabel(field, form.customFields)} measurement in ${form.unit}`}
                  />
                </label>
              ))}
            </div>
            {form.questions.length > 0 && (
              <div className="coach-check-in-answers">
                {form.questions.map((question) => (
                  <label key={question.id}>
                    {question.prompt}
                    <textarea
                      rows={4}
                      value={answers[question.id] ?? ''}
                      onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                      aria-label={question.prompt}
                    />
                    <span className="muted small">{[...(answers[question.id] ?? '')].length} characters</span>
                  </label>
                ))}
              </div>
            )}
            <div className="chips coach-measurement-actions">
              <button className="btn btn-accent btn-small" onClick={() => void saveToday()} disabled={saving}>
                {saving ? 'Saving…' : 'Save weekly check-in'}
              </button>
              <button className="btn btn-ghost btn-small" onClick={() => void shareWithCoach()} disabled={!currentWeekEntry}>
                Send to coach
              </button>
            </div>
          </>
        ) : (
          <p className="muted small">Create a form by choosing the measurements you want to track.</p>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
        {message && <p className="muted small" role="status">{message}</p>}
      </section>
      {editing && (
        <CoachMeasurementFormEditor
          initialForm={form}
          onClose={() => setEditing(false)}
          onSave={saveForm}
        />
      )}
    </>
  );
}

function CoachMeasurementFormEditor({
  initialForm,
  onClose,
  onSave,
}: {
  initialForm: CoachMeasurementForm | null;
  onClose: () => void;
  onSave: (form: CoachMeasurementForm) => Promise<boolean>;
}) {
  const [fields, setFields] = useState<MeasurementField[]>(initialForm?.fields ?? []);
  const [unit, setUnit] = useState<MeasurementUnit>(initialForm?.unit ?? 'cm');
  const [questions, setQuestions] = useState<CoachCheckInQuestion[]>(initialForm?.questions ?? []);
  const [customFields, setCustomFields] = useState<CustomMeasurementField[]>(initialForm?.customFields ?? []);
  const [customFieldName, setCustomFieldName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  function toggleField(field: MeasurementField) {
    setFields((current) => current.includes(field)
      ? current.filter((value) => value !== field)
      : [...current, field]);
  }

  function addQuestion() {
    setQuestions((current) => [...current, { id: uid(), prompt: '' }]);
  }

  function updateQuestion(id: string, prompt: string) {
    setQuestions((current) => current.map((question) => question.id === id ? { ...question, prompt } : question));
  }

  function removeQuestion(id: string) {
    setQuestions((current) => current.filter((question) => question.id !== id));
  }

  function addCustomField() {
    const label = customFieldName.trim();
    if (!label || label.length > 60) {
      setError('Enter a custom measurement name of 1–60 characters.');
      return;
    }
    if (
      MEASUREMENT_FIELDS.some((field) => field.label.toLowerCase() === label.toLowerCase()) ||
      customFields.some((field) => field.label.toLowerCase() === label.toLowerCase())
    ) {
      setError('That measurement name already exists.');
      return;
    }
    const id = `custom:${uid()}` as const;
    setCustomFields((current) => [...current, { id, label }]);
    setFields((current) => [...current, id]);
    setCustomFieldName('');
    setError('');
  }

  function removeCustomField(id: `custom:${string}`) {
    setCustomFields((current) => current.filter((field) => field.id !== id));
    setFields((current) => current.filter((field) => field !== id));
  }

  async function submit() {
    if (!fields.length && !questions.some((question) => question.prompt.trim())) {
      setError('Choose at least one measurement or add a check-in question.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await onSave({ fields, unit, questions, customFields });
      if (saved) onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open title={initialForm ? 'Edit coach form' : 'Create coach form'} onClose={onClose} tall>
      <div className="coach-form-editor">
        <p className="coach-form-warning" role="note">
          Warning: only the current form is saved. Changing it replaces the previous form; old form versions are not kept. Previously recorded measurements and check-in answers remain with their weekly entries.
        </p>
        <label>
          Measurement unit
          <select value={unit} onChange={(event) => setUnit(event.target.value as MeasurementUnit)}>
            <option value="cm">Centimeters (cm)</option>
            <option value="in">Inches (in)</option>
          </select>
        </label>
        <details className="coach-form-options" open>
          <summary>{fields.length ? `${fields.length} measurements selected` : 'Choose measurements'}</summary>
          <div className="coach-form-options-list">
            {MEASUREMENT_FIELDS.map(({ key, label }) => (
              <label key={key}>
                <input type="checkbox" checked={fields.includes(key)} onChange={() => toggleField(key)} />
                {label}
              </label>
            ))}
            {customFields.map(({ id, label }) => (
              <div className="coach-form-custom-option" key={id}>
                <label>
                  <input type="checkbox" checked={fields.includes(id)} onChange={() => toggleField(id)} />
                  {label}
                </label>
                <button className="link-btn danger" onClick={() => removeCustomField(id)} type="button" aria-label={`Remove ${label}`}>
                  Remove
                </button>
              </div>
            ))}
          </div>
        </details>
        <div className="coach-form-add-measurement">
          <label htmlFor="custom-measurement-name">Add a custom measurement</label>
          <div className="coach-form-question-row">
            <input
              id="custom-measurement-name"
              value={customFieldName}
              maxLength={60}
              onChange={(event) => setCustomFieldName(event.target.value)}
              placeholder="Name a body part"
            />
            <button className="btn btn-ghost btn-small" onClick={addCustomField} type="button">
              Add
            </button>
          </div>
        </div>
        <section className="coach-form-questions">
          <div>
            <h3>Coach check-in questions</h3>
            <p className="muted small">Questions stay with this form from week to week until you change them.</p>
          </div>
          {questions.map((question, index) => (
            <div className="coach-form-question" key={question.id}>
              <label htmlFor={`coach-question-${question.id}`}>Question {index + 1}</label>
              <div className="coach-form-question-row">
                <input
                  id={`coach-question-${question.id}`}
                  value={question.prompt}
                  onChange={(event) => updateQuestion(question.id, event.target.value)}
                  placeholder="Type a question from your coach"
                  aria-label={`Coach question ${index + 1}`}
                />
                <button className="btn btn-ghost btn-small" onClick={() => removeQuestion(question.id)} type="button">
                  Remove
                </button>
              </div>
            </div>
          ))}
          <button className="btn btn-ghost btn-small" onClick={addQuestion} type="button">
            Add check-in question
          </button>
        </section>
        {error && <p className="error small" role="alert">{error}</p>}
        <button
          className="btn btn-accent btn-block"
          onClick={() => void submit()}
          disabled={saving || (!fields.length && !questions.some((question) => question.prompt.trim()))}
        >
          {saving ? 'Saving…' : 'Save form'}
        </button>
      </div>
    </Sheet>
  );
}
