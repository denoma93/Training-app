import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ProgressChart } from './ProgressChart';
import {
  convertMeasurement,
  getCoachMeasurementEntries,
  getCoachMeasurementForm,
  measurementFieldLabel,
  type MeasurementField,
} from '../lib/coachMeasurements';

export function MeasurementProgression() {
  const form = useLiveQuery(getCoachMeasurementForm, []);
  const entries = useLiveQuery(getCoachMeasurementEntries, []);
  const [selectedField, setSelectedField] = useState<MeasurementField | ''>('');
  const activeField = form?.fields.find((field) => field === selectedField) ?? form?.fields[0];
  const points = form && activeField
    ? (entries ?? []).flatMap((entry) => {
        const value = entry.values[activeField];
        if (value == null) return [];
        return [{
          t: new Date(`${entry.date}T12:00:00`).getTime(),
          v: convertMeasurement(value, entry.unit, form.unit),
          label: `${measurementFieldLabel(activeField, form.customFields)} measurement`,
        }];
      })
    : [];

  return (
    <section className="card">
      <h2 className="section-title flush">Measurements progression</h2>
      {form === undefined || entries === undefined ? (
        <p className="muted small">Loading measurements…</p>
      ) : !form ? (
        <p className="muted small">
          Create a coach form in the <Link to="/report">Weekly report</Link> to track body measurements.
        </p>
      ) : !form.fields.length ? (
        <p className="muted small">Your coach form contains check-in questions but no body measurements to chart.</p>
      ) : (
        <>
          <label className="stats-exercise-filter">
            Filter by body measurement
            <select
              aria-label="Filter progression by body measurement"
              value={activeField ?? ''}
              onChange={(event) => {
                const field = form.fields.find((option) => option === event.target.value);
                setSelectedField(field ?? '');
              }}
            >
              {form.fields.map((field) => (
                <option key={field} value={field}>
                  {measurementFieldLabel(field, form.customFields)}
                </option>
              ))}
            </select>
          </label>
          <ProgressChart
            points={points}
            unit={form.unit}
            emptyMessage={`Record ${activeField ? measurementFieldLabel(activeField, form.customFields) : 'this measure'} on at least two dates to see progression.`}
          />
        </>
      )}
    </section>
  );
}
