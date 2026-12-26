import { useEffect, useState } from 'react';
import type { RepTarget } from '../lib/db';

export function RepTargetEditor({
  label,
  target,
  fallback,
  onSave,
}: {
  label: string;
  target?: RepTarget | null;
  fallback: RepTarget;
  onSave: (target: RepTarget | undefined) => void | Promise<void>;
}) {
  const [min, setMin] = useState(String(target?.min ?? fallback.min));
  const [max, setMax] = useState(String(target?.max ?? fallback.max));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMin(String(target?.min ?? fallback.min));
    setMax(String(target?.max ?? fallback.max));
    setError('');
  }, [target?.min, target?.max, fallback.min, fallback.max]);

  async function save(next?: RepTarget) {
    setSaving(true);
    setError('');
    try {
      await onSave(next);
      if (!next) {
        setMin(String(fallback.min));
        setMax(String(fallback.max));
      }
    } catch (reason) {
      setError(`Could not save target: ${reason instanceof Error ? reason.message : String(reason)}`);
    } finally {
      setSaving(false);
    }
  }

  function submit() {
    const minValue = Number(min);
    const maxValue = Number(max);
    if (!Number.isInteger(minValue) || !Number.isInteger(maxValue) || minValue < 1 || maxValue > 100 || maxValue < minValue) {
      setError('Enter a range from 1 to 100, with maximum at least minimum.');
      return;
    }
    void save({ min: minValue, max: maxValue });
  }

  return (
    <div className="rep-target-editor">
      <strong className="small">{label}</strong>
      <div className="rep-target-fields">
        <label>
          Minimum
          <input type="number" min="1" max="100" value={min} onChange={(event) => setMin(event.target.value)} />
        </label>
        <label>
          Maximum
          <input type="number" min="1" max="100" value={max} onChange={(event) => setMax(event.target.value)} />
        </label>
        <button type="button" className="chip" disabled={saving} onClick={submit}>Save target</button>
        {target && <button type="button" className="chip" disabled={saving} onClick={() => void save()}>Use default</button>}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </div>
  );
}
