import { useEffect, useMemo, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid, type Clip } from '../lib/db';
import { Icon } from './Icon';

function ClipVideo({ clip }: { clip: Clip }) {
  const url = useMemo(() => URL.createObjectURL(clip.file), [clip.file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div className="clip">
      <video src={url} controls playsInline preload="metadata" />
      <button
        className="chip danger"
        aria-label="Delete clip"
        onClick={() => confirm('Delete this clip?') && db.clips.delete(clip.id)}
      >
        <Icon name="trash" size={14} />
      </button>
    </div>
  );
}

/** Your own videos for an exercise (PRs, form checks). Stored on this device only. */
export function Clips({ exerciseId, setId }: { exerciseId: string; setId?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const clips = useLiveQuery(() => db.clips.where('exerciseId').equals(exerciseId).sortBy('createdAt'), [exerciseId]);

  async function add(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      if (!file.type.startsWith('video/')) continue;
      await db.clips.add({ id: uid(), exerciseId, setId, file, name: file.name, createdAt: Date.now() });
    }
    if (input.current) input.current.value = '';
  }

  return (
    <div className="clips">
      {!!clips?.length && (
        <div className="clip-row">
          {clips.map((c) => (
            <ClipVideo key={c.id} clip={c} />
          ))}
        </div>
      )}
      <div className="chips">
        <button className="chip" onClick={() => input.current?.click()}>
          <Icon name="plus" size={16} /> Add clip
        </button>
        <span className="muted small">Saved on this device only</span>
      </div>
      <input ref={input} type="file" accept="video/*" multiple hidden onChange={(e) => add(e.target.files)} />
    </div>
  );
}
