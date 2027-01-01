import { useEffect, useState } from 'react';
import { db, uid, type Exercise } from '../lib/db';
import { MUSCLE_GROUPS } from '../lib/seed';
import { Sheet } from './Sheet';
import { defaultDims } from '../lib/variations';
import { VariationToggles } from './VariantPicker';
import { Icon } from './Icon';
import { confirmPause } from '../lib/fx';
import { Help } from './Help';
import { DEFAULT_REP_MAX, DEFAULT_REP_MIN } from '../lib/progression';
import { HEADS } from '../lib/anatomy';

const EQUIPMENT = ['Barbell', 'Dumbbell', 'Cable', 'Machine', 'Bodyweight', 'Kettlebell', 'Band', 'Other'];

export function ExerciseForm({
  open,
  onClose,
  exercise,
  onSaved,
  initialName = '',
  initialMuscle = 'Chest',
  lockMuscle = false,
}: {
  open: boolean;
  onClose: () => void;
  exercise?: Exercise;
  onSaved?: (id: string) => void;
  initialName?: string;
  initialMuscle?: string;
  lockMuscle?: boolean;
}) {
  const [name, setName] = useState('');
  const [muscle, setMuscle] = useState('Chest');
  const [targetHead, setTargetHead] = useState('');
  const [equipment, setEquipment] = useState('');
  const [notes, setNotes] = useState('');
  const [repMin, setRepMin] = useState(String(DEFAULT_REP_MIN));
  const [repMax, setRepMax] = useState(String(DEFAULT_REP_MAX));
  const [dims, setDims] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (open) setSaved(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setName(exercise?.name ?? initialName);
    setMuscle(exercise?.muscle ?? initialMuscle);
    setTargetHead(exercise?.targetHead ?? '');
    setEquipment(exercise?.equipment ?? '');
    setNotes(exercise?.notes ?? '');
    setRepMin(String(exercise?.repMin ?? DEFAULT_REP_MIN));
    setRepMax(String(exercise?.repMax ?? DEFAULT_REP_MAX));
    setDims(exercise?.variationDims ?? null);
    setError('');
  }, [open, exercise, initialName, initialMuscle]);

  async function save() {
    const min = Number(repMin);
    const max = Number(repMax);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || min > 100 || max > 100 || max < min) {
      setError('Enter a valid rep range from 1 to 100, with the maximum at least the minimum.');
      return;
    }
    const data = {
      name: name.trim(),
      muscle,
      targetHead: targetHead || undefined,
      equipment: equipment || undefined,
      notes: notes.trim() || undefined,
      repMin: min,
      repMax: max,
      variationDims: dims ?? undefined,
    };
    if (!data.name || saved) return;
    setSaved(true);
    let id = exercise?.id;
    try {
      if (id) await db.exercises.update(id, data);
      else {
        id = uid();
        await db.exercises.add({ id, ...data, videos: [], createdAt: Date.now() });
      }
    } catch (e) {
      setSaved(false); // let them retry
      throw e;
    }
    await confirmPause();
    onClose();
    onSaved?.(id);
  }

  return (
    <Sheet open={open} onClose={onClose} title={exercise ? 'Edit exercise' : 'New exercise'}>
      <div className="form">
        <label>
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Incline Bench Press" />
        </label>
        <label>
          Muscle group
          <select value={muscle} disabled={lockMuscle} onChange={(e) => setMuscle(e.target.value)}>
            {MUSCLE_GROUPS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Targeted muscle / body part
          <select value={targetHead} onChange={(e) => setTargetHead(e.target.value)}>
            <option value="">Optional — choose a specific area</option>
            {HEADS.map((head) => (
              <option key={head.key} value={head.key}>{head.muscle} · {head.label}</option>
            ))}
          </select>
        </label>
        <label>
          Equipment
          <select value={equipment} onChange={(e) => setEquipment(e.target.value)}>
            <option value="">—</option>
            {EQUIPMENT.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Seat height, grip, cues…" />
        </label>
        <fieldset className="exercise-rep-range">
          <legend>Target reps</legend>
          <p className="muted small">Aim for this range at each weight. Log the reps you actually complete for every set.</p>
          <div className="exercise-rep-range-fields">
            <label>
              Minimum
              <input type="number" min="1" max="100" value={repMin} onChange={(e) => { setRepMin(e.target.value); setError(''); }} />
            </label>
            <label>
              Maximum
              <input type="number" min={repMin || 1} max="100" value={repMax} onChange={(e) => { setRepMax(e.target.value); setError(''); }} />
            </label>
          </div>
        </fieldset>
        <fieldset className="prog">
          <legend>
            Variations to track <Help>Pick what you log each session, like grip or attachment. Each variation keeps its own records.</Help>
          </legend>
          <VariationToggles
            value={dims}
            suggested={defaultDims({ name: name.trim(), muscle, equipment: equipment || undefined })}
            onChange={setDims}
          />
        </fieldset>
        {error && <p className="error small" role="alert">{error}</p>}
        <button className={`btn btn-accent btn-block ${saved ? 'confirmed' : ''}`} onClick={save} disabled={!name.trim()}>
          {saved ? <Icon name="check" size={22} /> : 'Save'}
        </button>
      </div>
    </Sheet>
  );
}
