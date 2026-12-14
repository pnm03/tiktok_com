export interface ProxyItem {
  id: string;
  name: string;
  type: 'static' | 'rotating';
  protocol: 'http' | 'https' | 'socks5';
  host: string;
  port: number;
  username: string;
  password: string;
  rotate_url: string;
  rotate_wait_sec: number;
  status: 'unchecked' | 'live' | 'dead';
  last_ip: string;
  country: string;
  latency_ms: number | null;
  last_checked_at: string | null;
  last_rotated_at: string | null;
  notes: string;
  account_count?: number;
  created_at: string;
}

export interface AccountItem {
  id: string;
  name: string;
  username: string;
  group_name: string;
  proxy_id: string | null;
  profile_dir: string;
  status: 'needs_login' | 'ready' | 'browser_open' | 'checkpoint' | 'error';
  avatar_color: string;
  posts_count: number;
  last_login_check: string | null;
  last_post_at: string | null;
  notes: string;
  created_at: string;
  browser_open?: boolean;
  proxy_name?: string | null;
  proxy_type?: 'static' | 'rotating' | null;
  proxy_protocol?: string | null;
  proxy_host?: string | null;
  proxy_port?: number | null;
  proxy_status?: string | null;
  proxy_ip?: string | null;
  proxy_country?: string | null;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  source: 'local' | 'extracted' | 'itunes' | 'deezer';
  file_path: string;
  preview_url: string;
  artwork_url: string;
  duration_sec: number;
  tags: string;
  created_at: string;
}

export interface OnlineMusicResult {
  externalId: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  previewUrl: string;
  durationSec: number;
  previewDurationSec: number;
  source: 'itunes' | 'deezer';
}

export interface CaptionTemplate {
  id: string;
  name: string;
  category: string;
  caption: string;
  hashtags: string;
  created_at: string;
}

export interface UploadedMediaFile {
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  kind: 'video' | 'image';
  url: string;
  duration?: number;
  width?: number;
  height?: number;
}

export interface SlideshowConfig {
  imageMode?: 'photo_carousel' | 'video_slideshow';
  photoTitle?: string;
  durationPerImage: number;
  transition: 'fade' | 'slideleft' | 'slideright' | 'wipeleft' | 'zoomin' | 'none';
  kenBurns: boolean;
}

export interface MusicConfig {
  trackId?: string;
  title?: string;
  artist?: string;
  artworkUrl?: string;
  previewUrl?: string;
  filePath?: string;
  source?: string;
  startSec?: number;
  originalVolume?: number;
  musicVolume?: number;
  tiktokKeyword?: string;
}

export interface PostLogEntry {
  time: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
}

export interface PostBuffConfig {
  enabled?: boolean;
  servicePath?: string;
  serviceTitle?: string;
  mapId?: number;
  serviceName?: string;
  unitPrice?: number;
  quantity?: number;
  delayMinutes?: number;
  verifyPublic?: boolean;
}

export interface PostItem {
  id: string;
  batch_id: string | null;
  account_id: string;
  account_name?: string;
  account_username?: string;
  account_color?: string;
  media_type: 'video' | 'images';
  media_files: UploadedMediaFile[];
  slideshow_config: SlideshowConfig;
  caption_raw: string;
  caption_final: string;
  hashtags: string;
  music_mode: 'none' | 'local_mix' | 'online_mix' | 'tiktok_sound';
  music_config: MusicConfig;
  buff_config?: PostBuffConfig;
  post_mode: 'now' | 'local_schedule' | 'tiktok_schedule' | 'draft';
  scheduled_at: string | null;
  privacy: 'public' | 'friends' | 'private';
  allow_comment: boolean;
  allow_duet: boolean;
  allow_stitch: boolean;
  anti_duplicate: boolean;
  status: 'scheduled' | 'queued' | 'processing' | 'waiting_captcha' | 'completed' | 'failed' | 'cancelled';
  step: string;
  progress: number;
  rendered_file: string | null;
  error_message: string | null;
  screenshot_file: string | null;
  tiktok_url: string | null;
  views_count?: number;
  likes_count?: number;
  comments_count?: number;
  stats_updated_at?: string | null;
  logs: PostLogEntry[];
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface ChannelVideoItem {
  id: string;
  account_id: string;
  account_name?: string;
  account_username?: string;
  account_color?: string;
  item_id: string;
  url: string;
  title: string;
  thumb_url: string;
  published_label: string;
  privacy_label: string;
  views_count: number;
  likes_count: number;
  comments_count: number;
  synced_at: string;
}

export interface EngagementResponse {
  summary: {
    videosCount: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    lastSyncedAt: string | null;
  };
  items: ChannelVideoItem[];
  synced?: { accountId: string; accountName: string; count: number }[];
  errors?: { accountId: string; accountName: string; error: string }[];
}

export interface DashboardStats {
  counts: {
    accountsTotal: number;
    accountsReady: number;
    proxiesTotal: number;
    proxiesLive: number;
    postsCompleted: number;
    postsPending: number;
    postsFailed: number;
    musicTotal: number;
  };
  upcoming: PostItem[];
  recent: PostItem[];
  scheduler: {
    runningCount: number;
    runningPostIds: string[];
    busyAccountIds: string[];
  };
}

export type AppSettings = Record<string, string>;

export interface AppUpdateCommit {
  hash: string;
  message: string;
  date: string;
}

export interface AppUpdateStatus {
  supported: boolean;
  hasUpdate: boolean;
  behindCount: number;
  branch: string;
  repoUrl: string;
  localCommit: string;
  localMessage?: string;
  localDate?: string;
  remoteCommit: string;
  commits: AppUpdateCommit[];
  checkedAt: string;
  updating?: boolean;
  error?: string;
}

export type NavTab =
  | 'dashboard'
  | 'composer'
  | 'queue'
  | 'buff'
  | 'accounts'
  | 'proxies'
  | 'library'
  | 'settings';

export interface BuffAvailableService {
  id: number;
  slug: string;
  path: string;
  name: string;
  shortLabel: string;
  featured?: boolean;
}

export interface BuffServiceMap {
  id: number;
  name: string;
  group: string;
  unitPrice: number;
  min: number;
  max: number;
  active: boolean;
  maintenance: boolean;
  note: string;
}

export interface BuffOrderItem {
  id: string;
  post_id: string | null;
  target_url: string;
  service_map_id: number;
  service_name: string;
  service_path?: string;
  service_title?: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  status: 'pending' | 'success' | 'failed';
  remote_order_id: string | null;
  message: string;
  created_at: string;
}

export interface BuffStatus {
  browserOpen: boolean;
  loggedIn: boolean;
  balance: number | null;
  user: { id: number | null; username: string; name: string; balance: number | null } | null;
  servicePath: string;
  baseUrl: string;
  serviceName?: string;
  headless: boolean;
  autoCloseAfterOrder?: boolean;
  availableServices?: BuffAvailableService[];
  error?: string;
}

export interface BuffServicesResult {
  baseUrl: string;
  browserOpen: boolean;
  loggedIn: boolean;
  balance: number | null;
  user: BuffStatus['user'];
  serviceName: string;
  servicePath: string;
  availableServices?: BuffAvailableService[];
  version: string;
  fetchedAt: number;
  maps: BuffServiceMap[];
}

export interface BuffOrderResultItem {
  ok: boolean;
  url: string;
  message: string;
  order?: BuffOrderItem;
}

export interface BuffScheduleItem {
  id: string;
  post_id: string | null;
  account_id: string | null;
  target_url: string;
  caption_hint: string;
  service_path: string;
  service_title: string;
  service_map_id: number;
  service_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  scheduled_at: string;
  verify_public: boolean;
  retry_count: number;
  max_retries: number;
  status: 'scheduled' | 'running' | 'completed' | 'failed' | 'cancelled';
  last_error: string;
  order_id: string | null;
  created_at: string;
  updated_at: string;
  executed_at: string | null;
}
