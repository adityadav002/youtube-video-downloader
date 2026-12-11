import { extractYouTubeVideo } from '../src/utils/youtube';

export default defineContentScript({
  matches: ['https://*.youtube.com/*'],
  runAt: 'document_idle',
  main() {
    let lastHref = '';
    let lastVideoId: string | null = null;
    let observer: MutationObserver | null = null;

    const teardown = () => {
      window.removeEventListener('yt-navigate-finish', reportCurrentVideo);
      window.removeEventListener('yt-page-data-updated', reportCurrentVideo);
      window.removeEventListener('popstate', reportCurrentVideo);
      observer?.disconnect();
      observer = null;
    };

    const reportCurrentVideo = () => {
      if (!browser.runtime?.id) {
        teardown();
        return;
      }

      const href = window.location.href;
      if (href === lastHref) return;
      lastHref = href;

      const extracted = extractYouTubeVideo(href);
      const nextId = extracted?.videoId ?? null;
      if (nextId === lastVideoId && href === lastHref) return;
      lastVideoId = nextId;

      try {
        browser.runtime
          .sendMessage({
            type: 'TAB_VIDEO_CHANGED',
            payload: extracted ?? { videoId: null, canonicalUrl: null, isShorts: false },
          })
          .catch(() => {
            // Background service worker may be waking up or context invalidated
          });
      } catch {
        // Synchronous "Extension context invalidated." after extension reload
        teardown();
      }
    };

    // Initial report
    reportCurrentVideo();

    // YouTube SPA navigation events
    window.addEventListener('yt-navigate-finish', reportCurrentVideo);
    window.addEventListener('yt-page-data-updated', reportCurrentVideo);
    window.addEventListener('popstate', reportCurrentVideo);

    // Fallback observer for URL mutations without yt-navigate-finish
    observer = new MutationObserver(() => {
      if (window.location.href !== lastHref) {
        reportCurrentVideo();
      }
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  },
});
