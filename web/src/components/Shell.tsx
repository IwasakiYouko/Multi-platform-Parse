import React, { useState } from 'react';
import {
  Bot,
  Film,
  History,
  LayoutDashboard,
  Layers,
  ListTodo,
  Lock,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { useApp } from '../store/AppContext';
import type { RouteId } from '../types';
import { ROUTE_META } from '../utils/constants';
import { formatCountdown } from '../utils/format';

export const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    theme,
    toggleTheme,
    me,
    route,
    setRoute,
    sseState,
    status,
    bans,
    revision,
    elevated,
    elevatedRemainingSec,
    requestSudoUnlock,
    lockSudo,
    lastEffect,
    redirectBannerUrl,
    clearRedirectBanner,
    setHistoryOpen,
    refreshAll,
    logout,
  } = useApp();

  const [mobileOpen, setMobileOpen] = useState(false);

  const botsCount = status?.bots?.length || 0;
  const activeCount = (status?.active_tasks || 0) + (status?.queue_size || 0);
  const meta = ROUTE_META[route];

  const navGroups: Array<{
    title: string;
    items: Array<{ id: RouteId; label: string; icon: React.ReactNode; badge?: number; warn?: boolean; showZero?: boolean }>;
  }> = [
    {
      title: '监控与调试',
      items: [
        { id: 'overview', label: '运行概览与沙盒', icon: <LayoutDashboard size={17} /> },
        { id: 'tasks', label: '任务与缓存中心', icon: <ListTodo size={17} />, badge: activeCount },
      ],
    },
    {
      title: '解析与路由',
      items: [
        { id: 'platforms', label: '平台与消息模板', icon: <Layers size={17} /> },
        { id: 'onebot', label: '机器人与群策略', icon: <Bot size={17} />, badge: botsCount, showZero: true },
      ],
    },
    {
      title: '资源与系统',
      items: [
        { id: 'media', label: '媒体与网络代理', icon: <Film size={17} /> },
        { id: 'system', label: '系统与安全设置', icon: <Settings size={17} />, badge: bans.length, warn: true },
      ],
    },
  ];

  const handleSelectRoute = (id: RouteId) => {
    setRoute(id);
    setMobileOpen(false);
  };

  return (
    <div className="app-shell">
      {mobileOpen ? <div className="overlay-backdrop" onClick={() => setMobileOpen(false)} /> : null}

      <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">MP</div>
          <div className="brand-meta">
            <strong>MultiParse</strong>
            <div className="row-gap-sm">
              <span className="badge badge-neutral">v{status?.version || '2.3.0'}</span>
              {revision > 0 ? <span className="badge badge-info mono">rev #{revision}</span> : null}
            </div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="主导航">
          {navGroups.map((group) => (
            <div key={group.title} className="nav-group">
              <div className="nav-group-title">{group.title}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${route === item.id ? 'active' : ''}`}
                  onClick={() => handleSelectRoute(item.id)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge !== undefined && (item.badge > 0 || item.showZero) ? (
                    <span className={`nav-pill ${item.warn ? 'warn' : ''}`}>{item.badge}</span>
                  ) : null}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sse-chip" title="Server-Sent Events 实时推送通道">
            <span className={`status-dot ${sseState === 'connected' ? 'online' : 'warn'}`} />
            <span>{sseState === 'connected' ? '实时通道已连接 · 即时生效' : '实时通道重连中…'}</span>
          </div>
          <div className="sidebar-footer-row">
            <div className="admin-chip">
              <span className="status-dot online" />
              <span className="truncate">{me?.username || 'admin'}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-xs" onClick={() => void logout()}>
              <LogOut size={13} />
              退出
            </button>
          </div>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="打开菜单"
            >
              <Menu size={18} />
            </button>
            <div>
              <h2>{meta.title}</h2>
              <p className="muted">{meta.subtitle}</p>
            </div>
          </div>

          <div className="topbar-actions">
            {lastEffect ? (
              <div className={`effect-pill ${lastEffect.tone}`} title={lastEffect.detail || lastEffect.text}>
                <Zap size={13} />
                <span className="truncate">{lastEffect.detail ? `${lastEffect.text} · ${lastEffect.detail}` : lastEffect.text}</span>
              </div>
            ) : null}

            {elevated ? (
              <button
                type="button"
                className="sudo-pill unlocked"
                onClick={() => void lockSudo()}
                title="点击立即锁定敏感配置编辑权限"
              >
                <Unlock size={13} />
                <span className="mono">已解锁 {formatCountdown(elevatedRemainingSec)}</span>
                <span>· 锁定</span>
              </button>
            ) : (
              <button
                type="button"
                className="sudo-pill"
                onClick={() => void requestSudoUnlock()}
                title="验证一次管理员密码，10分钟内修改 Cookie/代理/安全/监听免重复输入"
              >
                <Lock size={13} />
                <span>安全解锁</span>
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setHistoryOpen(true)}
              title="查看配置历史快照并一键回滚"
            >
              <History size={14} />
              变更历史
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={() => void refreshAll(false)}
              title="手动同步状态与配置"
              aria-label="刷新数据"
            >
              <RefreshCw size={15} />
            </button>

            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              title="切换明暗主题"
              aria-label="切换明暗主题"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        <main className="page-content">
          {redirectBannerUrl ? (
            <div className="alert alert-warn row-between" style={{ marginBottom: 14 }}>
              <span>
                服务入口地址已切换，后续配置修改请在新地址操作：
                <a href={redirectBannerUrl} className="qq-link mono" style={{ marginLeft: 6 }}>
                  {redirectBannerUrl}
                </a>
              </span>
              <div className="row-gap-sm">
                <a href={redirectBannerUrl} className="btn btn-primary btn-xs">
                  前往新入口
                </a>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={clearRedirectBanner}
                  aria-label="关闭入口切换提示"
                  title="关闭提示"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ) : null}
          {children}
        </main>
      </div>
    </div>
  );
};
