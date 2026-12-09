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
  const cardRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (sudoPrompt.open && !wasOpenRef.current) {
      openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      setPassword('');
      setShowPwd(false);
      setError('');
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!sudoPrompt.open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener && opener.isConnected) {
        window.requestAnimationFrame(() => opener.focus());
      }
    }
  }, [sudoPrompt.open]);

  if (!sudoPrompt.open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !cardRef.current) return;
    const focusables = Array.from(
      cardRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || !cardRef.current.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !cardRef.current.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  };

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
      onKeyDown={handleKeyDown}
    >
      <div ref={cardRef} className="modal-card" role="dialog" aria-modal="true" aria-labelledby="sudo-modal-title">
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
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? '隐藏管理员密码' : '显示管理员密码'}
              title={showPwd ? '隐藏管理员密码' : '显示管理员密码'}
            >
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
