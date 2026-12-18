import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type VideoRef } from '../lib/db';
import { MUSCLE_GROUPS } from '../lib/seed';
import {
  instagramSearchUrl,
  searchYouTubeShorts,
  youtubeRef,
  youtubeSearchUrl,
  type SearchMode,
  type YouTubeResult,
} from '../lib/video';
import { toggleFavorite, upsertExercise } from '../lib/exercises';
import { useSettings } from '../lib/settings';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { VideoEmbed } from './VideoPanel';
import { Seg } from './Seg';

export interface Candidate {
  name: string;
  muscle?: string;
  equipment?: string;
}

/** Preview an exercise with videos, then add it to My exercises and/or favorites. */
export function ExercisePreview({
  candidate,
  initialVideo,
  onClose,
}: {
  candidate: Candidate | null;
  initialVideo?: VideoRef | null;
  onClose: () => void;
}) {
  const { youtubeApiKey } = useSettings();
  const [name, setName] = useState('');
  const [muscle, setMuscle] = useState('Other');
  const [mode, setMode] = useState<SearchMode>('shorts');
  const [results, setResults] = useState<YouTubeResult[] | null>(null);
  const [selected, setSelected] = useState<VideoRef | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    if (!candidate) return;
    setName(candidate.name);
    setMuscle(candidate.muscle ?? 'Other');
    setSelected(initialVideo ?? null);
    setResults(null);
    setAdded(null);
    setError('');
    setMode(initialVideo && !initialVideo.url.includes('/shorts/') ? 'explained' : 'shorts');
  }, [candidate, initialVideo]);

  // Load videos for the exercise whenever it opens or the mode changes.
  useEffect(() => {
    if (!candidate || !youtubeApiKey) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    searchYouTubeShorts(candidate.name, youtubeApiKey, mode)
      .then((r) => {
        if (cancelled) return;
        setResults(r);
        setSelected((cur) => cur ?? (r[0] ? youtubeRef(r[0], mode) : null));
      })
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [candidate, mode, youtubeApiKey]);

  const existing = useLiveQuery(
    async () => {
      const n = name.trim().toLowerCase();
      return n ? ((await db.exercises.filter((e) => e.name.trim().toLowerCase() === n).first()) ?? null) : null;
    },
    [name],
  );

  async function add(favorite: boolean) {
    if (!name.trim()) return;
    const id = await upsertExercise({
      name,
      muscle: existing?.muscle ?? muscle,
      equipment: candidate?.equipment,
      video: selected,
      favorite,
    });
    setAdded(id);
  }

  const videoSaved = !!(existing && selected && existing.videos.some((v) => v.url === selected.url));

  return (
    <Sheet open={!!candidate} onClose={onClose} title={candidate?.name ?? ''} tall>
      {selected ? (
        <VideoEmbed key={selected.url} video={selected} />
      ) : (
        <p className="muted">{loading ? 'Finding videos…' : youtubeApiKey ? 'No video found.' : ''}</p>
      )}

      {youtubeApiKey ? (
        <>
          <Seg>
            <button className={mode === 'shorts' ? 'on' : ''} onClick={() => {
                setSelected(null);
                setMode('shorts');
              }}>
              Quick demos
            </button>
            <button className={mode === 'explained' ? 'on' : ''} onClick={() => {
                setSelected(null);
                setMode('explained');
              }}>
              Explained
            </button>
          </Seg>
          {results && results.length > 0 && (
            <div className="thumb-strip">
              {results.map((r) => {
                const ref = youtubeRef(r, mode);
                return (
                  <button
                    key={r.id}
                    className={`thumb ${selected?.url === ref.url ? 'on' : ''}`}
                    onClick={() => setSelected(ref)}
                    title={r.title}
                  >
                    <img src={r.thumbnail} alt={r.title} loading="lazy" />
                  </button>
                );
              })}
            </div>
          )}
          {selected?.title && <div className="small">{selected.title}</div>}
        </>
      ) : (
        <>
          <p className="muted small">
            Add a YouTube API key in <Link to="/settings">Settings</Link> to watch here, or open:
          </p>
          <div className="btn-row">
            <a className="btn btn-ghost" href={youtubeSearchUrl(name)} target="_blank" rel="noreferrer">
              YouTube <Icon name="external" size={14} />
            </a>
            <a className="btn btn-ghost" href={instagramSearchUrl(name)} target="_blank" rel="noreferrer">
              Instagram <Icon name="external" size={14} />
            </a>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}

      <div className="form preview-form">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {!existing && (
          <label>
            Muscle group
            <select value={muscle} onChange={(e) => setMuscle(e.target.value)}>
              {MUSCLE_GROUPS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {existing ? (
        <div className="preview-actions">
          <p className="small in-list">
            <Icon name="check" size={16} /> <strong>{existing.name}</strong> is in your exercises
          </p>
          <div className="btn-row">
            <button className={`btn ${existing.favorite ? 'btn-accent' : ''}`} onClick={() => toggleFavorite(existing)}>
              <Icon name="star" size={16} filled={existing.favorite} /> {existing.favorite ? 'Favorite' : 'Add to favorites'}
            </button>
            {selected && (
              <button className="btn" disabled={videoSaved} onClick={() => add(false)}>
                {videoSaved ? <><Icon name="check" size={16} /> Video saved</> : <><Icon name="play" size={16} /> Save this video</>}
              </button>
            )}
          </div>
          <Link className="btn btn-ghost btn-block" to={`/exercises/${existing.id}`} onClick={onClose}>
            Open exercise <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      ) : (
        <div className="btn-row">
          <button className="btn btn-accent" onClick={() => add(false)} disabled={!name.trim()}>
            <Icon name="plus" size={16} /> Add to my exercises
          </button>
          <button className="btn" onClick={() => add(true)} disabled={!name.trim()}>
            <Icon name="star" size={16} /> Favorite
          </button>
        </div>
      )}
      {added && !existing && <p className="small">Added</p>}
    </Sheet>
  );
}
