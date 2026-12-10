import { extractYouTubeVideo } from '../src/utils/youtube';

export default defineContentScript({
  matches: ['https://*.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    let lastHref = '';
    let lastVideoId: string | null = null;

    const reportCurrentVideo = () => {
      const href = window.location.href;
      if (href === lastHref) return;
      lastHref = href;

      const extracted = extractYouTubeVideo(href);
      const nextId = extracted?.videoId ?? null;
      if (nextId === lastVideoId && href === lastHref) return;
      lastVideoId = nextId;

      browser.runtime
        .sendMessage({
          type: 'TAB_VIDEO_CHANGED',
          payload: extracted ?? { videoId: null, canonicalUrl: null, isShorts: false },
        })
        .catch(() => {
          // Background service worker may be waking up or popup closed
        });
    };

    // Initial report
    reportCurrentVideo();

    // YouTube SPA navigation events
    window.addEventListener('yt-navigate-finish', reportCurrentVideo);
    window.addEventListener('yt-page-data-updated', reportCurrentVideo);
    window.addEventListener('popstate', reportCurrentVideo);

    // Fallback observer for URL mutations without yt-navigate-finish
    const observer = new MutationObserver(() => {
      if (window.location.href !== lastHref) {
        reportCurrentVideo();
      }
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  },
});

