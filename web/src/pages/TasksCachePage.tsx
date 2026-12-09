import React, { useMemo, useState } from 'react';
import { Copy, Play, RotateCcw, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppContext';
import { formatBytes, formatElapsed, formatTime, taskStatusInfo, typeName } from '../utils/format';

export const TasksCachePage: React.FC = () => {
  const {
    tasks,
    cache,
    platformName,
    replayInSandbox,
    deleteCacheItem,
    clearCache,
    clearCooldowns,
    toast,
  } = useApp();

  const [subTab, setSubTab] = useState<'tasks' | 'cache'>('tasks');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'running' | 'failed' | 'rejected'>('all');
  const [query, setQuery] = useState('');

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'success');
    } catch {
      toast('复制失败，请手动复制', 'error');
    }
  };

  const taskCounts = useMemo(() => {
    const c = { all: tasks.length, completed: 0, running: 0, failed: 0, rejected: 0 };
    for (const t of tasks) {
      if (t.status === 'completed') c.completed++;
      else if (t.status === 'running' || t.status === 'queued') c.running++;
      else if (t.status === 'failed') c.failed++;
      else if (t.status === 'rejected') c.rejected++;
    }
    return c;
  }, [tasks]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter === 'running') {
        if (t.status !== 'running' && t.status !== 'queued') return false;
      } else if (statusFilter !== 'all' && t.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (t.url || '').toLowerCase().includes(q) ||
        (t.clean_url || '').toLowerCase().includes(q) ||
        (t.platform || '').toLowerCase().includes(q) ||
        platformName(t.platform).toLowerCase().includes(q) ||
        String(t.group_id || '').includes(q) ||
        (t.message || '').toLowerCase().includes(q)
      );
    });
  }, [tasks, statusFilter, query, platformName]);

  const filteredCache = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cache.filter((c) => {
      if (!q) return true;
      return (
        (c.url || '').toLowerCase().includes(q) ||
        (c.clean_url || '').toLowerCase().includes(q) ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.platform || '').toLowerCase().includes(q) ||
        platformName(c.platform).toLowerCase().includes(q)
      );
    });
  }, [cache, query, platformName]);

  return (
    <section className="card">
      <div className="card-header">
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${subTab === 'tasks' ? 'active' : ''}`}
            onClick={() => setSubTab('tasks')}
          >
            解析任务记录 ({tasks.length})
          </button>
          <button
            type="button"
            className={`seg-btn ${subTab === 'cache' ? 'active' : ''}`}
            onClick={() => setSubTab('cache')}
          >
            媒体缓存管理 ({cache.length})
          </button>
        </div>

        <div className="row-gap-sm">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void clearCooldowns()}
            title="立即清空内存中已完成作品的防刷屏冷却状态"
          >
            <RotateCcw size={13} />
            清空会话冷却
          </button>
        </div>
      </div>

      {subTab === 'tasks' ? (
        <>
          <div className="row-between" style={{ marginBottom: 14 }}>
            <div className="segmented">
              {(
                [
                  ['all', `全部 (${taskCounts.all})`],
                  ['completed', `已完成 (${taskCounts.completed})`],
                  ['running', `处理中 (${taskCounts.running})`],
                  ['failed', `失败 (${taskCounts.failed})`],
                  ['rejected', `已拦截 (${taskCounts.rejected})`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`seg-btn ${statusFilter === val ? 'active' : ''}`}
                  onClick={() => setStatusFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div style={{ width: 290, maxWidth: '100%' }}>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索链接 / 平台 / 群号 / 错误原因…"
              />
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>平台</th>
                  <th>纯净直链</th>
                  <th>来源会话</th>
                  <th>状态</th>
                  <th>时间与耗时</th>
                  <th>详情信息</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty-state-box">
                        <strong>没有匹配的任务记录</strong>
                        <span className="text-xs">尝试切换状态筛选或清空搜索关键词</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredTasks.map((t) => {
                    const st = taskStatusInfo(t.status);
                    const elapsed = formatElapsed(t.created_at, t.updated_at);
                    const displayUrl = t.clean_url || t.url;
                    return (
                      <tr key={t.id}>
                        <td>
                          <span className="badge badge-neutral">{platformName(t.platform)}</span>
                        </td>
                        <td className="cell-url mono text-xs" title={`原始输入：${t.url}`}>
                          {displayUrl}
                        </td>
                        <td className="text-xs">
                          {t.group_id ? `群 ${t.group_id}` : t.user_id ? `私聊 ${t.user_id}` : '管理台测试'}
                        </td>
                        <td>
                          <span className={`badge ${st.cls}`}>{st.label}</span>
                        </td>
                        <td className="text-xs muted">
                          <div>{formatTime(t.updated_at || t.created_at)}</div>
                          {elapsed ? <div className="mono">耗时 {elapsed}</div> : null}
                        </td>
                        <td className="text-xs muted">{t.message || '-'}</td>
                        <td>
                          <div className="row-gap-sm">
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => void copyText(displayUrl)}
                            >
                              <Copy size={11} />
                              直链
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => replayInSandbox(t.url)}
                            >
                              <Play size={11} />
                              重放
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="row-between" style={{ marginBottom: 14 }}>
            <div style={{ width: 290, maxWidth: '100%' }}>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索缓存标题 / 链接 / 平台…"
              />
            </div>
            <div className="row-gap-sm">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void clearCache(false)}>
                清理已过期缓存
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (window.confirm('确定要清空所有本地媒体缓存与关联任务记录吗？')) {
                    void clearCache(true);
                  }
                }}
              >
                <Trash2 size={13} />
                清空全部缓存
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>平台</th>
                  <th>内容标题与纯净直链</th>
                  <th>类型</th>
                  <th>文件数</th>
                  <th>占用体积</th>
                  <th>有效期</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredCache.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty-state-box">
                        <strong>当前暂无本地缓存记录</strong>
                        <span className="text-xs">解析成功后的图片与无水印视频会实时在此展示占用与到期时间</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredCache.map((c) => {
                    const displayUrl = c.clean_url || c.url;
                    return (
                      <tr key={c.key}>
                        <td>
                          <span className="badge badge-neutral">{platformName(c.platform)}</span>
                        </td>
                        <td style={{ maxWidth: 270 }}>
                          <div className="truncate" title={c.title || displayUrl}>
                            <strong>{c.title || '(无标题)'}</strong>
                          </div>
                          <div className="cell-url mono text-xs muted" title={`缓存源：${c.url}`}>
                            {displayUrl}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-info">{typeName(c.type)}</span>
                        </td>
                        <td className="mono text-xs">{c.file_count} 个文件</td>
                        <td className="mono text-xs">{formatBytes(c.size || c.bytes)}</td>
                        <td className="text-xs muted">
                          <div>创建：{formatTime(c.created_at)}</div>
                          <div>过期：{formatTime(c.expires_at)}</div>
                        </td>
                        <td>
                          <div className="row-gap-sm">
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => void copyText(displayUrl)}
                            >
                              <Copy size={11} />
                              直链
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={() => replayInSandbox(displayUrl)}
                            >
                              重放
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              onClick={() => void deleteCacheItem(c.key)}
                            >
                              删除
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};
