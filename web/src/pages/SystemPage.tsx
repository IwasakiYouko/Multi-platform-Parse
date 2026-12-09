import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Download, Eye, EyeOff, History, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { apiRequest } from '../api/client';
import { ChipInput, InstantNumber, SaveBadge } from '../components/InstantControls';
import { useApp } from '../store/AppContext';
import type { Config, ServerConfig } from '../types';
import { SECRET_SENTINEL } from '../utils/constants';
import { formatTime } from '../utils/format';

export const SystemPage: React.FC = () => {
  const {
    config,
    revision,
    me,
    bans,
    patchSection,
    putFullConfig,
    unbanIP,
    reloadTLS,
    logout,
    setHistoryOpen,
    getFieldState,
    toast,
  } = useApp();

  const [tab, setTab] = useState<'server' | 'security' | 'account'>('server');

  // Tier 3 Network/TLS form uses atomic apply to prevent half-typed port/CIDR lockouts.
  const [srvDraft, setSrvDraft] = useState<ServerConfig | null>(config?.server || null);
  const [srvRemoteChanged, setSrvRemoteChanged] = useState(false);
  const [forceLockout, setForceLockout] = useState(false);
  const [applyingServer, setApplyingServer] = useState(false);
  const [redirectHint, setRedirectHint] = useState('');
  const [reloadingTLS, setReloadingTLS] = useState(false);
  const [certInfo, setCertInfo] = useState<{ subject?: string; not_after?: string } | null>(null);

  // Account form
  const [accUsername, setAccUsername] = useState(me?.username || 'admin');
  const [accCurPwd, setAccCurPwd] = useState('');
  const [accNewPwd, setAccNewPwd] = useState('');
  const [showCur, setShowCur] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [accBusy, setAccBusy] = useState(false);

  const importRef = useRef<HTMLInputElement>(null);
  const lastSyncedServerKeyRef = useRef<string>(config ? JSON.stringify(config.server) : '');
  const srvDraftRef = useRef<ServerConfig | null>(srvDraft);
  srvDraftRef.current = srvDraft;

  const serverValueKey = config ? JSON.stringify(config.server) : '';

  useEffect(() => {
    if (!config || !serverValueKey) return;
    if (serverValueKey === lastSyncedServerKeyRef.current && srvDraftRef.current !== null) {
      return;
    }
    const isDirty =
      srvDraftRef.current !== null && JSON.stringify(srvDraftRef.current) !== lastSyncedServerKeyRef.current;
    if (isDirty) {
      setSrvRemoteChanged(true);
      return;
    }
    setSrvDraft({
      ...config.server,
      trusted_proxies: [...(config.server.trusted_proxies || [])],
      admin_networks: [...(config.server.admin_networks || [])],
    });
    setForceLockout(false);
    setSrvRemoteChanged(false);
    lastSyncedServerKeyRef.current = serverValueKey;
  }, [serverValueKey]);

  if (!config || !srvDraft) return null;

  const srvDirty = JSON.stringify(srvDraft) !== JSON.stringify(config.server);

  const handleApplyServer = async () => {
    setApplyingServer(true);
    setRedirectHint('');
    try {
      const res = await patchSection('server', srvDraft as unknown as Record<string, unknown>, 'server.apply', {
        force: forceLockout,
      });
      if (res) {
        const appliedServer = res.config.server;
        lastSyncedServerKeyRef.current = JSON.stringify(appliedServer);
        setSrvDraft({
          ...appliedServer,
          trusted_proxies: [...(appliedServer.trusted_proxies || [])],
          admin_networks: [...(appliedServer.admin_networks || [])],
        });
        setForceLockout(false);
        setSrvRemoteChanged(false);
        if (res.redirect_url) {
          setRedirectHint(res.redirect_url);
          toast('网络入口已热切换，请前往新地址继续访问', 'warn');
        } else {
          toast('网络监听与访问控制配置已原子热生效', 'success');
        }
      }
    } finally {
      setApplyingServer(false);
    }
  };

  const handleReloadTLS = async () => {
    setReloadingTLS(true);
    try {
      const info = await reloadTLS();
      if (info) setCertInfo(info);
    } finally {
      setReloadingTLS(false);
    }
  };

  const handleChangeAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccBusy(true);
    try {
      await apiRequest('/api/account', {
        method: 'POST',
        body: {
          username: accUsername.trim(),
          current_password: accCurPwd,
          new_password: accNewPwd,
        },
      });
      toast('管理员凭据已修改，旧会话已撤销，请重新登录', 'success');
      await logout();
    } catch (err) {
      toast(err instanceof Error ? err.message : '修改账户失败', 'error');
    } finally {
      setAccBusy(false);
    }
  };

  const handleExport = () => {
    const payload = JSON.stringify(config, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `multiparse-config-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('已导出脱敏配置 JSON 文件', 'success');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as Partial<Config>;
      if (!raw || typeof raw !== 'object') throw new Error('JSON 格式无效');
      const baseRevision = revision;
      const merged: Config = JSON.parse(JSON.stringify(config));
      if (raw.server) Object.assign(merged.server, raw.server);
      if (raw.onebot) {
        if (raw.onebot.token && raw.onebot.token.trim()) merged.onebot.token = raw.onebot.token;
        if (Array.isArray(raw.onebot.self_ids)) merged.onebot.self_ids = raw.onebot.self_ids.map(String);
      }
      if (raw.security) Object.assign(merged.security, raw.security);
      if (raw.proxy) Object.assign(merged.proxy, raw.proxy);
      if (raw.media) Object.assign(merged.media, raw.media);
      if (raw.cache) Object.assign(merged.cache, raw.cache);
      if (raw.policy) Object.assign(merged.policy, raw.policy);
      if (raw.platforms && typeof raw.platforms === 'object') {
        for (const [id, src] of Object.entries(raw.platforms)) {
          if (!merged.platforms[id] || !src) continue;
          const dst = merged.platforms[id];
          const nextCookie = src.cookie && src.cookie !== SECRET_SENTINEL ? src.cookie : dst.cookie;
          merged.platforms[id] = { ...dst, ...src, cookie: nextCookie };
        }
      }
      const res = await putFullConfig(merged, false, baseRevision);
      if (res) {
        if (res.redirect_url) {
          setRedirectHint(res.redirect_url);
          toast('配置已导入且监听入口已切换，请前往新地址继续访问', 'warn');
        } else {
          toast('配置 JSON 已安全导入并立即生效（未改动的密钥与 Cookie 已自动保留）', 'success');
        }
      }
    } catch (err) {
      toast(`导入失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <div className="segmented">
          <button type="button" className={`seg-btn ${tab === 'server' ? 'active' : ''}`} onClick={() => setTab('server')}>
            网络监听与 TLS
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'security' ? 'active' : ''}`}
            onClick={() => setTab('security')}
          >
            登录安全与封禁 ({bans.length})
          </button>
          <button type="button" className={`seg-btn ${tab === 'account' ? 'active' : ''}`} onClick={() => setTab('account')}>
            账户与配置备份
          </button>
        </div>
      </div>

      {redirectHint ? (
        <div className="alert alert-warn row-between" style={{ marginBottom: 14 }}>
          <span>
            新入口已热生效：
            <a href={redirectHint} className="qq-link mono" style={{ marginLeft: 6 }}>
              {redirectHint}
            </a>
          </span>
          <a href={redirectHint} className="btn btn-primary btn-xs">
            前往新入口
          </a>
        </div>
      ) : null}

      {tab === 'server' ? (
        <div className="stack-md">
          <div className="alert alert-info">
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              网络监听、TLS 与管理来源网段采用<strong>两阶段原子热切换</strong>（预检通过再切换，失败 100% 保留原入口，无需重启容器）。
              您当前被识别的客户端 IP 为：<code className="mono"><strong>{me?.client_ip || '未知'}</strong></code>。
            </div>
          </div>

          {srvRemoteChanged ? (
            <div className="alert alert-warn row-between">
              <span>检测到其他会话已更新网络监听/TLS 配置，当前表单保留您的未提交草稿。</span>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => {
                  setSrvDraft({
                    ...config.server,
                    trusted_proxies: [...(config.server.trusted_proxies || [])],
                    admin_networks: [...(config.server.admin_networks || [])],
                  });
                  setForceLockout(false);
                  setSrvRemoteChanged(false);
                  lastSyncedServerKeyRef.current = JSON.stringify(config.server);
                }}
              >
                加载最新配置
              </button>
            </div>
          ) : null}

          <div className="grid-3">
            <label className="field">
              <span className="field-label">监听地址 (IP 或 localhost)</span>
              <input
                type="text"
                className="mono"
                value={srvDraft.listen}
                onChange={(e) => setSrvDraft({ ...srvDraft, listen: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field-label">监听端口 (1–65535)</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={srvDraft.port}
                onChange={(e) => setSrvDraft({ ...srvDraft, port: Number(e.target.value) || 0 })}
              />
            </label>
            <label className="field">
              <span className="field-label">对外访问地址 External URL（可选）</span>
              <input
                type="text"
                className="mono"
                value={srvDraft.external_url}
                onChange={(e) => setSrvDraft({ ...srvDraft, external_url: e.target.value })}
                placeholder="https://parse.example.com"
              />
            </label>
          </div>

          <div className="switch-row">
            <div className="switch-row-text">
              <strong>启用原生 HTTPS / WSS (TLS)</strong>
              <span>开启后需提供容器内可读的 PEM 证书链与私钥路径；若前置 Nginx/Caddy 反代请保持关闭并配置下方受信代理 IP</span>
            </div>
            <label className="switch">
              <input
                type="checkbox"
                checked={srvDraft.tls}
                onChange={(e) => setSrvDraft({ ...srvDraft, tls: e.target.checked })}
              />
              <span className="switch-slider" />
            </label>
          </div>

          <div className="grid-2">
            <label className="field">
              <span className="field-label">TLS 证书文件路径 (Cert File)</span>
              <input
                type="text"
                className="mono"
                value={srvDraft.cert_file}
                onChange={(e) => setSrvDraft({ ...srvDraft, cert_file: e.target.value })}
                placeholder="/certs/fullchain.pem"
              />
            </label>
            <label className="field">
              <span className="field-label">TLS 私钥文件路径 (Key File)</span>
              <input
                type="text"
                className="mono"
                value={srvDraft.key_file}
                onChange={(e) => setSrvDraft({ ...srvDraft, key_file: e.target.value })}
                placeholder="/certs/privkey.pem"
              />
            </label>
          </div>

          <div className="grid-2">
            <ChipInput
              label="受信任反向代理 IP / CIDR（仅受信代理才解析 X-Forwarded-For）"
              hint="例如 127.0.0.1 或 172.16.0.0/12，回车添加"
              values={srvDraft.trusted_proxies || []}
              placeholder="输入 IP 或 CIDR 并回车…"
              onChange={(next) => setSrvDraft({ ...srvDraft, trusted_proxies: next })}
            />
            <ChipInput
              label="允许访问管理后台的客户端网段（留空不限制）"
              hint="内置防自锁校验：若新网段不包含您当前 IP，默认将拦截保存"
              values={srvDraft.admin_networks || []}
              placeholder="例如 192.168.1.0/24，回车添加…"
              onChange={(next) => setSrvDraft({ ...srvDraft, admin_networks: next })}
            />
          </div>

          {certInfo ? (
            <div className="alert alert-success text-xs">
              证书热重载成功 · Subject: <strong className="mono">{certInfo.subject || '-'}</strong> · 有效期至：
              <strong className="mono">{formatTime(certInfo.not_after)}</strong>
            </div>
          ) : null}

          <div className="row-between card-subtle">
            <div className="row-gap-sm">
              <label className="row-gap-sm text-xs muted" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={forceLockout}
                  onChange={(e) => setForceLockout(e.target.checked)}
                />
                <span>跳过防自锁检查（仅限明确通过其他 IP 接入时勾选）</span>
              </label>
              <SaveBadge state={getFieldState('server.apply')} />
            </div>
            <div className="row-gap-sm">
              {config.server.tls ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={reloadingTLS}
                  onClick={() => void handleReloadTLS()}
                  title="证书文件在磁盘原地续签后，无需重启即可热加载新证书"
                >
                  <RefreshCw size={13} className={reloadingTLS ? 'spin' : undefined} />
                  {reloadingTLS ? '重载中…' : '原地热重载 TLS 证书'}
                </button>
              ) : null}
              {srvDirty ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSrvDraft({ ...config.server })}
                >
                  还原
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!srvDirty || applyingServer}
                onClick={() => void handleApplyServer()}
              >
                {applyingServer ? '预检并热切换中…' : '校验并热应用网络配置'}
              </button>
            </div>
          </div>
        </div>
      ) : tab === 'security' ? (
        <div className="stack-md">
          <div className="grid-2">
            <InstantNumber
              label="允许连续密码错误次数 (1–100 · 敏感项)"
              value={config.security.failures}
              min={1}
              max={100}
              saveState={getFieldState('security.failures')}
              onCommit={(v) => patchSection('security', { failures: v }, 'security.failures')}
            />
            <InstantNumber
              label="失败计数统计窗口（分钟，1–1440 · 敏感项）"
              value={config.security.window_minutes}
              min={1}
              max={1440}
              saveState={getFieldState('security.window_minutes')}
              onCommit={(v) => patchSection('security', { window_minutes: v }, 'security.window_minutes')}
            />
            <InstantNumber
              label="触发阈值后自动封禁时长（分钟，1–43200 · 敏感项）"
              value={config.security.ban_minutes}
              min={1}
              max={43200}
              saveState={getFieldState('security.ban_minutes')}
              onCommit={(v) => patchSection('security', { ban_minutes: v }, 'security.ban_minutes')}
            />
            <InstantNumber
              label="登录会话有效时长（小时，1–168 · 敏感项）"
              hint="缩短会话时长将立即截断所有已有活跃会话的有效期"
              value={config.security.session_hours}
              min={1}
              max={168}
              saveState={getFieldState('security.session_hours')}
              onCommit={(v) => patchSection('security', { session_hours: v }, 'security.session_hours')}
            />
          </div>

          <div>
            <h4 className="text-sm" style={{ marginBottom: 8 }}>
              当前封禁 IP 列表 ({bans.length})
            </h4>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>被封禁 IP</th>
                    <th>累计失败</th>
                    <th>解封时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {bans.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted" style={{ textAlign: 'center', padding: 20 }}>
                        当前没有处于封禁状态的客户端 IP
                      </td>
                    </tr>
                  ) : (
                    bans.map((b) => (
                      <tr key={b.ip}>
                        <td className="mono">
                          <strong>{b.ip}</strong>
                        </td>
                        <td>{b.failures} 次</td>
                        <td className="text-xs muted">{formatTime(b.banned_until)}</td>
                        <td>
                          <button type="button" className="btn btn-secondary btn-xs" onClick={() => void unbanIP(b.ip)}>
                            解除封禁
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid-2">
          <div className="card-subtle">
            <h4 style={{ marginBottom: 12 }}>修改管理员账号与密码</h4>
            <form onSubmit={handleChangeAccount} className="stack-md">
              <label className="field">
                <span className="field-label">新管理员用户名</span>
                <input
                  type="text"
                  required
                  maxLength={64}
                  value={accUsername}
                  onChange={(e) => setAccUsername(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">当前管理员密码</span>
                <div className="input-group">
                  <input
                    type={showCur ? 'text' : 'password'}
                    required
                    maxLength={1024}
                    autoComplete="current-password"
                    value={accCurPwd}
                    onChange={(e) => setAccCurPwd(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowCur((v) => !v)}
                    aria-label={showCur ? '隐藏当前密码' : '显示当前密码'}
                    title={showCur ? '隐藏当前密码' : '显示当前密码'}
                  >
                    {showCur ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>
              <label className="field">
                <span className="field-label">新管理员密码（至少 12 位）</span>
                <div className="input-group">
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={12}
                    maxLength={1024}
                    autoComplete="new-password"
                    value={accNewPwd}
                    onChange={(e) => setAccNewPwd(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowNew((v) => !v)}
                    aria-label={showNew ? '隐藏新密码' : '显示新密码'}
                    title={showNew ? '隐藏新密码' : '显示新密码'}
                  >
                    {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>
              <button type="submit" className="btn btn-primary" disabled={accBusy}>
                {accBusy ? '更新中…' : '保存新凭据并重新登录'}
              </button>
            </form>
          </div>

          <div className="card-subtle stack-md">
            <div>
              <h4 style={{ marginBottom: 6 }}>配置导入导出与版本回滚</h4>
              <p className="text-xs muted">
                支持导出脱敏 JSON 备份或跨版本导入恢复（自动保留目标实例已加密存储的密钥与 Cookie）；所有历史修改均支持一键回滚。
              </p>
            </div>
            <div className="row-gap-sm">
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleExport}>
                <Download size={14} />
                导出配置 JSON
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => importRef.current?.click()}>
                <Upload size={14} />
                导入并即时生效…
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryOpen(true)}>
                <History size={14} />
                打开变更历史与回滚
              </button>
            </div>
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={(e) => void handleImportFile(e)}
            />
            <div className="alert alert-warn text-xs">
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                导出 JSON 已脱敏密钥与 Cookie，不能替代完整 <code>/data</code> 数据卷（含 <code>encryption.key</code>）灾备。
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
