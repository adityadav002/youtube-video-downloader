import type { DownloadJob } from '../types';

export interface QueueState {
  jobs: DownloadJob[];
  history: DownloadJob[];
}

export type QueueAction =
  | { type: 'UPSERT_JOB'; job: DownloadJob }
  | { type: 'SYNC_HOST_JOBS'; jobs: DownloadJob[] }
  | { type: 'REMOVE_HISTORY'; jobId: string }
  | { type: 'CLEAR_HISTORY' };

const TERMINAL_STATUSES = new Set(['complete', 'cancelled', 'failed']);

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  switch (action.type) {
    case 'UPSERT_JOB': {
      const { job } = action;
      if (TERMINAL_STATUSES.has(job.status)) {
        const remainingJobs = state.jobs.filter((j) => j.job_id !== job.job_id);
        const existingIdx = state.history.findIndex((h) => h.job_id === job.job_id);
        const nextHistory =
          existingIdx >= 0
            ? state.history.map((h, i) => (i === existingIdx ? job : h))
            : [job, ...state.history].slice(0, 100);
        return { jobs: remainingJobs, history: nextHistory };
      }

      const existingIdx = state.jobs.findIndex((j) => j.job_id === job.job_id);
      const nextJobs =
        existingIdx >= 0
          ? state.jobs.map((j, i) => (i === existingIdx ? job : j))
          : [job, ...state.jobs];
      return { ...state, jobs: nextJobs };
    }

    case 'SYNC_HOST_JOBS': {
      const hostIds = new Set(action.jobs.map((j) => j.job_id));
      let nextState: QueueState = state;

      // Mark any stale active jobs in session storage that no longer exist on the host as interrupted
      for (const localJob of state.jobs) {
        if (!hostIds.has(localJob.job_id)) {
          nextState = queueReducer(nextState, {
            type: 'UPSERT_JOB',
            job: {
              ...localJob,
              status: 'failed',
              error_code: 'INTERRUPTED',
              error_message: 'Download interrupted by host restart or disconnect.',
              updated_at: Date.now() / 1000,
            },
          });
        }
      }

      for (const job of action.jobs) {
        nextState = queueReducer(nextState, { type: 'UPSERT_JOB', job });
      }
      return nextState;
    }

    case 'REMOVE_HISTORY': {
      return {
        ...state,
        history: state.history.filter((h) => h.job_id !== action.jobId),
      };
    }

    case 'CLEAR_HISTORY': {
      return {
        ...state,
        history: [],
      };
    }

    default:
      return state;
  }
}
