import { afterEach, describe, expect, it, vi } from 'vitest';
import { isScienceChannel, searchYouTubeShorts } from '../video';

const item = (id: string, channel: string) => ({ id: { videoId: id }, snippet: { title: id, channelTitle: channel, thumbnails: {} } });
function mockYouTube(byQuery: (q: string) => ReturnType<typeof item>[]) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const q = new URL(url, 'http://x').searchParams.get('q')!;
    calls.push(q);
    return new Response(JSON.stringify({ items: byQuery(q) }), { status: 200 });
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe('YouTube search', () => {
  it('recognises science-based channels', () => {
    expect(isScienceChannel('Jeff Nippard')).toBe(true);
    expect(isScienceChannel('Renaissance Periodization')).toBe(true);
    expect(isScienceChannel('GymBro Clips')).toBe(false);
  });

  it('uses science-based videos and skips the second search when there are enough', async () => {
    const calls = mockYouTube(() => [item('a', 'Random Gym'), item('b', 'Jeff Nippard'), item('c', 'Squat University'), item('d', 'Jeremy Ethier')]);
    const r = await searchYouTubeShorts('test lift one', 'k');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('Jeff Nippard');
    expect(r.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(r.every((x) => x.science)).toBe(true);
  });

  it('falls back to the best general videos when no science-based ones are found', async () => {
    const calls = mockYouTube((q) => (q.includes('|') ? [item('a', 'Random Gym')] : [item('x', 'Best Form Tips'), item('y', 'Lifter Z')]));
    const r = await searchYouTubeShorts('test lift two', 'k');
    expect(calls).toHaveLength(2);
    expect(r.map((x) => x.id)).toEqual(['x', 'y']);
  });

  it('puts the few science-based finds first, then the rest', async () => {
    mockYouTube((q) => (q.includes('|') ? [item('n', 'Jeff Nippard'), item('a', 'Random')] : [item('x', 'Other'), item('n', 'Jeff Nippard'), item('r', 'Renaissance Periodization')]));
    const r = await searchYouTubeShorts('test lift three', 'k');
    expect(r.map((x) => x.id)).toEqual(['n', 'r', 'x']);
  });
});
