import type { VideoPlatform, VideoRef } from './db';

export interface ParsedVideo {
  platform: VideoPlatform;
  embedUrl: string | null;
  /** Portrait (shorts/reels) vs landscape (regular videos) */
  vertical: boolean;
}

export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{6,})/);
      if (m) return m[2];
      return u.searchParams.get('v');
    }
  } catch {
    /* not a URL */
  }
  return null;
}

export function instagramId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (!u.hostname.replace(/^www\./, '').endsWith('instagram.com')) return null;
    const m = u.pathname.match(/^\/(?:[\w.]+\/)?(reel|reels|p|tv)\/([\w-]+)/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

export function parseVideo(url: string): ParsedVideo {
  const yt = youtubeId(url);
  if (yt) {
    return {
      platform: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1`,
      vertical: /\/shorts\//.test(url),
    };
  }
  const ig = instagramId(url);
  if (ig) {
    return { platform: 'instagram', embedUrl: `https://www.instagram.com/reel/${ig}/embed`, vertical: true };
  }
  return { platform: 'other', embedUrl: null, vertical: false };
}

export function toVideoRef(url: string, title?: string): VideoRef | null {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  return { url: trimmed, platform: parseVideo(trimmed).platform, title };
}

export function youtubeSearchUrl(exercise: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(`${exercise} proper form #shorts`)}`;
}

export function instagramSearchUrl(exercise: string): string {
  return `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(`${exercise} form`)}`;
}

export interface YouTubeResult {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
  /** From an evidence-based coach (Jeff Nippard, Renaissance Periodization, …). */
  science?: boolean;
}

export type SearchMode = 'shorts' | 'explained';

/**
 * Evidence-based lifting coaches, preferred as form guides. Matched against the channel name.
 * The first few are also named in the search itself.
 */
export const SCIENCE_CHANNELS = [
  'Jeff Nippard',
  'Renaissance Periodization',
  'Jeremy Ethier',
  'Squat University',
  'Built With Science',
  'Stronger By Science',
  'Menno Henselmans',
  'Barbell Medicine',
  'Juggernaut Training Systems',
  'Calgary Barbell',
  '3DMJ',
  'Mike Israetel',
];
const SEARCH_NAMES = SCIENCE_CHANNELS.slice(0, 4);

export function isScienceChannel(channel: string): boolean {
  const c = channel.toLowerCase();
  return SCIENCE_CHANNELS.some((n) => c.includes(n.toLowerCase()));
}

// Cache results for the session: every search costs 100 of the 10,000 daily quota units.
const cache = new Map<string, YouTubeResult[]>();

/**
 * Search YouTube for form guides. Needs a YouTube Data API v3 key.
 * - shorts: quick form demos (< 4 min)
 * - explained: longer "how to" tutorials that explain technique
 *
 * Videos from evidence-based coaches like Jeff Nippard come first. If the first search finds
 * fewer than 3 of those, a normal search fills in the best other videos (one extra search).
 */
export async function searchYouTubeShorts(
  query: string,
  apiKey: string,
  mode: SearchMode = 'shorts',
): Promise<YouTubeResult[]> {
  const cacheKey = `${mode}:${query.trim().toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const topic = mode === 'shorts' ? `${query} form` : `how to ${query} proper form technique`;
  const science = (await ytSearch(`${topic} (${SEARCH_NAMES.join('|')})`, apiKey, mode)).filter((r) => r.science);
  let results = science;
  if (science.length < 3) {
    const general = await ytSearch(mode === 'shorts' ? `${topic} #shorts` : topic, apiKey, mode);
    const seen = new Set(science.map((r) => r.id));
    // Science-based videos the general search turned up count too.
    const sorted = [...general.filter((r) => r.science), ...general.filter((r) => !r.science)];
    results = [...science, ...sorted.filter((r) => !seen.has(r.id))];
  }
  cache.set(cacheKey, results);
  return results;
}

async function ytSearch(q: string, apiKey: string, mode: SearchMode): Promise<YouTubeResult[]> {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoDuration: mode === 'shorts' ? 'short' : 'medium',
    videoEmbeddable: 'true',
    relevanceLanguage: 'en',
    maxResults: '12',
    q,
    key: apiKey,
  });
  // In `npm run dev` the request goes through Vite's proxy, which presents it as
  // coming from the GitHub Pages site so a website-restricted key works on the PC.
  const host = import.meta.env.DEV ? '/yt-api' : 'https://www.googleapis.com';
  const res = await fetch(`${host}/youtube/v3/search?${params}`);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const reason = body?.error?.errors?.[0]?.reason ?? '';
    if (reason === 'quotaExceeded') throw new Error('Daily YouTube search limit reached — try again tomorrow.');
    if (res.status === 403 && /referer|blocked/i.test(body?.error?.message ?? ''))
      throw new Error('Your API key is restricted to another website. Check the key restrictions in Google Cloud.');
    if (res.status === 400 && /key/i.test(body?.error?.message ?? '')) throw new Error('That API key is not valid.');
    throw new Error(body?.error?.message ?? `YouTube search failed (${res.status})`);
  }
  const data = await res.json();
  return (data.items ?? [])
    .filter((it: any) => it.id?.videoId)
    .map((it: any) => ({
      id: it.id.videoId,
      title: decodeEntities(it.snippet.title),
      channel: it.snippet.channelTitle,
      thumbnail: it.snippet.thumbnails?.high?.url ?? it.snippet.thumbnails?.default?.url,
      science: isScienceChannel(it.snippet.channelTitle ?? ''),
    }));
}

export function youtubeRef(r: YouTubeResult, mode: SearchMode = 'shorts'): VideoRef {
  return {
    url: mode === 'shorts' ? `https://www.youtube.com/shorts/${r.id}` : `https://www.youtube.com/watch?v=${r.id}`,
    platform: 'youtube',
    title: r.title,
  };
}

function decodeEntities(s: string): string {
  if (typeof document === 'undefined') return s;
  const el = document.createElement('textarea');
  el.innerHTML = s;
  return el.value;
}
