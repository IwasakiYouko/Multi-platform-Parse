import React, { useEffect, useState } from 'react';
import { History, RotateCcw, X } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatTime } from '../utils/format';

export const HistoryDrawer: React.FC = () => {
  const { historyOpen, setHistoryOpen, history, historyLoading, historyError, revision, loadHistory, rollbackRevision } =
    useApp();
  const [rollingRev, setRollingRev] = useState<number | null>(null);

  useEffect(() => {
    if (historyOpen) {
      void loadHistory();
    }
  }, [historyOpen, loadHistory]);

  if (!historyOpen) return null;

  const handleRollback = async (targetRev: number) => {
    setRollingRev(targetRev);
    try {
      await rollbackRevision(targetRev);
    } finally {
      setRollingRev(null);
    }
  };

  return (
    <>
      <div className="overlay-backdrop" onClick={() => setHistoryOpen(false)} />
      <aside className="drawer" aria-label="配置变更历史与一键回滚">
        <div className="drawer-header">
          <div className="row-gap-sm">
            <History size={18} color="var(--primary)" />
            <div>
              <h3>配置变更历史与回滚</h3>
              <p className="muted text-xs">当前生效版本：#{revision} · 保留最近 25 次加密配置快照</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={() => setHistoryOpen(false)} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {historyLoading && history.length === 0 ? (
            <div className="empty-state-box">
              <strong>正在加载历史快照…</strong>
              <span className="text-xs">正在读取最近 25 次加密配置版本记录</span>
            </div>
          ) : historyError ? (
            <div className="empty-state-box">
              <strong>历史快照加载失败</strong>
              <span className="text-xs">{historyError}</span>
              <button type="button" className="btn btn-secondary btn-xs" onClick={() => void loadHistory()}>
                重新加载
              </button>
            </div>
          ) : history.length === 0 ? (
            <div className="empty-state-box">
              <strong>暂无历史快照</strong>
              <span className="text-xs">每次即时生效的参数更改都会自动归档在此，支持随时一键撤销恢复</span>
            </div>
          ) : (
            <div className="stack-sm">
              {history.map((item) => {
                const isCurrent = item.revision === revision;
                return (
                  <div key={item.revision} className="history-item">
                    <div className="stack-xs" style={{ minWidth: 0 }}>
                      <div className="row-gap-sm">
                        <span className="badge badge-neutral mono">#{item.revision}</span>
                        {isCurrent ? <span className="badge badge-success">当前生效</span> : null}
                        <strong className="text-sm truncate">{item.summary}</strong>
                      </div>
                      <span className="text-xs muted">
                        {formatTime(item.created_at)} · 操作者：{item.actor}
                      </span>
                    </div>
                    {!isCurrent ? (
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={rollingRev !== null}
                        onClick={() => void handleRollback(item.revision)}
                      >
                        <RotateCcw size={12} />
                        {rollingRev === item.revision ? '恢复中…' : '回滚'}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <span className="text-xs muted">回滚会通过同一套热更新引擎立即同步至所有模块</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setHistoryOpen(false)}>
            关闭
          </button>
        </div>
      </aside>
    </>
  );
};
