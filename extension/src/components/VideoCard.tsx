import { Clock, Radio, Scale, User } from 'lucide-react';
import type { VideoInfo } from '../types';
import { formatDuration } from '../utils/youtube';

interface VideoCardProps {
  info: VideoInfo;
  isShorts?: boolean;
}

export function VideoCard({ info, isShorts }: VideoCardProps) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-light-outline-variant bg-light-surface-container-lowest p-3 dark:border-dark-outline-variant dark:bg-dark-surface-container-low">
      <div className="flex items-start gap-3">
        {info.thumbnail ? (
          <img
            src={info.thumbnail}
            alt={info.title}
            className="w-24 aspect-video shrink-0 rounded-[6px] bg-light-surface-container object-cover dark:bg-dark-surface-container"
          />
        ) : (
          <div className="flex w-24 aspect-video shrink-0 items-center justify-center rounded-[6px] bg-light-surface-container text-[11px] text-light-on-surface-variant dark:bg-dark-surface-container dark:text-dark-on-surface-variant">
            No preview
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h3
            title={info.title}
            className="line-clamp-2 text-[13px] font-semibold leading-[18px] tracking-[-0.1px] text-light-on-surface dark:text-dark-on-surface"
          >
            {info.title}
          </h3>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <span className="inline-flex max-w-[145px] items-center gap-1 truncate">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate">{info.channel}</span>
            </span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Clock className="h-3 w-3 shrink-0" />
              {formatDuration(info.duration)}
            </span>
          </div>

          {(isShorts || info.is_live || info.license) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {isShorts && (
                <span className="inline-flex items-center rounded-full bg-light-error-container px-2 py-0.5 text-[10px] font-medium text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container">
                  Shorts
                </span>
              )}
              {info.is_live && (
                <span className="inline-flex items-center gap-1 rounded-full bg-light-error-container px-2 py-0.5 text-[10px] font-medium text-light-on-error-container dark:bg-dark-error-container dark:text-dark-on-error-container">
                  <Radio className="h-2.5 w-2.5" />
                  Live Stream (Unsupported)
                </span>
              )}
              {info.license && (
                <span
                  title={info.license}
                  className="inline-flex items-center gap-1 rounded-full bg-light-success-container px-2 py-0.5 text-[10px] font-medium text-light-on-success-container dark:bg-dark-success-container dark:text-dark-on-success-container"
                >
                  <Scale className="h-2.5 w-2.5 shrink-0" />
                  <span className="max-w-[175px] truncate">{info.license}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
