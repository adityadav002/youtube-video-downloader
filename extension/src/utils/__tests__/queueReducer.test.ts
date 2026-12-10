import { describe, expect, it } from 'vitest';
import { queueReducer, type QueueState } from '../queueReducer';
import type { DownloadJob } from '../../types';

const makeJob = (overrides: Partial<DownloadJob> = {}): DownloadJob => ({
  job_id: 'job-1',
  video_id: 'dQw4w9WgXcQ',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  title: 'Test Video',
  format_preset: 'best_mp4',
  resolution: null,
  download_dir: '/tmp/downloads',
  status: 'queued',
  progress_percent: 0,
  downloaded_bytes: 0,
  total_bytes: 1000,
  created_at: 100,
  updated_at: 100,
  ...overrides,
});

describe('queueReducer', () => {
  it('adds and updates active jobs', () => {
    let state: QueueState = { jobs: [], history: [] };
    state = queueReducer(state, { type: 'UPSERT_JOB', job: makeJob() });
    expect(state.jobs).toHaveLength(1);
    expect(state.history).toHaveLength(0);

    state = queueReducer(state, {
      type: 'UPSERT_JOB',
      job: makeJob({ status: 'downloading', progress_percent: 55.5 }),
    });
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0].progress_percent).toBe(55.5);
  });

  it('moves terminal jobs from active queue to history', () => {
    let state: QueueState = { jobs: [makeJob({ status: 'downloading' })], history: [] };
    state = queueReducer(state, {
      type: 'UPSERT_JOB',
      job: makeJob({ status: 'complete', progress_percent: 100, file_path: '/tmp/out.mp4' }),
    });
    expect(state.jobs).toHaveLength(0);
    expect(state.history).toHaveLength(1);
    expect(state.history[0].status).toBe('complete');
  });

  it('removes and clears history items', () => {
    let state: QueueState = {
      jobs: [],
      history: [makeJob({ job_id: 'a', status: 'complete' }), makeJob({ job_id: 'b', status: 'failed' })],
    };
    state = queueReducer(state, { type: 'REMOVE_HISTORY', jobId: 'a' });
    expect(state.history.map((h) => h.job_id)).toEqual(['b']);

    state = queueReducer(state, { type: 'CLEAR_HISTORY' });
    expect(state.history).toHaveLength(0);
  });

  it('marks stale active jobs interrupted on SYNC_HOST_JOBS when missing from host', () => {
    let state: QueueState = {
      jobs: [makeJob({ job_id: 'stale-1', status: 'downloading' })],
      history: [],
    };
    state = queueReducer(state, { type: 'SYNC_HOST_JOBS', jobs: [] });
    expect(state.jobs).toHaveLength(0);
    expect(state.history).toHaveLength(1);
    expect(state.history[0].status).toBe('failed');
    expect(state.history[0].error_code).toBe('INTERRUPTED');
  });
});

