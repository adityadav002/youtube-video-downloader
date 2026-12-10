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
      className="fixed inset-0 z-50 flex items-center justify-center bg-dark-surface-container-lowest/75 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-sm rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-5 shadow-xl dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
        <div className="flex items-center gap-2.5 text-light-warning dark:text-dark-warning">
          <ShieldAlert className="h-5 w-5 shrink-0" />
          <h2
            id="first-run-title"
            className="text-[15px] font-semibold tracking-[-0.1px] text-light-on-surface dark:text-dark-on-surface"
          >
            Personal Use &amp; Rights Notice
          </h2>
        </div>

        <p className="mt-3 text-[12px] leading-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          YouTube&apos;s Terms of Service restrict downloading content without permission.{' '}
          <strong className="font-semibold text-light-on-surface dark:text-dark-on-surface">
            Vidora
          </strong>{' '}
          is strictly for personal use on videos that:
        </p>

        <ul className="mt-2.5 list-disc space-y-1 pl-4 text-[12px] leading-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <li>You own or created yourself,</li>
          <li>You have explicit permission from the copyright holder to download, or</li>
          <li>Are licensed for reuse (such as Creative Commons).</li>
        </ul>

        <p className="mt-2.5 text-[11px] leading-[16px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Vidora does not bypass DRM, paywalls, or private/members-only content, and sends zero data to external servers.
        </p>

        <button
          type="button"
          onClick={onAccept}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-[8px] bg-light-primary px-4 py-2.5 text-[13px] font-medium text-light-on-primary transition hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-accent dark:bg-dark-primary dark:text-dark-on-primary"
        >
          <CheckCircle2 className="h-4 w-4" />
          I Understand &amp; Agree
        </button>
      </div>
    </div>
  );
}
