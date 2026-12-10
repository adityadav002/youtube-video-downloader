import { describe, expect, it } from 'vitest';
import { extractYouTubeVideo, formatBytes, formatDuration } from '../youtube';

describe('extractYouTubeVideo', () => {
  it('extracts standard watch URLs', () => {
    const res = extractYouTubeVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s');
    expect(res).toEqual({
      videoId: 'dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      isShorts: false,
    });
  });

  it('extracts youtu.be short links', () => {
    const res = extractYouTubeVideo('https://youtu.be/dQw4w9WgXcQ?si=xyz');
    expect(res?.videoId).toBe('dQw4w9WgXcQ');
    expect(res?.isShorts).toBe(false);
  });

  it('extracts YouTube Shorts URLs', () => {
    const res = extractYouTubeVideo('https://www.youtube.com/shorts/fLxK5itd6VY');
    expect(res).toEqual({
      videoId: 'fLxK5itd6VY',
      canonicalUrl: 'https://www.youtube.com/watch?v=fLxK5itd6VY',
      isShorts: true,
    });
  });

  it('rejects non-https, playlists, channels, and lookalike hosts', () => {
    expect(extractYouTubeVideo('http://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractYouTubeVideo('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(extractYouTubeVideo('https://www.youtube.com/playlist?list=PL123')).toBeNull();
    expect(extractYouTubeVideo('https://www.youtube.com/@channel')).toBeNull();
    expect(extractYouTubeVideo('')).toBeNull();
  });

  it('formats durations and byte sizes', () => {
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3661)).toBe('1:01:01');
    expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.5 MB');
  });
});

