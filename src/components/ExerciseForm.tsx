import { useEffect, useState } from 'react';
import { db, uid, type Exercise } from '../lib/db';
import { MUSCLE_GROUPS } from '../lib/seed';
import { Sheet } from './Sheet';
import { defaultDims } from '../lib/variations';
import { VariationToggles } from './VariantPicker';
import { Icon } from './Icon';
import { confirmPause } from '../lib/fx';
import { Help } from './Help';

const EQUIPMENT = ['Barbell', 'Dumbbell', 'Cable', 'Machine', 'Bodyweight', 'Kettlebell', 'Band', 'Other'];

export function ExerciseForm({
  open,
  onClose,
  exercise,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  exercise?: Exercise;
  onSaved?: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [muscle, setMuscle] = useState('Chest');
  const [equipment, setEquipment] = useState('');
  const [notes, setNotes] = useState('');
  const [dims, setDims] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (open) setSaved(false);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    setName(exercise?.name ?? '');
    setMuscle(exercise?.muscle ?? 'Chest');
    setEquipment(exercise?.equipment ?? '');
    setNotes(exercise?.notes ?? '');
    setDims(exercise?.variationDims ?? null);
  }, [open, exercise]);

  async function save() {
    const data = {
      name: name.trim(),
      muscle,
      equipment: equipment || undefined,
      notes: notes.trim() || undefined,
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
          <select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
            {MUSCLE_GROUPS.map((m) => (
              <option key={m}>{m}</option>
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
        <button className={`btn btn-accent btn-block ${saved ? 'confirmed' : ''}`} onClick={save} disabled={!name.trim()}>
          {saved ? <Icon name="check" size={22} /> : 'Save'}
        </button>
      </div>
    </Sheet>
  );
}
