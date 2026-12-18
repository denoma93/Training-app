import { useEffect, useRef, useState } from 'react';
import { db, type Exercise, type VideoRef } from '../lib/db';
import {
  instagramSearchUrl,
  parseVideo,
  searchYouTubeShorts,
  toVideoRef,
  youtubeSearchUrl,
  type YouTubeResult,
} from '../lib/video';
import { useSettings } from '../lib/settings';
import { Icon } from './Icon';
import { Link } from 'react-router-dom';

export function VideoEmbed({ video }: { video: VideoRef }) {
  const p = parseVideo(video.url);
  if (!p.embedUrl) {
    return (
      <a className="video-link" href={video.url} target="_blank" rel="noreferrer">
        <Icon name="external" /> {video.title ?? video.url}
      </a>
    );
  }
  return (
    <div className={`video ${p.vertical ? 'vertical' : ''} ${p.platform}`}>
      <iframe
        src={p.embedUrl}
        title={video.title ?? 'Exercise video'}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowFullScreen
      />
    </div>
  );
}

// Exercises already auto-searched this session, so we never burn API quota twice.
const autoSearched = new Set<string>();

export function VideoPanel({ exercise }: { exercise: Exercise }) {
  const { youtubeApiKey } = useSettings();
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<YouTubeResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [index, setIndex] = useState(0);

  const videos = exercise.videos;
  const current = videos[Math.min(index, videos.length - 1)];

  async function save(ref: VideoRef) {
    if (videos.some((v) => v.url === ref.url)) return;
    await db.exercises.update(exercise.id, { videos: [...videos, ref] });
    setIndex(videos.length);
  }

  async function addUrl() {
    const ref = toVideoRef(url);
    if (!ref) {
      setError('Paste a full link, e.g. https://youtube.com/shorts/… or https://instagram.com/reel/…');
      return;
    }
    setError('');
    setUrl('');
    await save(ref);
  }

  async function remove(v: VideoRef) {
    await db.exercises.update(exercise.id, { videos: videos.filter((x) => x.url !== v.url) });
    setIndex(0);
  }

  // Automatic videos: with an API key and nothing saved yet, find a Short and save the top hit.
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current || !youtubeApiKey || videos.length || autoSearched.has(exercise.id)) return;
    ran.current = true;
    autoSearched.add(exercise.id);
    void search(true);
  }, [youtubeApiKey, exercise.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function search(autoSave = false) {
    setSearching(true);
    setError('');
    try {
      const found = await searchYouTubeShorts(exercise.name, youtubeApiKey);
      setResults(found);
      if (autoSave && found[0]) {
        await save({ url: `https://www.youtube.com/shorts/${found[0].id}`, platform: 'youtube', title: found[0].title });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="video-panel">
      {current ? (
        <>
          <VideoEmbed key={current.url} video={current} />
          <div className="video-nav">
            {videos.length > 1 && (
              <div className="chips">
                {videos.map((v, i) => (
                  <button key={v.url} className={`chip ${v === current ? 'on' : ''}`} onClick={() => setIndex(i)}>
                    {v.platform === 'instagram' ? 'IG' : v.platform === 'youtube' ? 'YT' : 'Link'} {i + 1}
                  </button>
                ))}
              </div>
            )}
            <span className="spacer" />
            <a className="chip" href={current.url} target="_blank" rel="noreferrer">
              <Icon name="external" size={14} /> Open
            </a>
            <button className="chip danger" onClick={() => remove(current)}>
              <Icon name="trash" size={14} /> Remove
            </button>
          </div>
        </>
      ) : (
        <p className="muted">
          {searching ? 'Finding a form video…' : 'No video yet.'}
        </p>
      )}

      <h3 className="section-title">Find a video</h3>
      {youtubeApiKey ? (
        <button className="btn btn-block" onClick={() => search()} disabled={searching}>
          <Icon name="search" /> {searching ? 'Searching…' : `Search YouTube Shorts for “${exercise.name}”`}
        </button>
      ) : (
        <p className="muted small">
          Add a YouTube API key in <Link to="/settings">Settings</Link> to search here.
        </p>
      )}
      <div className="btn-row">
        <a className="btn btn-ghost" href={youtubeSearchUrl(exercise.name)} target="_blank" rel="noreferrer">
          YouTube <Icon name="external" size={14} />
        </a>
        <a className="btn btn-ghost" href={instagramSearchUrl(exercise.name)} target="_blank" rel="noreferrer">
          Instagram <Icon name="external" size={14} />
        </a>
      </div>

      {results && (
        <div className="yt-results">
          {results.length === 0 && <p className="muted">No results.</p>}
          {results.map((r) => {
            const ref: VideoRef = { url: `https://www.youtube.com/shorts/${r.id}`, platform: 'youtube', title: r.title };
            const saved = videos.some((v) => v.url === ref.url);
            return (
              <div key={r.id} className="yt-result">
                <a href={ref.url} target="_blank" rel="noreferrer">
                  <img src={r.thumbnail} alt="" loading="lazy" />
                </a>
                <div className="yt-meta">
                  <div className="yt-title">{r.title}</div>
                  <div className="muted small">{r.science && <span className="sci-badge">Science-based</span>}{r.channel}</div>
                  <button className={`chip ${saved ? 'on' : ''}`} disabled={saved} onClick={() => save(ref)}>
                    {saved ? <><Icon name="check" size={14} /> Saved</> : <><Icon name="plus" size={14} /> Save</>}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <h3 className="section-title">Paste a link</h3>
      <div className="inline-form">
        <input
          type="url"
          placeholder="https://youtube.com/shorts/… or instagram.com/reel/…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addUrl()}
        />
        <button className="btn" onClick={addUrl} disabled={!url.trim()}>
          Save
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
