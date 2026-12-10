import {
  DEFAULT_SETTINGS,
  NATIVE_HOST_NAME,
  PROTOCOL_VERSION,
  type DownloadJob,
  type HostMessage,
  type HostRequestType,
  type NativeStateSnapshot,
  type UserSettings,
} from '../src/types';
import { queueReducer, type QueueState } from '../src/utils/queueReducer';
import { extractYouTubeVideo } from '../src/utils/youtube';

const STORAGE_KEYS = {
  HISTORY: 'localgrab_history',
  ACTIVE_JOBS: 'localgrab_active_jobs',
  SETTINGS: 'localgrab_settings',
  CURRENT_VIDEO: 'localgrab_current_video',
};

interface PendingRequest {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export default defineBackground(() => {
  let port: ReturnType<typeof browser.runtime.connectNative> | null = null;
  let connecting = false;
  let hostError: string | null = null;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  const pending = new Map<string, PendingRequest>();

  let queueState: QueueState = { jobs: [], history: [] };
  let currentTabVideo: NativeStateSnapshot['currentTabVideo'] = {
    videoId: null,
    url: null,
    isShorts: false,
  };

  const broadcastState = () => {
    const snapshot: NativeStateSnapshot = {
      connected: port !== null,
      connecting,
      hostError,
      jobs: queueState.jobs,
      history: queueState.history,
      currentTabVideo,
    };
    browser.runtime
      .sendMessage({ type: 'STATE_UPDATED', payload: snapshot })
      .catch(() => {
        // No popup open; ignore
      });
  };

  const persistQueue = async () => {
    try {
      await browser.storage.local.set({
        [STORAGE_KEYS.HISTORY]: queueState.history,
      });
      await browser.storage.session?.set({
        [STORAGE_KEYS.ACTIVE_JOBS]: queueState.jobs,
      });
    } catch {
      // Ignore transient storage errors
    }
  };

  const loadPersistedState = async () => {
    try {
      const localData = await browser.storage.local.get([
        STORAGE_KEYS.HISTORY,
        STORAGE_KEYS.SETTINGS,
      ]);
      const sessionData = (await browser.storage.session?.get([
        STORAGE_KEYS.ACTIVE_JOBS,
        STORAGE_KEYS.CURRENT_VIDEO,
      ])) ?? {};

      queueState = {
        jobs: Array.isArray(sessionData[STORAGE_KEYS.ACTIVE_JOBS])
          ? (sessionData[STORAGE_KEYS.ACTIVE_JOBS] as DownloadJob[])
          : [],
        history: Array.isArray(localData[STORAGE_KEYS.HISTORY])
          ? (localData[STORAGE_KEYS.HISTORY] as DownloadJob[])
          : [],
      };
      if (sessionData[STORAGE_KEYS.CURRENT_VIDEO]) {
        currentTabVideo = sessionData[STORAGE_KEYS.CURRENT_VIDEO] as NativeStateSnapshot['currentTabVideo'];
      }
      if (!localData[STORAGE_KEYS.SETTINGS]) {
        await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: DEFAULT_SETTINGS });
      }
    } catch {
      // Ignore storage initialization errors
    }
  };

  const sendNativeRequest = (
    cmdType: HostRequestType,
    payload: Record<string, unknown> = {},
    timeoutMs = 60_000,
  ): Promise<any> => {
    ensureConnected();
    if (!port) {
      return Promise.reject(
        new Error(hostError || 'Native host is not connected. Open Setup / Doctor to install it.'),
      );
    }

    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Native host request '${cmdType}' timed out.`));
      }, timeoutMs);

      pending.set(id, { resolve, reject, timer });
      try {
        port!.postMessage({
          version: PROTOCOL_VERSION,
          id,
          type: cmdType,
          payload,
        });
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  };

  const handleHostMessage = async (msg: HostMessage) => {
    if (msg.type === 'event' && msg.data) {
      if (
        msg.event === 'download_progress' ||
        msg.event === 'download_complete' ||
        msg.event === 'download_cancelled' ||
        msg.event === 'download_error'
      ) {
        queueState = queueReducer(queueState, {
          type: 'UPSERT_JOB',
          job: msg.data as DownloadJob,
        });
        await persistQueue();
        broadcastState();
      }
      return;
    }

    if (msg.id && pending.has(msg.id)) {
      const entry = pending.get(msg.id)!;
      pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.ok) {
        entry.resolve(msg.data);
      } else {
        const errText = msg.error?.message || 'Native host returned an error.';
        const err = new Error(errText) as Error & { code?: string };
        err.code = msg.error?.code;
        entry.reject(err);
      }
    }
  };

  const scheduleReconnect = () => {
    if (reconnectTimer) return;
    const delayMs = Math.min(30_000, 1000 * Math.pow(2, reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      ensureConnected();
    }, delayMs);
  };

  const ensureConnected = () => {
    if (port || connecting) return;
    connecting = true;
    broadcastState();

    try {
      const nativePort = browser.runtime.connectNative(NATIVE_HOST_NAME);
      port = nativePort;
      connecting = false;
      hostError = null;
      reconnectAttempt = 0;

      nativePort.onMessage.addListener((raw) => {
        void handleHostMessage(raw as HostMessage);
      });

      nativePort.onDisconnect.addListener(() => {
        const errMsg =
          browser.runtime.lastError?.message ||
          'Native host disconnected. Ensure the LocalGrab host is installed.';
        port = null;
        connecting = false;
        hostError = errMsg;

        for (const [id, req] of pending.entries()) {
          clearTimeout(req.timer);
          req.reject(new Error(errMsg));
          pending.delete(id);
        }

        broadcastState();
        scheduleReconnect();
      });

      broadcastState();

      // Sync active/recent jobs after connect or service worker restart
      void sendNativeRequest('get_status', {}, 10_000)
        .then(async (data) => {
          if (Array.isArray(data?.jobs)) {
            queueState = queueReducer(queueState, {
              type: 'SYNC_HOST_JOBS',
              jobs: data.jobs as DownloadJob[],
            });
            await persistQueue();
            broadcastState();
          }
        })
        .catch(() => {
          // Ignore initial sync failure
        });
    } catch (err) {
      port = null;
      connecting = false;
      hostError = err instanceof Error ? err.message : String(err);
      broadcastState();
      scheduleReconnect();
    }
  };

  // Detect active tab URL on startup/tab switch
  const syncActiveTab = async () => {
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.url) {
        const extracted = extractYouTubeVideo(tab.url);
        currentTabVideo = extracted
          ? { videoId: extracted.videoId, url: extracted.canonicalUrl, isShorts: extracted.isShorts }
          : { videoId: null, url: null, isShorts: false };
        await browser.storage.session?.set({ [STORAGE_KEYS.CURRENT_VIDEO]: currentTabVideo });
        broadcastState();
      }
    } catch {
      // Ignore
    }
  };

  browser.tabs.onActivated.addListener(() => {
    void syncActiveTab();
  });

  browser.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (tab.active && changeInfo.url) {
      const extracted = extractYouTubeVideo(changeInfo.url);
      currentTabVideo = extracted
        ? { videoId: extracted.videoId, url: extracted.canonicalUrl, isShorts: extracted.isShorts }
        : { videoId: null, url: null, isShorts: false };
      void browser.storage.session?.set({ [STORAGE_KEYS.CURRENT_VIDEO]: currentTabVideo });
      broadcastState();
    }
  });

  browser.runtime.onMessage.addListener(((message: any, sender: any, sendResponse: (res?: any) => void) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'TAB_VIDEO_CHANGED') {
      if (sender.tab?.active) {
        const p = message.payload || {};
        currentTabVideo = {
          videoId: p.videoId ?? null,
          url: p.canonicalUrl ?? null,
          isShorts: Boolean(p.isShorts),
        };
        void browser.storage.session?.set({ [STORAGE_KEYS.CURRENT_VIDEO]: currentTabVideo });
        broadcastState();
      }
      return false;
    }

    if (message.type === 'GET_STATE') {
      void (async () => {
        await syncActiveTab();
        ensureConnected();
        sendResponse({
          ok: true,
          data: {
            connected: port !== null,
            connecting,
            hostError,
            jobs: queueState.jobs,
            history: queueState.history,
            currentTabVideo,
          } satisfies NativeStateSnapshot,
        });
      })();
      return true;
    }

    if (message.type === 'RETRY_CONNECT') {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      reconnectAttempt = 0;
      ensureConnected();
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'HOST_REQUEST') {
      const { cmdType, payload, timeoutMs } = message;
      void sendNativeRequest(cmdType, payload, timeoutMs)
        .then(async (data) => {
          if (cmdType === 'start_download' && data?.job) {
            queueState = queueReducer(queueState, {
              type: 'UPSERT_JOB',
              job: data.job as DownloadJob,
            });
            await persistQueue();
            broadcastState();
          }
          sendResponse({ ok: true, data });
        })
        .catch((err) => {
          sendResponse({
            ok: false,
            error: {
              code: err.code || 'HOST_ERROR',
              message: err.message || 'Native host request failed.',
            },
          });
        });
      return true;
    }

    if (message.type === 'REMOVE_HISTORY') {
      queueState = queueReducer(queueState, { type: 'REMOVE_HISTORY', jobId: message.jobId });
      void persistQueue().then(() => broadcastState());
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'CLEAR_HISTORY') {
      queueState = queueReducer(queueState, { type: 'CLEAR_HISTORY' });
      void persistQueue().then(() => broadcastState());
      sendResponse({ ok: true });
      return;
    }

    if (message.type === 'UPDATE_SETTINGS') {
      const nextSettings: UserSettings = { ...DEFAULT_SETTINGS, ...message.settings };
      void browser.storage.local
        .set({ [STORAGE_KEYS.SETTINGS]: nextSettings })
        .then(() => sendResponse({ ok: true, data: nextSettings }));
      return true;
    }

    return false;
  }) as Parameters<typeof browser.runtime.onMessage.addListener>[0]);

  void loadPersistedState().then(() => {
    ensureConnected();
    void syncActiveTab();
  });
});
