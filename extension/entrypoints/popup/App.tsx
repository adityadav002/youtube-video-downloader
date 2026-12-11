import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FolderOpen,
  History,
  Layers,
  Link2,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Stethoscope,
  Trash2,
  XCircle,
  AlertCircle,
  CheckCircle2,
  Sun,
  Moon,
  Monitor,
  Search,
  LogIn,
  LogOut,
  Upload,
  ExternalLink,
  X,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type DoctorReport,
  type DownloadJob,
  type FormatPreset,
  type NativeStateSnapshot,
  type UserSettings,
  type VideoInfo,
} from '../../src/types';
import { extractYouTubeVideo, formatBytes, formatEta } from '../../src/utils/youtube';
import { FirstRunNotice } from '../../src/components/FirstRunNotice';
import { VideoCard } from '../../src/components/VideoCard';
import { DoctorPanel } from '../../src/components/DoctorPanel';

type TabId = 'download' | 'queue' | 'settings' | 'doctor';

const SETTINGS_KEY = 'vidora_settings';

async function sendBgMessage<T = any>(message: Record<string, unknown>): Promise<T> {
  const res = (await browser.runtime.sendMessage(message)) as
    | { ok?: boolean; data?: T; error?: { message?: string } }
    | undefined;
  if (!res?.ok) {
    throw new Error(res?.error?.message || 'Request failed');
  }
  return res.data as T;
}

export default function App() {
  const [tab, setTab] = useState<TabId>('download');
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const [state, setState] = useState<NativeStateSnapshot>({
    connected: false,
    connecting: true,
    hostError: null,
    jobs: [],
    history: [],
    currentTabVideo: { videoId: null, url: null, isShorts: false },
    accountConnected: false,
    incognitoLoginPending: false,
  });

  // Download tab state
  const [urlInput, setUrlInput] = useState('');
  const [videoInfo, setVideoInfo] = useState<VideoInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [preset, setPreset] = useState<FormatPreset>('best_mp4');
  const [resolution, setResolution] = useState<number>(1080);
  const [subtitles, setSubtitles] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState('en');
  const [thumbnail, setThumbnail] = useState(false);
  const [startingDownload, setStartingDownload] = useState(false);
  const [actionMsg, setActionMsg] = useState<{ type: 'error' | 'ok'; text: string } | null>(null);
  const [urlEditedByUser, setUrlEditedByUser] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);

  // Doctor state
  const [doctorReport, setDoctorReport] = useState<DoctorReport | null>(null);
  const [doctorLoading, setDoctorLoading] = useState(false);

  // Theme application
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark =
      settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
    root.classList.toggle('dark', isDark);
  }, [settings.theme]);

  // Initial load: settings + background state
  useEffect(() => {
    void (async () => {
      const stored = await browser.storage.local.get(SETTINGS_KEY);
      if (stored[SETTINGS_KEY]) {
        const merged = { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] as Partial<UserSettings>) };
        setSettings(merged);
        setPreset(merged.defaultPreset);
        setResolution(merged.defaultResolution);
      }
      setSettingsLoaded(true);

      try {
        const snap = await sendBgMessage<NativeStateSnapshot>({ type: 'GET_STATE' });
        setState(snap);
        if (snap.currentTabVideo.url) {
          setUrlInput(snap.currentTabVideo.url);
        }
      } catch {
        // Ignore initial error
      }
    })();

    const listener = (msg: any) => {
      if (msg?.type === 'STATE_UPDATED' && msg.payload) {
        setState(msg.payload as NativeStateSnapshot);
      }
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  }, []);

  const extracted = useMemo(() => extractYouTubeVideo(urlInput), [urlInput]);

  const fetchVideoInfo = async (canonicalUrl: string) => {
    if (!state.connected) return;
    setInfoLoading(true);
    setInfoError(null);
    try {
      const info = await sendBgMessage<VideoInfo>({
        type: 'HOST_REQUEST',
        cmdType: 'get_info',
        payload: {
          url: canonicalUrl,
          use_account_cookies: Boolean(settings.useAccountCookies && state.accountConnected),
        },
      });
      setVideoInfo(info);
    } catch (err) {
      setVideoInfo(null);
      setInfoError(err instanceof Error ? err.message : 'Failed to inspect video.');
    } finally {
      setInfoLoading(false);
    }
  };

  // Reuse cached VideoInfo on popup open without triggering extract_info automatically
  useEffect(() => {
    if (!extracted) {
      setVideoInfo(null);
      setInfoError(null);
      return;
    }

    let cancelled = false;
    void sendBgMessage<VideoInfo | null>({
      type: 'GET_CACHED_INFO',
      videoId: extracted.videoId,
    })
      .then((cached) => {
        if (cancelled) return;
        if (cached) {
          setVideoInfo(cached);
          setInfoError(null);
        } else {
          setVideoInfo(null);
        }
      })
      .catch(() => {
        // Ignore cache lookup failure
      });

    return () => {
      cancelled = true;
    };
  }, [extracted?.videoId]);

  // Debounced fetch only when the user manually edits/pastes a URL
  useEffect(() => {
    if (!urlEditedByUser || !state.connected || !extracted) return;
    const timer = setTimeout(() => {
      void fetchVideoInfo(extracted.canonicalUrl);
    }, 700);
    return () => clearTimeout(timer);
  }, [urlInput, urlEditedByUser, state.connected]);

  const loadDoctor = async () => {
    if (!state.connected) return;
    setDoctorLoading(true);
    try {
      const report = await sendBgMessage<DoctorReport>({
        type: 'HOST_REQUEST',
        cmdType: 'doctor',
        payload: {},
      });
      setDoctorReport(report);
    } catch {
      // Ignore
    } finally {
      setDoctorLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'doctor' && state.connected && !doctorReport) {
      void loadDoctor();
    }
  }, [tab, state.connected]);

  const saveSettings = async (next: UserSettings) => {
    setSettings(next);
    await sendBgMessage({ type: 'UPDATE_SETTINGS', settings: next });
  };

  const handleStartDownload = async (overrideJob?: DownloadJob) => {
    const targetUrl = overrideJob?.url ?? extracted?.canonicalUrl;
    if (!targetUrl) return;
    setStartingDownload(true);
    setActionMsg(null);
    try {
      await sendBgMessage({
        type: 'HOST_REQUEST',
        cmdType: 'start_download',
        payload: {
          url: targetUrl,
          title: overrideJob?.title ?? videoInfo?.title,
          format_preset: overrideJob?.format_preset ?? preset,
          resolution:
            (overrideJob?.format_preset ?? preset) === 'video_resolution'
              ? (overrideJob?.resolution ?? resolution)
              : null,
          download_subtitles: subtitles,
          subtitle_lang: subtitleLang,
          download_thumbnail: thumbnail,
          download_dir: settings.downloadDir || null,
          filename_template: settings.filenameTemplate,
          rate_limit: settings.rateLimit || null,
          concurrency: settings.concurrency,
          use_account_cookies: Boolean(settings.useAccountCookies && state.accountConnected),
        },
      });
      setActionMsg({ type: 'ok', text: 'Download added to queue.' });
      setTab('queue');
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to start download.',
      });
    } finally {
      setStartingDownload(false);
    }
  };

  const handleCancel = async (jobId: string) => {
    try {
      await sendBgMessage({
        type: 'HOST_REQUEST',
        cmdType: 'cancel',
        payload: { job_id: jobId },
      });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to cancel job.',
      });
    }
  };

  const handleOpenFolder = async (filePath: string, downloadDir?: string) => {
    try {
      await sendBgMessage({
        type: 'HOST_REQUEST',
        cmdType: 'open_folder',
        payload: { path: filePath, download_dir: downloadDir ?? null },
      });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not open folder.',
      });
    }
  };

  const handleStartIncognito = async () => {
    setAccountBusy(true);
    setActionMsg(null);
    try {
      await sendBgMessage({ type: 'START_INCOGNITO_LOGIN' });
      setActionMsg({
        type: 'ok',
        text: 'Sign in to YouTube in the incognito window, then click "Capture Cookies".',
      });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to start incognito sign-in.',
      });
    } finally {
      setAccountBusy(false);
    }
  };

  const handleCompleteIncognito = async () => {
    setAccountBusy(true);
    setActionMsg(null);
    try {
      await sendBgMessage({ type: 'COMPLETE_INCOGNITO_LOGIN' });
      await saveSettings({ ...settings, useAccountCookies: true });
      setActionMsg({ type: 'ok', text: 'Account cookies saved securely.' });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to capture cookies.',
      });
    } finally {
      setAccountBusy(false);
    }
  };

  const handleDisconnectAccount = async () => {
    setAccountBusy(true);
    setActionMsg(null);
    try {
      await sendBgMessage({ type: 'HOST_REQUEST', cmdType: 'disconnect_account', payload: {} });
      await saveSettings({ ...settings, useAccountCookies: false });
      setActionMsg({ type: 'ok', text: 'Account disconnected and stored cookies deleted.' });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to disconnect account.',
      });
    } finally {
      setAccountBusy(false);
    }
  };

  const handleImportCookiesFile = async (file: File) => {
    setAccountBusy(true);
    setActionMsg(null);
    try {
      const text = await file.text();
      await sendBgMessage({
        type: 'HOST_REQUEST',
        cmdType: 'save_account_cookies',
        payload: { cookies_txt: text },
      });
      await saveSettings({ ...settings, useAccountCookies: true });
      setActionMsg({ type: 'ok', text: 'Imported cookies.txt securely.' });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to import cookies.txt.',
      });
    } finally {
      setAccountBusy(false);
    }
  };

  const activeCount = state.jobs.length;

  return (
    <div className="flex h-[560px] flex-col bg-light-background text-light-on-surface dark:bg-dark-background dark:text-dark-on-surface">
      {settingsLoaded && !settings.acceptedTermsNotice && (
        <FirstRunNotice
          onAccept={() => void saveSettings({ ...settings, acceptedTermsNotice: true })}
        />
      )}

      {/* Extension Header */}
      <header className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-light-outline-variant bg-light-surface/90 px-4 backdrop-blur-md dark:border-dark-outline-variant dark:bg-dark-surface/90">
        <div className="flex min-w-0 items-center gap-2">
          <img
            src="/icon/128.png"
            alt="Vidora"
            className="h-6 w-6 shrink-0 rounded-[6px] object-cover"
          />
          <span className="truncate text-[14px] font-semibold leading-[20px] tracking-[-0.1px]">
            Vidora
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('doctor')}
            title={state.connected ? 'Host connected — open Doctor' : 'Host disconnected — open Doctor'}
            className="inline-flex items-center gap-1.5 rounded-full border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 transition hover:border-light-primary dark:border-dark-outline-variant dark:bg-dark-surface-container dark:hover:border-dark-primary"
          >
            <span
              role="status"
              aria-label={state.connected ? 'Host connected' : 'Host disconnected'}
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                state.connected
                  ? 'bg-light-success dark:bg-dark-success'
                  : 'bg-light-error dark:bg-dark-error'
              }`}
            />
            <span className="text-[11px] font-medium leading-[14px] tracking-[0.2px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {state.connected ? 'Host' : 'Offline'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const order: UserSettings['theme'][] = ['system', 'light', 'dark'];
              const nextTheme = order[(order.indexOf(settings.theme) + 1) % order.length];
              void saveSettings({ ...settings, theme: nextTheme });
            }}
            aria-label="Toggle color theme"
            title={`Theme: ${settings.theme}`}
            className="rounded-[8px] p-1.5 text-light-on-surface-variant transition hover:bg-light-surface-container dark:text-dark-on-surface-variant dark:hover:bg-dark-surface-container"
          >
            {settings.theme === 'light' ? (
              <Sun className="h-4 w-4" />
            ) : settings.theme === 'dark' ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Monitor className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Top Tab Bar */}
      <nav
        aria-label="Extension sections"
        className="grid shrink-0 grid-cols-4 border-b border-light-outline-variant bg-light-surface px-4 dark:border-dark-outline-variant dark:bg-dark-surface"
      >
        {[
          { id: 'download' as const, label: 'Download', icon: Download },
          { id: 'queue' as const, label: 'Queue', icon: Layers, count: activeCount },
          { id: 'settings' as const, label: 'Settings', icon: SlidersHorizontal },
          { id: 'doctor' as const, label: 'Doctor', icon: Stethoscope },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`flex items-center justify-center gap-1 border-b-2 py-2.5 text-[12px] font-medium leading-[16px] tracking-[0.1px] transition ${
                active
                  ? 'border-light-primary text-light-on-surface dark:border-dark-primary dark:text-dark-on-surface'
                  : 'border-transparent text-light-on-surface-variant hover:text-light-on-surface dark:text-dark-on-surface-variant dark:hover:text-dark-on-surface'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="rounded-full bg-light-primary-container px-1.5 text-[11px] font-medium leading-[14px] tabular-nums text-light-on-primary-container dark:bg-dark-primary-container dark:text-dark-on-primary-container">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Update Available Banner */}
      {state.updateAvailable && (
        <div className="mx-4 mt-3 flex shrink-0 items-center justify-between gap-2 rounded-[8px] border border-light-outline-variant bg-light-primary-container px-3 py-2 text-[11px] text-light-on-primary-container dark:border-dark-outline-variant dark:bg-dark-primary-container dark:text-dark-on-primary-container">
          <a
            href={state.updateAvailable.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 font-medium hover:underline"
          >
            <span>Update available (v{state.updateAvailable.version})</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
          <button
            type="button"
            aria-label="Dismiss update notice"
            onClick={() => void sendBgMessage({ type: 'DISMISS_UPDATE' })}
            className="rounded p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Host Disconnected Banner */}
      {!state.connected && tab !== 'doctor' && (
        <div className="mx-4 mt-3 flex shrink-0 items-center justify-between rounded-[8px] border border-light-outline-variant bg-light-warning-container/70 px-3 py-2 text-[11px] text-light-on-warning-container dark:border-dark-outline-variant dark:bg-dark-warning-container/50 dark:text-dark-on-warning-container">
          <span>Native helper is not connected.</span>
          <button
            type="button"
            onClick={() => setTab('doctor')}
            className="font-semibold underline hover:no-underline"
          >
            Open Setup
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 space-y-3 overflow-y-auto p-4">
        {actionMsg && (
          <div
            className={`flex items-center gap-2 rounded-[8px] border border-light-outline-variant px-3 py-2 text-[12px] dark:border-dark-outline-variant ${
              actionMsg.type === 'error'
                ? 'bg-light-error-container text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container'
                : 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container'
            }`}
          >
            {actionMsg.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{actionMsg.text}</span>
          </div>
        )}

        {tab === 'download' && (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-medium leading-[16px] tracking-[0.1px] text-light-on-surface dark:text-dark-on-surface">
                YouTube Video or Shorts URL
              </span>
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  <Link2 className="h-4 w-4" />
                </span>
                <input
                  id="yt-url"
                  type="url"
                  value={urlInput}
                  onChange={(e) => {
                    setUrlEditedByUser(true);
                    setUrlInput(e.target.value);
                  }}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest py-2 pl-8 pr-20 font-mono text-[12px] leading-[16px] text-light-on-surface placeholder:text-light-on-surface-variant/60 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container-lowest dark:text-dark-on-surface dark:placeholder:text-dark-on-surface-variant/60"
                />
                <button
                  type="button"
                  disabled={!state.connected || !extracted || infoLoading}
                  onClick={() => extracted && void fetchVideoInfo(extracted.canonicalUrl)}
                  title="Inspect video metadata"
                  className="absolute right-1.5 inline-flex items-center gap-1 rounded-[6px] bg-light-surface-container px-2 py-1 text-[11px] font-medium text-light-on-surface transition hover:bg-light-surface-container-high disabled:opacity-50 dark:bg-dark-surface-container dark:text-dark-on-surface dark:hover:bg-dark-surface-container-high"
                >
                  <Search className="h-3 w-3" />
                  Inspect
                </button>
              </div>
            </label>

            {infoLoading && (
              <div className="flex items-center gap-2 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 text-[12px] text-light-on-surface-variant dark:border-dark-outline-variant dark:bg-dark-surface-container-low dark:text-dark-on-surface-variant">
                <Loader2 className="h-4 w-4 animate-spin text-light-primary dark:text-dark-primary" />
                <span>Inspecting video metadata...</span>
              </div>
            )}

            {infoError && (
              <div className="rounded-[12px] border border-light-outline-variant bg-light-error-container p-3 text-[12px] text-light-on-error-container dark:border-dark-outline-variant dark:bg-dark-error-container dark:text-dark-on-error-container">
                {infoError}
              </div>
            )}

            {videoInfo && (
              <VideoCard info={videoInfo} isShorts={extracted?.isShorts} />
            )}

            {/* Format Picker Card */}
            <div className="flex flex-col gap-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
              <label className="flex flex-col gap-1">
                <span className="text-[12px] font-medium leading-[16px] tracking-[0.1px] text-light-on-surface dark:text-dark-on-surface">
                  Format
                </span>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as FormatPreset)}
                  className="w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-2 text-[13px] leading-[18px] text-light-on-surface focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container dark:text-dark-on-surface"
                >
                  <option value="best_mp4">Best Video + Audio (MP4)</option>
                  <option value="video_resolution">Specific Resolution (MP4)</option>
                  <option value="audio_m4a">Audio Only (M4A)</option>
                  <option value="audio_mp3">Audio Only (MP3)</option>
                </select>
              </label>

              {preset === 'video_resolution' && (
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] font-medium leading-[16px] tracking-[0.1px] text-light-on-surface dark:text-dark-on-surface">
                    Max Resolution
                  </span>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(Number(e.target.value))}
                    className="w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-2 font-mono text-[12px] text-light-on-surface focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container dark:text-dark-on-surface"
                  >
                    {(videoInfo?.resolutions?.length
                      ? videoInfo.resolutions
                      : [2160, 1440, 1080, 720, 480, 360]
                    ).map((h) => (
                      <option key={h} value={h}>
                        {h}p
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-5 pt-0.5 text-[13px]">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={subtitles}
                    onChange={(e) => setSubtitles(e.target.checked)}
                    className="h-3.5 w-3.5 rounded-[4px] border-light-outline-variant accent-accent dark:border-dark-outline-variant"
                  />
                  <span>Subtitles</span>
                </label>
                {subtitles && (
                  <input
                    type="text"
                    value={subtitleLang}
                    onChange={(e) => setSubtitleLang(e.target.value)}
                    placeholder="en"
                    aria-label="Subtitle language"
                    className="w-14 rounded-[6px] border border-light-outline-variant bg-light-surface-container-low px-2 py-0.5 font-mono text-[12px] focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container"
                  />
                )}
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={thumbnail}
                    onChange={(e) => setThumbnail(e.target.checked)}
                    className="h-3.5 w-3.5 rounded-[4px] border-light-outline-variant accent-accent dark:border-dark-outline-variant"
                  />
                  <span>Thumbnail</span>
                </label>
              </div>

              <button
                type="button"
                disabled={
                  !state.connected ||
                  !extracted ||
                  startingDownload ||
                  Boolean(videoInfo?.is_live)
                }
                onClick={() => void handleStartDownload()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] bg-light-primary py-2.5 text-[13px] font-medium leading-[18px] text-light-on-primary transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-dark-primary dark:text-dark-on-primary"
              >
                {startingDownload ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>{videoInfo?.is_live ? 'Live Streams Unsupported' : 'Download Video'}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'queue' && (
          <div className="space-y-4">
            {/* Active Queue */}
            <section className="space-y-2">
              <h2 className="text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Active Queue ({state.jobs.length})
              </h2>
              {state.jobs.length === 0 ? (
                <p className="rounded-[12px] border border-dashed border-light-outline-variant p-4 text-center text-[12px] text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant">
                  No active downloads.
                </p>
              ) : (
                state.jobs.map((job) => (
                  <div
                    key={job.job_id}
                    className="flex flex-col gap-2 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13px] font-semibold tracking-[-0.1px]">
                            {job.title}
                          </p>
                          <span className="shrink-0 font-mono text-[12px] tabular-nums text-light-primary dark:text-dark-primary">
                            {job.progress_percent.toFixed(0)}%
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {job.status === 'merging'
                            ? 'Merging with FFmpeg...'
                            : `${formatBytes(job.speed_bytes_per_sec)}/s · ETA ${formatEta(job.eta_seconds)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCancel(job.job_id)}
                        title="Cancel download"
                        className="rounded-[6px] p-1 text-light-error transition hover:bg-light-error-container dark:text-dark-error dark:hover:bg-dark-error-container"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-light-surface-container dark:bg-dark-surface-container">
                      <div
                        className="h-full rounded-full bg-accent transition-all"
                        style={{ width: `${Math.min(100, job.progress_percent)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </section>

            {/* History */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-[12px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <History className="h-3.5 w-3.5" />
                  History ({state.history.length})
                </h2>
                {state.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void sendBgMessage({ type: 'CLEAR_HISTORY' })}
                    className="text-[11px] font-medium text-light-on-surface-variant transition hover:text-light-error dark:text-dark-on-surface-variant dark:hover:text-dark-error"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {state.history.length === 0 ? (
                <p className="rounded-[12px] border border-dashed border-light-outline-variant p-4 text-center text-[12px] text-light-on-surface-variant dark:border-dark-outline-variant dark:text-dark-on-surface-variant">
                  No completed or past downloads yet.
                </p>
              ) : (
                state.history.map((item) => (
                  <div
                    key={item.job_id}
                    className="rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold tracking-[-0.1px]">
                          {item.title}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {item.status === 'complete'
                            ? `Complete · ${formatBytes(item.file_size_bytes)}`
                            : item.status === 'cancelled'
                              ? 'Cancelled'
                              : item.error_message || 'Failed'}
                        </p>
                        {item.warning && (
                          <p className="mt-1 text-[11px] text-light-warning dark:text-dark-warning">
                            {item.warning}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {item.status === 'complete' && item.file_path && (
                          <button
                            type="button"
                            onClick={() => void handleOpenFolder(item.file_path!, item.download_dir)}
                            title="Open containing folder"
                            className="rounded-[6px] p-1 text-light-primary transition hover:bg-light-primary-container dark:text-dark-primary dark:hover:bg-dark-primary-container"
                          >
                            <FolderOpen className="h-4 w-4" />
                          </button>
                        )}
                        {(item.status === 'failed' || item.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => void handleStartDownload(item)}
                            title="Retry download"
                            className="rounded-[6px] p-1 text-light-primary transition hover:bg-light-primary-container dark:text-dark-primary dark:hover:bg-dark-primary-container"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void sendBgMessage({ type: 'REMOVE_HISTORY', jobId: item.job_id })}
                          title="Remove from history"
                          className="rounded-[6px] p-1 text-light-on-surface-variant transition hover:text-light-error dark:text-dark-on-surface-variant dark:hover:text-dark-error"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </section>
          </div>
        )}

        {tab === 'settings' && (
          <div className="space-y-3 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 text-[12px] dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
            <div>
              <label className="block text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                Download Folder <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">(blank = ~/Downloads/Vidora)</span>
              </label>
              <input
                type="text"
                value={settings.downloadDir}
                onChange={(e) => void saveSettings({ ...settings, downloadDir: e.target.value })}
                placeholder="~/Downloads/Vidora"
                className="mt-1 w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-mono text-[12px] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container-lowest"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                Filename Template
              </label>
              <input
                type="text"
                value={settings.filenameTemplate}
                onChange={(e) => void saveSettings({ ...settings, filenameTemplate: e.target.value })}
                className="mt-1 w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-mono text-[12px] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container-lowest"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                  Concurrency (1-4)
                </label>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={settings.concurrency}
                  onChange={(e) =>
                    void saveSettings({
                      ...settings,
                      concurrency: Math.min(4, Math.max(1, Number(e.target.value) || 1)),
                    })
                  }
                  className="mt-1 w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-mono text-[12px] tabular-nums focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container-lowest"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                  Rate Limit (e.g. 2M, 500K)
                </label>
                <input
                  type="text"
                  value={settings.rateLimit}
                  onChange={(e) => void saveSettings({ ...settings, rateLimit: e.target.value })}
                  placeholder="Unlimited"
                  className="mt-1 w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 font-mono text-[12px] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container-lowest"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                Default Format
              </label>
              <select
                value={settings.defaultPreset}
                onChange={(e) => {
                  const next = e.target.value as FormatPreset;
                  setPreset(next);
                  void saveSettings({ ...settings, defaultPreset: next });
                }}
                className="mt-1 w-full rounded-[8px] border border-light-outline-variant bg-light-surface-container-lowest px-2.5 py-1.5 text-[13px] focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent dark:border-dark-outline-variant dark:bg-dark-surface-container"
              >
                <option value="best_mp4">Best Video + Audio (MP4)</option>
                <option value="video_resolution">Specific Resolution (MP4)</option>
                <option value="audio_m4a">Audio Only (M4A)</option>
                <option value="audio_mp3">Audio Only (MP3)</option>
              </select>
            </div>

            <div className="space-y-2.5 border-t border-light-outline-variant pt-3 dark:border-dark-outline-variant">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-medium text-light-on-surface dark:text-dark-on-surface">
                  Connect Account (Optional)
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    state.accountConnected
                      ? 'bg-light-success-container text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container'
                      : 'bg-light-surface-container text-light-on-surface-variant dark:bg-dark-surface-container dark:text-dark-on-surface-variant'
                  }`}
                >
                  {state.accountConnected ? 'Connected' : 'Not connected'}
                </span>
              </div>

              <p className="text-[11px] leading-[15px] text-light-warning dark:text-dark-warning">
                Only needed for age-restricted or members-only videos. Using an account can trigger YouTube rate-limits or account restrictions—use a secondary account.
              </p>

              {state.accountConnected && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-[12px]">
                  <input
                    type="checkbox"
                    checked={settings.useAccountCookies}
                    onChange={(e) =>
                      void saveSettings({ ...settings, useAccountCookies: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded-[4px] border-light-outline-variant accent-accent dark:border-dark-outline-variant"
                  />
                  <span>Use connected account for downloads</span>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!state.incognitoLoginPending ? (
                  <button
                    type="button"
                    disabled={accountBusy || !state.connected}
                    onClick={() => void handleStartIncognito()}
                    className="inline-flex items-center gap-1.5 rounded-[6px] bg-light-primary px-2.5 py-1.5 text-[11px] font-medium text-light-on-primary transition hover:opacity-90 disabled:opacity-50 dark:bg-dark-primary dark:text-dark-on-primary"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Connect Account (Incognito)
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={accountBusy}
                      onClick={() => void handleCompleteIncognito()}
                      className="inline-flex items-center gap-1.5 rounded-[6px] bg-light-success px-2.5 py-1.5 text-[11px] font-medium text-white transition hover:opacity-90 disabled:opacity-50 dark:bg-dark-success dark:text-dark-on-surface"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Capture Cookies &amp; Finish
                    </button>
                    <button
                      type="button"
                      disabled={accountBusy}
                      onClick={() => void sendBgMessage({ type: 'CANCEL_INCOGNITO_LOGIN' })}
                      className="rounded-[6px] border border-light-outline-variant px-2.5 py-1.5 text-[11px] font-medium hover:bg-light-surface-container dark:border-dark-outline-variant dark:hover:bg-dark-surface-container"
                    >
                      Cancel
                    </button>
                  </>
                )}

                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-light-outline-variant bg-light-surface-container-low px-2.5 py-1.5 text-[11px] font-medium text-light-on-surface transition hover:border-light-primary dark:border-dark-outline-variant dark:bg-dark-surface-container dark:text-dark-on-surface dark:hover:border-dark-primary">
                  <Upload className="h-3.5 w-3.5" />
                  Import cookies.txt
                  <input
                    type="file"
                    accept=".txt"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleImportCookiesFile(file);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>

                {state.accountConnected && (
                  <button
                    type="button"
                    disabled={accountBusy}
                    onClick={() => void handleDisconnectAccount()}
                    className="inline-flex items-center gap-1 rounded-[6px] border border-light-outline-variant px-2.5 py-1.5 text-[11px] font-medium text-light-error transition hover:bg-light-error-container disabled:opacity-50 dark:border-dark-outline-variant dark:text-dark-error dark:hover:bg-dark-error-container"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Disconnect
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'doctor' && (
          <DoctorPanel
            connected={state.connected}
            hostError={state.hostError}
            report={doctorReport}
            loading={doctorLoading}
            onRefresh={() => void loadDoctor()}
            onReconnect={() => void sendBgMessage({ type: 'RETRY_CONNECT' })}
            onUpdateYtdlp={async () => {
              await sendBgMessage({
                type: 'HOST_REQUEST',
                cmdType: 'update_ytdlp',
                payload: {},
                timeoutMs: 180_000,
              });
              await loadDoctor();
            }}
          />
        )}
      </main>
    </div>
  );
}
