import { ShieldAlert, CheckCircle2 } from 'lucide-react';

interface FirstRunNoticeProps {
  onAccept: () => void;
}

export function FirstRunNotice({ onAccept }: FirstRunNoticeProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-run-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <h2 id="first-run-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Personal Use &amp; Rights Notice
          </h2>
        </div>

        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          YouTube&apos;s Terms of Service restrict downloading content without permission.{' '}
          <strong>LocalGrab</strong> is strictly for personal use on videos that:
        </p>

        <ul className="mt-2.5 list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-300">
          <li>You own or created yourself,</li>
          <li>You have explicit permission from the copyright holder to download, or</li>
          <li>Are licensed for reuse (such as Creative Commons).</li>
        </ul>

        <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400">
          LocalGrab does not bypass DRM, paywalls, or private/members-only content, and sends zero data to external servers.
        </p>

        <button
          type="button"
          onClick={onAccept}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        >
          <CheckCircle2 className="h-4 w-4" />
          I Understand &amp; Agree
        </button>
      </div>
    </div>
  );
}

