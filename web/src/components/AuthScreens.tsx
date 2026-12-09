import React, { useState } from 'react';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../store/AppContext';
import type { MeResponse } from '../types';

export const LoginScreen: React.FC = () => {
  const { theme, toggleTheme, enterConsole } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const me = await apiRequest<MeResponse>('/api/login', {
        method: 'POST',
        body: { username: username.trim(), password },
      });
      setPassword('');
      await enterConsole(me);
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-header">
          <div className="brand-mark">MP</div>
          <div>
            <h1>MultiParse 控制台</h1>
            <p className="muted text-xs">多平台内容解析与 OneBot 投递中枢</p>
          </div>
          <button
            type="button"
            className="icon-btn auth-theme-btn"
            onClick={toggleTheme}
            title="切换明暗主题"
            aria-label="切换明暗主题"
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="stack-md" autoComplete="on">
          {error ? <div className="alert alert-danger">{error}</div> : null}
          <label className="field">
            <span className="field-label">管理员账号</span>
            <input
              type="text"
              name="username"
              autoComplete="username"
              required
              maxLength={64}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="请输入管理员用户名"
            />
          </label>
          <label className="field">
            <span className="field-label">登录密码</span>
            <div className="input-group">
              <input
                type={showPwd ? 'text' : 'password'}
                name="password"
                autoComplete="current-password"
                required
                maxLength={1024}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="请输入管理员密码"
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowPwd((v) => !v)}
                aria-label={showPwd ? '隐藏登录密码' : '显示登录密码'}
                title={showPwd ? '隐藏登录密码' : '显示登录密码'}
              >
                {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </label>
          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? '登录中…' : '登录管理后台'}
          </button>
          <p className="auth-footnote muted">
            已启用 Argon2id 口令散列、HttpOnly 严格同源会话、短期提权锁与登录失败 IP 自动封禁。
          </p>
        </form>
      </div>
    </main>
  );
};

export const ForcePasswordScreen: React.FC = () => {
  const { me, logout, toast } = useApp();
  const [username, setUsername] = useState(me?.username || 'admin');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCur, setShowCur] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/api/account', {
        method: 'POST',
        body: {
          username: username.trim(),
          current_password: currentPassword,
          new_password: newPassword,
        },
      });
      toast('管理员凭据已更新，请使用新密码登录', 'success');
      await logout();
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改凭据失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <div className="auth-header">
          <div className="brand-mark warn">!</div>
          <div>
            <h1>首次登录安全设置</h1>
            <p className="muted text-xs">为保障系统安全，请先修改初始管理员密码后再进入控制台</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="stack-md">
          {error ? <div className="alert alert-danger">{error}</div> : null}
          <label className="field">
            <span className="field-label">管理员用户名（可同步修改）</span>
            <input
              type="text"
              required
              maxLength={64}
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">当前初始密码</span>
            <div className="input-group">
              <input
                type={showCur ? 'text' : 'password'}
                required
                maxLength={1024}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="输入刚登录使用的初始密码"
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCur((v) => !v)}
                aria-label={showCur ? '隐藏当前初始密码' : '显示当前初始密码'}
                title={showCur ? '隐藏当前初始密码' : '显示当前初始密码'}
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
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="建议包含大小写字母、数字与符号"
              />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowNew((v) => !v)}
                aria-label={showNew ? '隐藏新管理员密码' : '显示新管理员密码'}
                title={showNew ? '隐藏新管理员密码' : '显示新管理员密码'}
              >
                {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </label>
          <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
            {submitting ? '提交中…' : '更新凭据并重新登录'}
          </button>
        </form>
      </div>
    </main>
  );
};
