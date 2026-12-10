import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Terminal,
  DownloadCloud,
  AlertTriangle,
} from 'lucide-react';
import type { DoctorReport } from '../types';

interface DoctorPanelProps {
  connected: boolean;
  hostError: string | null;
  report: DoctorReport | null;
  loading: boolean;
  onRefresh: () => void;
  onReconnect: () => void;
  onUpdateYtdlp: () => Promise<void>;
}

export function DoctorPanel({
  connected,
  hostError,
  report,
  loading,
  onRefresh,
  onReconnect,
  onUpdateYtdlp,
}: DoctorPanelProps) {
  const [updating, setUpdating] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  const handleUpdate = async () => {
    setUpdating(true);
    setUpdateMsg(null);
    try {
      await onUpdateYtdlp();
      setUpdateMsg('yt-dlp updated successfully.');
    } catch (err) {
      setUpdateMsg(err instanceof Error ? err.message : 'Failed to update yt-dlp.');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Native Host Connection Status */}
      <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {connected ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            ) : (
              <XCircle className="h-4 w-4 text-rose-500" />
            )}
            <span className="text-xs font-semibold">
              Native Host: {connected ? 'Connected' : 'Disconnected'}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {!connected && (
              <button
                type="button"
                onClick={onReconnect}
                className="rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-700"
              >
                Reconnect
              </button>
            )}
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading || !connected}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              Check
            </button>
          </div>
        </div>

        {!connected && (
          <div className="mt-3 rounded-lg bg-amber-50 p-3 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <p className="font-semibold flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5" />
              Install the Native Messaging Host
            </p>
            {hostError && <p className="mt-1 text-rose-700 dark:text-rose-300">{hostError}</p>}
            <p className="mt-2 font-medium">Windows (PowerShell):</p>
            <code className="mt-1 block rounded bg-slate-900 px-2 py-1 text-[10px] text-slate-100">
              .\installer\install.ps1
            </code>
            <p className="mt-2 font-medium">macOS / Linux:</p>
            <code className="mt-1 block rounded bg-slate-900 px-2 py-1 text-[10px] text-slate-100">
              ./installer/install.sh
            </code>
          </div>
        )}
      </div>

      {/* Environment Diagnostics */}
      {connected && report && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold">Environment Doctor</h3>
            <button
              type="button"
              onClick={handleUpdate}
              disabled={updating}
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <DownloadCloud className={`h-3 w-3 ${updating ? 'animate-pulse' : ''}`} />
              {updating ? 'Updating...' : 'Update yt-dlp'}
            </button>
          </div>

          {updateMsg && (
            <p className="rounded-md bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              {updateMsg}
            </p>
          )}

          <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">Python</dt>
              <dd className="font-mono text-[11px]">{report.python_version} ({report.platform})</dd>
            </div>
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">yt-dlp</dt>
              <dd className="font-mono text-[11px]">{report.ytdlp_version || 'Not found'}</dd>
            </div>
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">FFmpeg / FFprobe</dt>
              <dd className="flex items-center gap-1 text-[11px]">
                {report.ffmpeg_available ? (
                  <span className="text-emerald-600 dark:text-emerald-400 font-medium">Installed</span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400 font-medium inline-flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Missing (needed for MP4 merge &amp; MP3/M4A)
                  </span>
                )}
              </dd>
            </div>
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">JS Runtimes (EJS)</dt>
              <dd className="font-mono text-[11px]">
                {report.js_runtimes.length > 0 ? report.js_runtimes.join(', ') : 'None found (install Deno or Node)'}
              </dd>
            </div>
            <div className="flex justify-between py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">PO-Token Provider</dt>
              <dd className="text-[11px]">
                {report.po_token_provider.reachable ? (
                  <span className="text-emerald-600 dark:text-emerald-400">Reachable ({report.po_token_provider.url})</span>
                ) : (
                  <span className="text-slate-500">Not running (optional)</span>
                )}
              </dd>
            </div>
            <div className="py-1.5">
              <dt className="text-slate-500 dark:text-slate-400">Default Folder</dt>
              <dd className="mt-0.5 truncate font-mono text-[10px] text-slate-600 dark:text-slate-300" title={report.default_download_dir}>
                {report.default_download_dir}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

