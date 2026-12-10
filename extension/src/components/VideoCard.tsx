import { Clock, Radio, Scale, User } from 'lucide-react';
import type { VideoInfo } from '../types';
import { formatDuration } from '../utils/youtube';

interface VideoCardProps {
  info: VideoInfo;
  isShorts?: boolean;
}

export function VideoCard({ info, isShorts }: VideoCardProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex gap-3 p-3">
        {info.thumbnail ? (
          <img
            src={info.thumbnail}
            alt={info.title}
            className="h-20 w-32 shrink-0 rounded-lg object-cover bg-slate-200 dark:bg-slate-800"
          />
        ) : (
          <div className="flex h-20 w-32 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-xs text-slate-500 dark:bg-slate-800">
            No thumbnail
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h3
            title={info.title}
            className="line-clamp-2 text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100"
          >
            {info.title}
          </h3>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 truncate max-w-[140px]">
              <User className="h-3 w-3 shrink-0" />
              {info.channel}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 shrink-0" />
              {formatDuration(info.duration)}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {isShorts && (
              <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                Shorts
              </span>
            )}
            {info.is_live && (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                <Radio className="h-2.5 w-2.5" />
                Live Stream (Unsupported)
              </span>
            )}
            {info.license && (
              <span
                title={info.license}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                <Scale className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate max-w-[180px]">{info.license}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

