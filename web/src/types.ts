export interface ServerConfig {
  listen: string;
  port: number;
  external_url: string;
  tls: boolean;
  cert_file: string;
  key_file: string;
  trusted_proxies: string[];
  admin_networks: string[];
}

export interface OneBotConfig {
  token: string;
  self_ids: string[];
}

export interface SecurityConfig {
  failures: number;
  window_minutes: number;
  ban_minutes: number;
  session_hours: number;
}

export interface ProxyConfig {
  mode: 'direct' | 'overseas' | 'all';
  url: string;
}

export interface MediaConfig {
  max_bytes: number;
  max_duration_seconds: number;
  max_images: number;
  quality: number;
  concurrency: number;
  transcode_concurrency: number;
  max_disk_bytes: number;
  auto_download: boolean;
  show_cover: boolean;
  show_info: boolean;
  clean_url: boolean;
  xhs_keep_token: boolean;
  forward_enabled: boolean;
  summary_length: number;
  max_tags: number;
  message_template: string;
  oversize_mode: 'link' | 'file';
  transport: 'file' | 'http';
}

export interface CacheConfig {
  ttl_hours: number;
}

export interface PolicyConfig {
  enabled: boolean;
  private_enabled: boolean;
  group_reply: boolean;
  emoji_reaction: boolean;
  group_silent_error: boolean;
  max_links_per_msg: number;
  group_whitelist: number[];
  group_blacklist: number[];
  reject_text: string;
  cooldown_seconds: number;
}

export interface PlatformPolicy {
  enabled: boolean;
  nsfw_blocked: boolean;
  overseas: boolean;
  cookie: string;
  reject_text: string;
  silent: boolean;
  template_mode: 'inherit' | 'custom' | 'none';
  message_template: string;
  cover_mode: 'inherit' | 'on' | 'off';
}

export interface Config {
  schema_version?: number;
  server: ServerConfig;
  onebot: OneBotConfig;
  security: SecurityConfig;
  proxy: ProxyConfig;
  media: MediaConfig;
  cache: CacheConfig;
  policy: PolicyConfig;
  platforms: Record<string, PlatformPolicy>;
}

export interface PlatformMeta {
  id: string;
  name: string;
  overseas: boolean;
  domains: string[];
  types: string[];
}

export interface MeResponse {
  username: string;
  must_change_password: boolean;
  csrf_token: string;
  elevated: boolean;
  elevated_until?: string | null;
  elevated_remaining_seconds: number;
  client_ip: string;
}

export interface BotStatus {
  self_id: string;
  connected_at: string;
  last_seen: string;
}

export interface CookieAlert {
  platform: string;
  reason: string;
  detected_at: string;
}

export interface RuntimeStatus {
  version: string;
  uptime_seconds: number;
  listen: string;
  url: string;
  onebot_ws_url: string;
  bots: BotStatus[];
  cache_entries: number;
  cache_bytes: number;
  active_tasks: number;
  queue_size: number;
  pending_cleanup: number;
  cleanup_error: string;
  cookie_alerts: CookieAlert[];
  data_dir: string;
  cache_dir: string;
}

export interface TaskRecord {
  id: string;
  bot_id: string;
  group_id: number;
  user_id: number;
  platform: string;
  url: string;
  clean_url?: string;
  cache_key: string;
  status: string;
  message: string;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface CacheRecord {
  key: string;
  platform: string;
  url: string;
  clean_url: string;
  title: string;
  author: string;
  type: string;
  size: number;
  bytes: number;
  file_count: number;
  created_at: string;
  expires_at: string;
}

export interface BanRecord {
  ip: string;
  failures: number;
  window_start: string;
  banned_until: string;
}

export interface ConfigSnapshotMeta {
  revision: number;
  created_at: string;
  actor: string;
  summary: string;
}

export interface ConfigApplyResponse {
  ok: boolean;
  revision: number;
  config: Config;
  effects: string[];
  redirect_url?: string;
}

export interface URLDiffSummary {
  original: string;
  clean: string;
  changed: boolean;
  stripped_params: string[];
}

export interface PreviewMediaItem {
  kind: string;
  url: string;
  width?: number;
  height?: number;
  duration?: number;
  backup_urls?: string[];
  audio_backup_urls?: string[];
}

export interface ParsePreviewResponse {
  request_url?: string;
  result: {
    platform: string;
    source_url: string;
    canonical_url?: string;
    cover_url?: string;
    title: string;
    author?: string;
    tags?: string[];
    content: string;
    cookie_expired?: boolean;
    degraded_reason?: string;
    type: string;
    media: PreviewMediaItem[];
  };
  rendered: string;
  clean_url: string;
  display_url: string;
  effective_template: string;
  show_cover: boolean;
  media_count: number;
  visual_items: number;
  message2_mode: 'none' | 'direct_video' | 'merged_forward' | 'text_forward' | 'sequential';
  full_text_forward: boolean;
  forward_text_chunks: string[] | null;
  url_diff: URLDiffSummary;
}

export interface TemplateRenderResponse {
  platform: string;
  platform_name: string;
  sample_author: string;
  rendered: string;
  clean_url: string;
  display_url: string;
  effective_template: string;
  show_cover: boolean;
  media_count: number;
  visual_items: number;
  message2_mode: 'none' | 'direct_video' | 'merged_forward' | 'text_forward' | 'sequential';
  full_text_forward: boolean;
  forward_text_chunks: string[] | null;
  url_diff: URLDiffSummary;
}

export type RouteId = 'overview' | 'tasks' | 'platforms' | 'onebot' | 'media' | 'system';

export type FieldSaveState = 'idle' | 'saving' | 'saved' | 'error';
