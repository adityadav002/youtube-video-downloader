import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FolderOpen,
  History,
  ListChecks,
  Loader2,
  RotateCcw,
  Settings as SettingsIcon,
  Stethoscope,
  Trash2,
  XCircle,
  AlertCircle,
  CheckCircle2,
  Sun,
  Moon,
  Monitor,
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

const SETTINGS_KEY = 'localgrab_settings';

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

  // Fetch video info when URL changes to a valid video and host is connected
  useEffect(() => {
    if (!state.connected || !extracted) {
      setVideoInfo(null);
      setInfoError(null);
      return;
    }

    let cancelled = false;
    setInfoLoading(true);
    setInfoError(null);

    void sendBgMessage<VideoInfo>({
      type: 'HOST_REQUEST',
      cmdType: 'get_info',
      payload: {
        url: extracted.canonicalUrl,
        cookies_from_browser: settings.cookiesFromBrowser || null,
      },
    })
      .then((info) => {
        if (!cancelled) setVideoInfo(info);
      })
      .catch((err) => {
        if (!cancelled) {
          setVideoInfo(null);
          setInfoError(err instanceof Error ? err.message : 'Failed to inspect video.');
        }
      })
      .finally(() => {
        if (!cancelled) setInfoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [extracted?.canonicalUrl, state.connected, settings.cookiesFromBrowser]);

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
          cookies_from_browser: settings.cookiesFromBrowser || null,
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
        payload: { path: filePath, download_dir: downloadDir || settings.downloadDir || null },
      });
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not open folder.',
      });
    }
  };

  const activeCount = state.jobs.length;

  return (
    <div className="flex min-h-[540px] flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {settingsLoaded && !settings.acceptedTermsNotice && (
        <FirstRunNotice
          onAccept={() => void saveSettings({ ...settings, acceptedTermsNotice: true })}
        />
      )}

      {/* Header */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Download className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-none">LocalGrab</h1>
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
              {state.connected ? 'Host connected' : 'Host disconnected'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            const order: UserSettings['theme'][] = ['system', 'light', 'dark'];
            const nextTheme = order[(order.indexOf(settings.theme) + 1) % order.length];
            void saveSettings({ ...settings, theme: nextTheme });
          }}
          title={`Theme: ${settings.theme}`}
          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {settings.theme === 'light' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : settings.theme === 'dark' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : (
            <Monitor className="h-3.5 w-3.5" />
          )}
        </button>
      </header>

      {/* Navigation Tabs */}
      <nav className="grid grid-cols-4 border-b border-slate-200 bg-white text-[11px] font-medium dark:border-slate-800 dark:bg-slate-900">
        {[
          { id: 'download' as const, label: 'Download', icon: Download },
          {
            id: 'queue' as const,
            label: activeCount > 0 ? `Queue (${activeCount})` : 'Queue',
            icon: ListChecks,
          },
          { id: 'settings' as const, label: 'Settings', icon: SettingsIcon },
          { id: 'doctor' as const, label: 'Doctor', icon: Stethoscope },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center justify-center gap-1.5 border-b-2 py-2.5 transition ${
                active
                  ? 'border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Host Disconnected Banner */}
      {!state.connected && tab !== 'doctor' && (
        <div className="mx-3 mt-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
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
      <main className="flex-1 overflow-y-auto p-3 space-y-3">
        {actionMsg && (
          <div
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
              actionMsg.type === 'error'
                ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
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
          <div className="space-y-3">
            <div>
              <label htmlFor="yt-url" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                YouTube Video or Shorts URL
              </label>
              <input
                id="yt-url"
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=..."
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
            </div>

            {infoLoading && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
                <span>Inspecting video metadata...</span>
              </div>
            )}

            {infoError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {infoError}
              </div>
            )}

            {videoInfo && (
              <VideoCard info={videoInfo} isShorts={extracted?.isShorts} />
            )}

            {/* Format Picker */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Format
                </label>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as FormatPreset)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="best_mp4">Best Video + Audio (MP4)</option>
                  <option value="video_resolution">Specific Resolution (MP4)</option>
                  <option value="audio_m4a">Audio Only (M4A)</option>
                  <option value="audio_mp3">Audio Only (MP3)</option>
                </select>
              </div>

              {preset === 'video_resolution' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                    Max Resolution
                  </label>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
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
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={subtitles}
                    onChange={(e) => setSubtitles(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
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
                    className="w-14 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                )}
                <label className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={thumbnail}
                    onChange={(e) => setThumbnail(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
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
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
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
              <h2 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Active Queue ({state.jobs.length})
              </h2>
              {state.jobs.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                  No active downloads.
                </p>
              ) : (
                state.jobs.map((job) => (
                  <div
                    key={job.job_id}
                    className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">{job.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {job.status === 'merging'
                            ? 'Merging with FFmpeg...'
                            : `${job.progress_percent.toFixed(1)}% · ${formatBytes(job.speed_bytes_per_sec)}/s · ETA ${formatEta(job.eta_seconds)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCancel(job.job_id)}
                        title="Cancel download"
                        className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full bg-indigo-600 transition-all"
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
                <h2 className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <History className="h-3.5 w-3.5" />
                  History ({state.history.length})
                </h2>
                {state.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void sendBgMessage({ type: 'CLEAR_HISTORY' })}
                    className="text-[11px] text-slate-500 hover:text-rose-600"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {state.history.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                  No completed or past downloads yet.
                </p>
              ) : (
                state.history.map((item) => (
                  <div
                    key={item.job_id}
                    className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">{item.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.status === 'complete'
                            ? `Complete · ${formatBytes(item.file_size_bytes)}`
                            : item.status === 'cancelled'
                              ? 'Cancelled'
                              : item.error_message || 'Failed'}
                        </p>
                        {item.warning && (
                          <p className="mt-1 text-[10px] text-amber-600 dark:text-amber-400">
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
                            className="rounded p-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                          >
                            <FolderOpen className="h-4 w-4" />
                          </button>
                        )}
                        {(item.status === 'failed' || item.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => void handleStartDownload(item)}
                            title="Retry download"
                            className="rounded p-1 text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void sendBgMessage({ type: 'REMOVE_HISTORY', jobId: item.job_id })}
                          title="Remove from history"
                          className="rounded p-1 text-slate-400 hover:text-rose-500"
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
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Download Folder (blank = ~/Downloads/LocalGrab)
              </label>
              <input
                type="text"
                value={settings.downloadDir}
                onChange={(e) => void saveSettings({ ...settings, downloadDir: e.target.value })}
                placeholder="~/Downloads/LocalGrab"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Filename Template
              </label>
              <input
                type="text"
                value={settings.filenameTemplate}
                onChange={(e) => void saveSettings({ ...settings, filenameTemplate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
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
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Rate Limit (e.g. 2M, 500K)
                </label>
                <input
                  type="text"
                  value={settings.rateLimit}
                  onChange={(e) => void saveSettings({ ...settings, rateLimit: e.target.value })}
                  placeholder="Unlimited"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Default Format
              </label>
              <select
                value={settings.defaultPreset}
                onChange={(e) => {
                  const next = e.target.value as FormatPreset;
                  setPreset(next);
                  void saveSettings({ ...settings, defaultPreset: next });
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="best_mp4">Best Video + Audio (MP4)</option>
                <option value="video_resolution">Specific Resolution (MP4)</option>
                <option value="audio_m4a">Audio Only (M4A)</option>
                <option value="audio_mp3">Audio Only (MP3)</option>
              </select>
            </div>

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Browser Cookies (Optional, Off by Default)
              </label>
              <select
                value={settings.cookiesFromBrowser}
                onChange={(e) =>
                  void saveSettings({
                    ...settings,
                    cookiesFromBrowser: e.target.value as UserSettings['cookiesFromBrowser'],
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">Disabled (Recommended)</option>
                <option value="chrome">Chrome</option>
                <option value="chromium">Chromium</option>
                <option value="edge">Edge</option>
                <option value="firefox">Firefox</option>
              </select>
              <p className="mt-1.5 text-[10px] leading-relaxed text-amber-700 dark:text-amber-400">
                Risk notice: Reading browser cookies uses your logged-in YouTube session for yt-dlp requests. Excess automated downloads while signed in can trigger account rate-limits or security checks.
              </p>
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
