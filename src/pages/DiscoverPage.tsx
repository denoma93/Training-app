import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type VideoRef } from '../lib/db';
import { MUSCLE_GROUPS } from '../lib/seed';
import { searchCatalog } from '../lib/catalog';
import { searchYouTubeShorts, youtubeRef, type SearchMode, type YouTubeResult } from '../lib/video';
import { toggleFavorite, upsertExercise } from '../lib/exercises';
import { useSettings } from '../lib/settings';
import { Icon } from '../components/Icon';
import { ExercisePreview, type Candidate } from '../components/ExercisePreview';
import { Seg } from '../components/Seg';
import { ExerciseForm } from '../components/ExerciseForm';

export default function DiscoverPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { youtubeApiKey } = useSettings();
  const [q, setQ] = useState(params.get('q') ?? '');
  const location = useLocation();
  const [muscle, setMuscle] = useState<string | null>((location.state as { muscle?: string } | null)?.muscle ?? null);
  const [mode, setMode] = useState<SearchMode>('shorts');
  const [videoQuery, setVideoQuery] = useState('');
  const [videos, setVideos] = useState<YouTubeResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<{ candidate: Candidate; video?: VideoRef } | null>(null);

  const [creating, setCreating] = useState(false);

  const mine = useLiveQuery(() => db.exercises.toArray(), []);
  const byName = useMemo(() => new Map((mine ?? []).map((e) => [e.name.trim().toLowerCase(), e])), [mine]);
  const catalog = useMemo(() => searchCatalog(q, muscle), [q, muscle]);
  const trimmed = q.trim();
  const exact = !!trimmed && (byName.has(trimmed.toLowerCase()) || catalog.some((c) => c.name.toLowerCase() === trimmed.toLowerCase()));

  async function searchVideos(m: SearchMode = mode) {
    if (!trimmed || !youtubeApiKey) return;
    setParams({ q: trimmed }, { replace: true });
    setLoading(true);
    setError('');
    setVideoQuery(trimmed);
    try {
      setVideos(await searchYouTubeShorts(trimmed, youtubeApiKey, m));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  /** Best guess at the exercise a free-text search refers to. */
  const guess: Candidate = catalog.length === 1 ? catalog[0] : { name: titleCase(videoQuery || trimmed) };

  return (
    <div className="page">
      <button className="back" onClick={() => navigate(-1)}>
        <Icon name="chevronLeft" /> Back
      </button>
      <h1>Discover</h1>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          (document.activeElement as HTMLElement | null)?.blur();
          void searchVideos();
        }}
      >
        <Icon name="search" size={18} />
        <input
          type="search"
          enterKeyHint="search"
          placeholder="Search any exercise, e.g. landmine press"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </form>
      <div className="chips scroll-x">
        {MUSCLE_GROUPS.map((m) => (
          <button key={m} className={`chip ${muscle === m ? 'on' : ''}`} onClick={() => setMuscle(muscle === m ? null : m)}>
            {m}
          </button>
        ))}
      </div>

      {trimmed && (
        <section className="card">
          <h2 className="section-title flush">
            <Icon name="play" size={16} /> Videos for “{trimmed}”
          </h2>
          {youtubeApiKey ? (
            <>
              <Seg>
                {(
                  [
                    ['shorts', 'Quick demos'],
                    ['explained', 'Explained'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    className={mode === k ? 'on' : ''}
                    onClick={() => {
                      setMode(k);
                      if (videoQuery) void searchVideos(k);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </Seg>
              {videoQuery !== trimmed && (
                <button className="btn btn-block" onClick={() => searchVideos()} disabled={loading}>
                  <Icon name="search" /> Search videos
                </button>
              )}
              {loading && <p className="muted">Searching…</p>}
              {error && <p className="error">{error}</p>}
              {videos && videoQuery === trimmed && !loading && (
                <div className="yt-results">
                  {videos.length === 0 && <p className="muted">No videos found.</p>}
                  {videos.map((r) => (
                    <button
                      key={r.id}
                      className="yt-result plain"
                      onClick={() => setPreview({ candidate: guess, video: youtubeRef(r, mode) })}
                    >
                      <img src={r.thumbnail} alt="" loading="lazy" className={mode === 'explained' ? 'wide' : ''} />
                      <div className="yt-meta">
                        <div className="yt-title">{r.title}</div>
                        <div className="muted small">{r.science && <span className="sci-badge">Science-based</span>}{r.channel}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="muted small">
              Add a YouTube API key in <Link to="/settings">Settings</Link> to search videos here.
            </p>
          )}
        </section>
      )}

      <h2 className="section-title">Exercises{catalog.length ? ` · ${catalog.length}` : ''}</h2>
      {trimmed && !exact && (
        <button className="row create-row" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          <span>
            Add “<strong>{titleCase(trimmed)}</strong>” as a new exercise
          </span>
        </button>
      )}
      <ul className="list">
        {catalog.map((c) => {
          const own = byName.get(c.name.toLowerCase());
          return (
            <li key={c.name} className="discover-row">
              <button className="row" onClick={() => setPreview({ candidate: c })}>
                <div className="row-main">
                  <div className="row-title">{c.name}</div>
                  <div className="row-sub">
                    {c.muscle}
                    {c.equipment ? ` · ${c.equipment}` : ''}
                    {own && <span className="in-list"> · In your list</span>}
                  </div>
                </div>
              </button>
              <button
                className={`icon-btn ${own?.favorite ? 'accent' : ''}`}
                aria-label={own?.favorite ? 'Remove from favorites' : 'Add to favorites'}
                onClick={() => (own ? toggleFavorite(own) : upsertExercise({ ...c, favorite: true }))}
              >
                <Icon name="star" filled={own?.favorite} />
              </button>
              {!own && (
                <button className="icon-btn accent" aria-label="Add to my exercises" onClick={() => upsertExercise(c)}>
                  <Icon name="plus" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {catalog.length === 0 && !trimmed && <p className="muted">No exercises in this group.</p>}

      <ExercisePreview candidate={preview?.candidate ?? null} initialVideo={preview?.video} onClose={() => setPreview(null)} />
      <ExerciseForm
        open={creating}
        onClose={() => setCreating(false)}
        onSaved={(id) => navigate(`/exercises/${id}`)}
        initialName={titleCase(trimmed)}
        initialMuscle={muscle ?? undefined}
      />
    </div>
  );
}

function titleCase(s: string) {
  return s.trim().replace(/\b\w/g, (c) => c.toUpperCase());
}
