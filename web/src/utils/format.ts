import { PLATFORM_BRANDS } from './constants';

export function formatBytes(bytes: number | undefined | null): string {
  const n = Number(bytes || 0);
  if (n <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 2)} ${units[i]}`;
}

export function formatDuration(sec: number | undefined | null): string {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}天 ${h}小时 ${m}分`;
  if (h > 0) return `${h}小时 ${m}分`;
  if (m > 0) return `${m}分 ${s % 60}秒`;
  return `${s}秒`;
}

export function formatTime(iso: string | undefined | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function formatElapsed(startIso?: string, endIso?: string): string {
  if (!startIso || !endIso) return '';
  const a = new Date(startIso).getTime();
  const b = new Date(endIso).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return '';
  const sec = (b - a) / 1000;
  if (sec < 0.05) return '';
  if (sec < 59.95) return `${sec.toFixed(1)}s`;
  const totalSec = Math.round(sec);
  return `${Math.floor(totalSec / 60)}m${totalSec % 60}s`;
}

export function formatShortDuration(seconds?: number): string {
  const s = Math.round(Number(seconds || 0));
  if (s <= 0) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function typeName(t?: string): string {
  const map: Record<string, string> = {
    video: '视频',
    image: '图集',
    multimedia: '混合媒体',
    article: '文章',
    audio: '音频',
    livephoto: '实况图',
    dynamic: '动态',
  };
  return (t && map[t]) || t || '内容';
}

export function taskStatusInfo(status: string): { label: string; cls: string } {
  const map: Record<string, { label: string; cls: string }> = {
    completed: { label: '已完成', cls: 'badge-success' },
    running: { label: '处理中', cls: 'badge-info' },
    queued: { label: '排队中', cls: 'badge-info' },
    failed: { label: '失败', cls: 'badge-danger' },
    rejected: { label: '策略拦截', cls: 'badge-warn' },
    cancelled: { label: '已取消', cls: 'badge-neutral' },
  };
  return map[status] || { label: status || '未知', cls: 'badge-neutral' };
}

export function platformBrand(id: string, fallbackName = ''): { label: string; bg: string } {
  const entry = PLATFORM_BRANDS[id];
  if (entry) {
    return { label: entry[0], bg: entry[1] };
  }
  return {
    label: (fallbackName || id || 'MP').slice(0, 2).toUpperCase(),
    bg: 'linear-gradient(135deg,#2563eb,#3b82f6)',
  };
}
