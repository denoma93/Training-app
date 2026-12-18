import { db, type Exercise } from '../lib/db';
import { DIM_BY_KEY, DIMENSIONS, dimsFor, optionsFor, type Variant } from '../lib/variations';
import { Icon } from './Icon';

const ADD = '__add__';

/** A row of chips (Attachment ▾, Grip ▾ …), each opening the phone's native picker. */
export function VariantPicker({
  exercise,
  variant,
  onChange,
}: {
  exercise: Exercise;
  variant: Variant;
  onChange: (v: Variant) => void;
}) {
  // Also show dimensions that have a value but were later switched off, so they can be cleared.
  const keys = [...new Set([...dimsFor(exercise), ...Object.keys(variant).filter((k) => DIM_BY_KEY.has(k))])];
  if (!keys.length) return null;

  async function pick(key: string, value: string) {
    if (value !== ADD) return onChange({ ...variant, [key]: value });
    const label = DIM_BY_KEY.get(key)!.label.toLowerCase();
    const text = prompt(`Add a ${label} option for ${exercise.name}`)?.trim();
    if (!text) return;
    const current = exercise.customVariants?.[key] ?? [];
    if (!optionsFor(exercise, key).includes(text)) {
      await db.exercises.update(exercise.id, { customVariants: { ...exercise.customVariants, [key]: [...current, text] } });
    }
    onChange({ ...variant, [key]: text });
  }

  return (
    <div className="variants" role="group" aria-label="Variation">
      {keys.map((key) => {
        const dim = DIM_BY_KEY.get(key)!;
        const value = variant[key] ?? '';
        const options = optionsFor(exercise, key);
        if (value && !options.includes(value)) options.push(value);
        return (
          <label key={key} className={`chip var-chip ${value ? 'set' : ''}`}>
            <span className="var-text">
              {value ? (
                <>
                  <span className="var-dim">{dim.label}</span> {value}
                </>
              ) : (
                dim.label
              )}
            </span>
            <Icon name="down" size={14} />
            <select aria-label={dim.label} value={value} onChange={(e) => pick(key, e.target.value)}>
              <option value="">— No {dim.label.toLowerCase()} —</option>
              {options.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
              <option value={ADD}>＋ Add your own…</option>
            </select>
          </label>
        );
      })}
    </div>
  );
}

/** Toggle which variation pickers an exercise shows. `value` null means "use the suggested ones". */
export function VariationToggles({
  value,
  suggested,
  onChange,
}: {
  value: string[] | null;
  suggested: string[];
  onChange: (dims: string[] | null) => void;
}) {
  const on = value ?? suggested;
  const toggle = (key: string) => {
    const next = on.includes(key) ? on.filter((k) => k !== key) : [...on, key];
    const ordered = DIMENSIONS.map((d) => d.key).filter((k) => next.includes(k));
    onChange(ordered.join() === suggested.join() ? null : ordered);
  };
  return (
    <div className="var-toggles">
      <div className="chips">
        {DIMENSIONS.map((d) => (
          <button key={d.key} type="button" className={`chip ${on.includes(d.key) ? 'on' : ''}`} onClick={() => toggle(d.key)}>
            {d.label}
          </button>
        ))}
      </div>
      {value && (
        <p className="small flush-p">
          <button type="button" className="link-btn" onClick={() => onChange(null)}>
            Reset to suggested
          </button>
        </p>
      )}
    </div>
  );
}
