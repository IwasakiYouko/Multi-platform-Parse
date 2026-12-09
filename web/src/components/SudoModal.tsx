import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useApp } from '../store/AppContext';

export const SudoModal: React.FC = () => {
  const { sudoPrompt, confirmSudoPassword, cancelSudoPrompt } = useApp();
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (sudoPrompt.open) {
      setPassword('');
      setShowPwd(false);
      setError('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [sudoPrompt.open]);

  if (!sudoPrompt.open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setSubmitting(true);
    setError('');
    try {
      await confirmSudoPassword(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : '密码校验失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) cancelSudoPrompt();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="sudo-modal-title">
        <div className="row-gap-sm">
          <ShieldCheck size={20} color="var(--primary)" />
          <h3 id="sudo-modal-title">{sudoPrompt.title}</h3>
        </div>
        <p className="muted text-sm">{sudoPrompt.description}</p>
        {error ? <div className="alert alert-danger">{error}</div> : null}
        <form onSubmit={handleSubmit} className="stack-md">
          <div className="input-group">
            <input
              ref={inputRef}
              type={showPwd ? 'text' : 'password'}
              required
              maxLength={1024}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入当前管理员密码"
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowPwd((v) => !v)}>
              {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={cancelSudoPrompt} disabled={submitting}>
              取消
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? '验证中…' : '验证并解锁 10 分钟'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
