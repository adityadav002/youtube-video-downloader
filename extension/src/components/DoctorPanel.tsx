import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Terminal,
  DownloadCloud,
  AlertTriangle,
} from 'lucide-react';
import { PINNED_EXTENSION_ID, type DoctorReport } from '../types';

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

  const runtimeSummary =
    report?.js_runtime_details && report.js_runtime_details.length > 0
      ? report.js_runtime_details
          .map((r) => (r.version ? `${r.name} (${r.version})` : r.name))
          .join(', ')
      : report?.js_runtimes && report.js_runtimes.length > 0
        ? report.js_runtimes.join(', ')
        : null;

  const runtimeId = typeof browser !== 'undefined' ? browser.runtime?.id : PINNED_EXTENSION_ID;
  const wrongExtensionId = Boolean(runtimeId && runtimeId !== PINNED_EXTENSION_ID);

  return (
    <div className="space-y-3">
      {wrongExtensionId && (
        <div className="rounded-[12px] border border-light-outline-variant bg-light-error-container p-3.5 text-[11px] text-light-on-error-container dark:border-dark-outline-variant dark:bg-dark-error-container dark:text-dark-on-error-container">
          <p className="font-semibold">Extension ID mismatch detected</p>
          <p className="mt-1">
            Current ID: <code className="font-mono">{runtimeId}</code> (expected{' '}
            <code className="font-mono">{PINNED_EXTENSION_ID}</code>). Re-run the installer with your ID:
          </p>
          <code className="mt-1.5 block rounded-[6px] bg-dark-surface-container-lowest px-2.5 py-1.5 font-mono text-[10px] text-dark-on-surface">
            .\installer\install.cmd -ExtensionId {runtimeId}
          </code>
        </div>
      )}

      {/* Native Host Connection Status */}
      <div className="rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {connected ? (
              <CheckCircle2 className="h-4 w-4 text-light-success dark:text-dark-success" />
            ) : (
              <XCircle className="h-4 w-4 text-light-error dark:text-dark-error" />
            )}
            <span className="text-[13px] font-semibold tracking-[-0.1px]">
              Native Host:{' '}
              <span
                className={
                  connected
                    ? 'text-light-success dark:text-dark-success'
                    : 'text-light-error dark:text-dark-error'
                }
              >
                {connected ? 'Connected' : 'Disconnected'}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {!connected && (
              <button
                type="button"
                onClick={onReconnect}
                className="rounded-[6px] bg-light-primary px-2.5 py-1 text-[11px] font-medium text-light-on-primary transition hover:opacity-90 dark:bg-dark-primary dark:text-dark-on-primary"
              >
                Reconnect
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!connected) onReconnect();
                onRefresh();
              }}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-[6px] border border-light-outline-variant bg-light-surface-container-low px-2.5 py-1 text-[11px] font-medium text-light-on-surface transition hover:border-light-primary disabled:opacity-50 dark:border-dark-outline-variant dark:bg-dark-surface-container dark:text-dark-on-surface dark:hover:border-dark-primary"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
              Re-check
            </button>
          </div>
        </div>

        {!connected && (
          <div className="mt-3 rounded-[8px] border border-light-outline-variant bg-light-warning-container/60 p-3 text-[11px] text-light-on-warning-container dark:border-dark-outline-variant dark:bg-dark-warning-container/40 dark:text-dark-on-warning-container">
            <p className="flex items-center gap-1.5 font-semibold">
              <Terminal className="h-3.5 w-3.5" />
              Install the Native Messaging Host
            </p>
            {hostError && (
              <p className="mt-1 text-light-error dark:text-dark-error">{hostError}</p>
            )}
            <p className="mt-2 font-medium">Windows (PowerShell or double-click install.cmd):</p>
            <code className="mt-1 block rounded-[6px] bg-dark-surface-container-lowest px-2.5 py-1.5 font-mono text-[11px] text-dark-on-surface">
              .\installer\install.cmd
            </code>
            <p className="mt-2 font-medium">macOS / Linux:</p>
            <code className="mt-1 block rounded-[6px] bg-dark-surface-container-lowest px-2.5 py-1.5 font-mono text-[11px] text-dark-on-surface">
              ./installer/install.sh
            </code>
          </div>
        )}
      </div>

      {/* Environment Diagnostics */}
      {connected && report && (
        <div className="space-y-2.5 rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3.5 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold tracking-[-0.1px]">Environment Doctor</h3>
            <button
              type="button"
              onClick={handleUpdate}
              disabled={updating}
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-light-primary px-2.5 py-1 text-[11px] font-medium text-light-on-primary transition hover:opacity-90 disabled:opacity-50 dark:bg-dark-primary dark:text-dark-on-primary"
            >
              <DownloadCloud className={`h-3 w-3 ${updating ? 'animate-pulse' : ''}`} />
              {updating ? 'Updating...' : 'Update yt-dlp'}
            </button>
          </div>

          {updateMsg && (
            <p className="rounded-[6px] bg-light-surface-container-low px-2.5 py-1.5 text-[11px] text-light-on-surface dark:bg-dark-surface-container dark:text-dark-on-surface">
              {updateMsg}
            </p>
          )}

          <dl className="divide-y divide-light-outline-variant text-[12px] dark:divide-dark-outline-variant">
            <div className="flex items-center justify-between py-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">Python</dt>
              <dd className="font-mono text-[11px] tabular-nums">
                {report.python_version} ({report.platform})
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">yt-dlp</dt>
              <dd className="font-mono text-[11px] tabular-nums">
                {report.ytdlp_version || 'Not found'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Challenge Scripts (EJS)
              </dt>
              <dd className="font-mono text-[11px] tabular-nums">
                {report.ytdlp_ejs_installed ? (
                  <span className="text-light-success dark:text-dark-success">
                    {report.ytdlp_ejs_version || 'Installed'}
                  </span>
                ) : (
                  <span className="text-light-warning dark:text-dark-warning">Missing</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                FFmpeg / FFprobe
              </dt>
              <dd className="font-mono text-[11px]">
                {report.ffmpeg_available ? (
                  <span className="font-medium text-light-success dark:text-dark-success">
                    Installed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-medium text-light-warning dark:text-dark-warning">
                    <AlertTriangle className="h-3 w-3" /> Missing
                  </span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2 py-2">
              <dt className="shrink-0 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                JS Runtimes
              </dt>
              <dd className="truncate font-mono text-[11px]" title={runtimeSummary || 'None'}>
                {runtimeSummary ? (
                  <span className="text-light-success dark:text-dark-success">{runtimeSummary}</span>
                ) : (
                  <span className="text-light-warning dark:text-dark-warning">None found</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                PO-Token Provider
              </dt>
              <dd className="font-mono text-[11px]">
                {report.po_token_provider.reachable ? (
                  <span className="text-light-success dark:text-dark-success">
                    Reachable ({report.po_token_provider.url})
                  </span>
                ) : (
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Not running (optional)
                  </span>
                )}
              </dd>
            </div>
            <div className="pt-2">
              <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Default Folder
              </dt>
              <dd
                className="mt-0.5 truncate font-mono text-[11px] text-light-on-surface dark:text-dark-on-surface"
                title={report.default_download_dir}
              >
                {report.default_download_dir}
              </dd>
            </div>
          </dl>

          {report.fixes && report.fixes.length > 0 && (
            <div className="space-y-1.5 border-t border-light-outline-variant pt-2.5 dark:border-dark-outline-variant">
              <p className="text-[11px] font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Recommended Fixes &amp; Notes
              </p>
              {report.fixes.map((item) => (
                <div
                  key={item.item}
                  className="rounded-[8px] border border-light-outline-variant bg-light-surface-container-low px-2.5 py-2 text-[11px] dark:border-dark-outline-variant dark:bg-dark-surface-container"
                >
                  <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                    {item.item}:
                  </span>{' '}
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {item.fix}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
