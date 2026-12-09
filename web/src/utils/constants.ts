import type { RouteId } from '../types';

export const DEFAULT_TEMPLATE = '{title}\n{tags}\n{content}\n{url}';
export const SECRET_SENTINEL = '********';

export const STYLED_VARS = [
  { token: '{title}', label: '【标题】', desc: '带方括号标题块' },
  { token: '{tags}', label: '#话题标签', desc: '提取平台标签并自动剥离正文尾部重复标签' },
  { token: '{author}', label: '作者：昵称', desc: '带前缀作者行' },
  { token: '{duration}', label: '时长：04:32', desc: '音视频时长，纯图文作品自动折叠' },
  { token: '{content}', label: '正文摘要', desc: '自动去重标题与尾部标签，超长自动摘要并收入合并转发' },
  { token: '{url}', label: '链接：URL', desc: '按标准直链策略输出纯净无追踪链接' },
  { token: '{clean_url}', label: '净化链接', desc: '始终输出剥离追踪参数后的标准直链' },
  { token: '{platform}', label: '[平台名]', desc: '例如 [哔哩哔哩]' },
  { token: '{type}', label: '[类型]', desc: '例如 [视频] / [图集]' },
  { token: '{media_stats}', label: '媒体统计', desc: '例如 共 1 个视频' },
] as const;

export const RAW_VARS = [
  { token: '{raw_title}', label: '纯标题' },
  { token: '{raw_tags}', label: '纯标签' },
  { token: '{raw_author}', label: '纯作者' },
  { token: '{raw_duration}', label: '纯时长' },
  { token: '{raw_content}', label: '纯正文' },
  { token: '{raw_url}', label: '纯链接' },
  { token: '{raw_clean_url}', label: '纯净化链接' },
  { token: '{raw_platform}', label: '纯平台名' },
  { token: '{raw_type}', label: '纯类型名' },
] as const;

export const TEMPLATE_PRESETS = [
  { name: '标准名片 (默认)', value: '{title}\n{tags}\n{content}\n{url}' },
  { name: '含作者名片', value: '{title}\n{author}\n{tags}\n{content}\n{url}' },
  { name: '仅标题 + 链接', value: '{title}\n{url}' },
  { name: '精简卡片', value: '{platform} {type}\n{title}\n{tags}\n{media_stats}\n{clean_url}' },
] as const;

export const PLATFORM_BRANDS: Record<string, [string, string]> = {
  bilibili: ['B站', 'linear-gradient(135deg,#00a1d6,#fb7299)'],
  douyin: ['抖音', 'linear-gradient(135deg,#111827,#fe2c55)'],
  tiktok: ['TK', 'linear-gradient(135deg,#0f172a,#25f4ee)'],
  xhs: ['小红', 'linear-gradient(135deg,#ff2442,#ff6b81)'],
  weibo: ['微博', 'linear-gradient(135deg,#e6162d,#ff8200)'],
  kuaishou: ['快手', 'linear-gradient(135deg,#ff4906,#ff7a00)'],
  twitter: ['X', 'linear-gradient(135deg,#0f172a,#334155)'],
  instagram: ['IG', 'linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)'],
  youtube: ['YT', 'linear-gradient(135deg,#dc2626,#ef4444)'],
  facebook: ['FB', 'linear-gradient(135deg,#1877f2,#3b82f6)'],
  threads: ['TH', 'linear-gradient(135deg,#18181b,#52525b)'],
  tieba: ['贴吧', 'linear-gradient(135deg,#2563eb,#38bdf8)'],
  weixin: ['公众', 'linear-gradient(135deg,#07c160,#10b981)'],
  weixin_channels: ['视频', 'linear-gradient(135deg,#fa9d3b,#f59e0b)'],
  coolapk: ['酷安', 'linear-gradient(135deg,#11a668,#34d399)'],
  pipix: ['皮皮', 'linear-gradient(135deg,#ff6289,#f43f5e)'],
  zuiyou: ['最右', 'linear-gradient(135deg,#3b82f6,#8b5cf6)'],
  xiaoheihe: ['黑盒', 'linear-gradient(135deg,#1e293b,#475569)'],
  snapchat: ['SC', 'linear-gradient(135deg,#eab308,#f59e0b)'],
  zhihu: ['知乎', 'linear-gradient(135deg,#056de8,#3b82f6)'],
  douban: ['豆瓣', 'linear-gradient(135deg,#007722,#16a34a)'],
  bangumi: ['BGM', 'linear-gradient(135deg,#f09199,#ec4899)'],
  toutiao: ['头条', 'linear-gradient(135deg,#f85959,#dc2626)'],
  medium: ['Med', 'linear-gradient(135deg,#111827,#374151)'],
};

export const ROUTE_META: Record<RouteId, { title: string; subtitle: string }> = {
  overview: {
    title: '运行概览与沙盒',
    subtitle: '实时掌握引擎指标与 SSE 动态，在线测试解析、去追踪直链对比与双消息仿真',
  },
  tasks: {
    title: '任务与缓存中心',
    subtitle: '实时增量追踪解析队列与历史任务，精细管理本地媒体缓存与会话冷却',
  },
  platforms: {
    title: '平台与消息模板',
    subtitle: '参数修改即时生效：自由组合全局与平台级消息块变量、封面策略与平台凭据',
  },
  onebot: {
    title: '机器人与群策略',
    subtitle: '管理 OneBot v11 反向 WebSocket 接入、引用回复、防刷屏冷却及黑白名单',
  },
  media: {
    title: '媒体与网络代理',
    subtitle: '实时调节画质、磁盘与并发上限（降配额自动 LRU 释放），支持候选代理直测',
  },
  system: {
    title: '系统与安全设置',
    subtitle: '网络监听与 TLS 原地热重载（含防自锁保护）、封禁管理、凭据修改与版本回滚',
  },
};
