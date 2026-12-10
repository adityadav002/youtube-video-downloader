const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export interface ExtractedVideo {
  videoId: string;
  canonicalUrl: string;
  isShorts: boolean;
}

export function extractYouTubeVideo(rawUrl: string): ExtractedVideo | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;

  const parts = parsed.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;
  let isShorts = false;

  if (host === 'youtu.be') {
    if (parts.length === 1) {
      videoId = parts[0];
    }
  } else if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
    videoId = parsed.searchParams.get('v');
  } else if (parts.length === 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
    videoId = parts[1];
    isShorts = parts[0] === 'shorts';
  }

  if (!videoId || !VIDEO_ID_REGEX.test(videoId)) {
    return null;
  }

  return {
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    isShorts,
  };
}

export function formatBytes(bytes?: number | null): string {
  if (bytes == null || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || seconds < 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const mm = String(mins).padStart(hrs > 0 ? 2 : 1, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatEta(seconds?: number | null): string {
  if (seconds == null || seconds < 0) return '—';
  return formatDuration(seconds);
}

