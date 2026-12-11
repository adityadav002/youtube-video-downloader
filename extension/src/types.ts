export const PROTOCOL_VERSION = 1;
export const NATIVE_HOST_NAME = 'com.vidora.host';
export const PINNED_EXTENSION_ID = 'bcdcjdlfghpoklnkhimikdijbpbokleo';

export type FormatPreset = 'best_mp4' | 'video_resolution' | 'audio_m4a' | 'audio_mp3';

export type JobStatus =
  | 'queued'
  | 'downloading'
  | 'merging'
  | 'complete'
  | 'cancelled'
  | 'failed';

export interface VideoInfo {
  video_id: string;
  canonical_url: string;
  title: string;
  channel: string;
  channel_id?: string | null;
  duration?: number | null;
  thumbnail?: string | null;
  is_live: boolean;
  license?: string | null;
  resolutions: number[];
  cached?: boolean;
  notice?: string;
}

export interface DownloadJob {
  job_id: string;
  video_id: string;
  url: string;
  title: string;
  format_preset: FormatPreset;
  resolution?: number | null;
  download_dir: string;
  status: JobStatus;
  progress_percent: number;
  speed_bytes_per_sec?: number | null;
  eta_seconds?: number | null;
  downloaded_bytes: number;
  total_bytes: number;
  file_path?: string | null;
  file_size_bytes?: number | null;
  error_code?: string | null;
  error_message?: string | null;
  warning?: string | null;
  created_at: number;
  updated_at: number;
}

export interface JsRuntimeDetail {
  name: string;
  path: string | null;
  version: string | null;
}

export interface DoctorFix {
  item: string;
  status: string;
  fix: string;
}

export interface DoctorReport {
  python_version: string;
  platform: string;
  ytdlp_version: string | null;
  ytdlp_ejs_installed: boolean;
  ytdlp_ejs_version?: string | null;
  ffmpeg_available: boolean;
  ffmpeg_path: string | null;
  ffprobe_available: boolean;
  js_runtimes: string[];
  js_runtime_details?: JsRuntimeDetail[];
  po_token_provider: {
    configured: boolean;
    reachable: boolean;
    url: string;
  };
  account_connected?: boolean;
  default_download_dir: string;
  fixes?: DoctorFix[];
}

export interface UserSettings {
  downloadDir: string;
  filenameTemplate: string;
  concurrency: number;
  rateLimit: string;
  defaultPreset: FormatPreset;
  defaultResolution: number;
  useAccountCookies: boolean;
  theme: 'system' | 'light' | 'dark';
  acceptedTermsNotice: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  downloadDir: '',
  filenameTemplate: '%(title)s [%(id)s]',
  concurrency: 2,
  rateLimit: '',
  defaultPreset: 'best_mp4',
  defaultResolution: 1080,
  useAccountCookies: false,
  theme: 'system',
  acceptedTermsNotice: false,
};

export interface NativeStateSnapshot {
  connected: boolean;
  connecting: boolean;
  hostError: string | null;
  jobs: DownloadJob[];
  history: DownloadJob[];
  currentTabVideo: {
    videoId: string | null;
    url: string | null;
    isShorts: boolean;
  };
  accountConnected: boolean;
  incognitoLoginPending: boolean;
  updateAvailable?: {
    version: string;
    url: string;
  } | null;
}

export type HostRequestType =
  | 'ping'
  | 'get_info'
  | 'list_formats'
  | 'start_download'
  | 'cancel'
  | 'get_status'
  | 'update_ytdlp'
  | 'open_folder'
  | 'doctor'
  | 'save_account_cookies'
  | 'disconnect_account'
  | 'account_status';

export interface HostMessage {
  version: number;
  id: string | null;
  ok?: boolean;
  type: 'response' | 'error' | 'event';
  event?: string;
  data?: any;
  error?: {
    code: string;
    message: string;
  };
}
