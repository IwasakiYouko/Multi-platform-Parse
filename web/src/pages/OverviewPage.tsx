import React, { useRef } from 'react';
import { AlertTriangle, ArrowRight, Copy, Play, Send } from 'lucide-react';
import { QQPreview, UrlDiffInspector } from '../components/QQPreview';
import { VarToolbar } from '../components/VarToolbar';
import { useApp } from '../store/AppContext';
import {
  formatBytes,
  formatDuration,
  formatElapsed,
  formatShortDuration,
  formatTime,
  platformBrand,
  taskStatusInfo,
  typeName,
} from '../utils/format';

export const OverviewPage: React.FC = () => {
  const {
    status,
    config,
    platforms,
    tasks,
    setRoute,
    sandboxUrl,
    setSandboxUrl,
    sandboxTemplate,
    setSandboxTemplate,
    sandboxLoading,
    sandboxResult,
    runSandboxPreview,
    runSandboxEnqueue,
    platformName,
    toast,
  } = useApp();

  const tplRef = useRef<HTMLTextAreaElement>(null);

  if (!config) return null;

  const bots = status?.bots || [];
  const cookieAlerts = status?.cookie_alerts || [];
  const maxDisk = Math.max(1, Number(config.media.max_disk_bytes || 1));
  const usedPct = Math.min(100, Math.round((Number(status?.cache_bytes || 0) / maxDisk) * 100));
  const barTone = usedPct >= 90 ? 'danger' : usedPct >= 70 ? 'warn' : 'ok';
  const enabledPlatforms = Object.values(config.platforms || {}).filter((p) => p.enabled).length;

  const copyText = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'success');
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };

  const insertSandboxVar = (token: string) => {
    const el = tplRef.current;
    if (!el) {
      setSandboxTemplate(sandboxTemplate + token);
      return;
    }
    const start = el.selectionStart ?? sandboxTemplate.length;
    const end = el.selectionEnd ?? sandboxTemplate.length;
    const next = sandboxTemplate.slice(0, start) + token + sandboxTemplate.slice(end);
    setSandboxTemplate(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const recentTasks = tasks.slice(0, 6);

  return (
    <>
      {status?.cleanup_error ? (
        <div className="alert alert-warn">
          <AlertTriangle size={16} />
          <span>缓存清理提示：{status.cleanup_error}</span>
        </div>
      ) : null}

      {cookieAlerts.length > 0 ? (
        <div className="alert alert-warn">
          <AlertTriangle size={16} />
          <span>
            平台 Cookie 失效提醒：
            <strong>{cookieAlerts.map((a) => platformName(a.platform)).join('、')}</strong>{' '}
            的已存登录凭据疑似过期并已回退至游客通道，请前往「平台与消息模板」更新（更新后即时生效并自动失效旧缓存）。
          </span>
        </div>
      ) : null}

      <section className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">引擎运行时长</span>
          <div className="kpi-value">{formatDuration(status?.uptime_seconds)}</div>
          <div className="kpi-sub mono">
            {status?.listen || '-'} · 已启用 {enabledPlatforms}/{platforms.length} 平台
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">OneBot 机器人连接</span>
          <div className="kpi-value">{bots.length} 在线</div>
          <div className="kpi-sub truncate">
            {bots.length > 0 ? `账号：${bots.map((b) => b.self_id).join(', ')}` : '等待 NapCat / OneBot 客户端接入'}
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">活跃执行 / 队列等待</span>
          <div className="kpi-value">
            {status?.active_tasks || 0} / {status?.queue_size || 0}
          </div>
          <div className="kpi-sub">
            解析并发上限：{config.media.concurrency} · 转码并发：{config.media.transcode_concurrency}
          </div>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">本地媒体缓存占用</span>
          <div className="kpi-value">{formatBytes(status?.cache_bytes)}</div>
          <div className="progress-track">
            <div className={`progress-fill ${barTone}`} style={{ width: `${usedPct}%` }} />
          </div>
          <div className="kpi-sub">
            {status?.cache_entries || 0} 条缓存 · 配额 {formatBytes(maxDisk)} ({usedPct}%)
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>在线解析、直链净化与双消息预览沙盒</h3>
            <p>粘贴带文案的分享口令（小红书 / 小黑盒 / 抖音 / B站等）或链接，使用当前实时生效配置直接校验直链净化与 QQ NT 仿真输出</p>
          </div>
        </div>

        <div className="stack-md">
          <div className="input-group">
            <input
              id="sandbox-url-input"
              type="text"
              value={sandboxUrl}
              onChange={(e) => setSandboxUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runSandboxPreview();
              }}
              placeholder="粘贴任意支持平台的链接或分享口令，例如小红书 / 小黑盒 / 抖音 / B站分享文本…"
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={sandboxLoading}
              onClick={() => void runSandboxPreview()}
            >
              <Play size={14} />
              {sandboxLoading ? '解析中…' : '预览消息与直链'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={sandboxLoading}
              onClick={() => void runSandboxEnqueue()}
              title="提交至后台完整下载、转码并写入本地缓存"
            >
              <Send size={14} />
              入队缓存测试
            </button>
          </div>

          <details open={Boolean(sandboxTemplate)}>
            <summary className="text-xs muted" style={{ cursor: 'pointer', userSelect: 'none' }}>
              可选：输入临时模板覆盖测试（留空则自动使用该平台当前实时生效的模板）
            </summary>
            <div className="stack-sm" style={{ marginTop: 10 }}>
              <VarToolbar onInsert={insertSandboxVar} />
              <textarea
                ref={tplRef}
                rows={3}
                value={sandboxTemplate}
                onChange={(e) => setSandboxTemplate(e.target.value)}
                placeholder="留空按平台当前生效模板渲染，或在此临时输入如 {title}\n{url}"
              />
            </div>
          </details>
        </div>

        {sandboxResult ? (
          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="card-subtle stack-sm">
              <div className="row-between">
                <div className="row-gap-sm">
                  {(() => {
                    const b = platformBrand(sandboxResult.result.platform, platformName(sandboxResult.result.platform));
                    return (
                      <span className="platform-brand-badge" style={{ background: b.bg }}>
                        {b.label}
                      </span>
                    );
                  })()}
                  <strong>结构化解析诊断</strong>
                </div>
                <div className="row-gap-sm">
                  <span className="badge badge-info">{platformName(sandboxResult.result.platform)}</span>
                  <span className="badge badge-neutral">
                    {typeName(sandboxResult.result.type)} · {sandboxResult.media_count} 项媒体
                    {(() => {
                      const d = (sandboxResult.result.media || []).find((m) => (m.duration || 0) > 0)?.duration;
                      return d ? ` · ${formatShortDuration(d)}` : '';
                    })()}
                  </span>
                </div>
              </div>

              <div className="stack-xs text-sm">
                <div>
                  <span className="muted">标题：</span>
                  {sandboxResult.result.title || '(无)'}
                </div>
                <div>
                  <span className="muted">作者：</span>
                  {sandboxResult.result.author || '(无)'}
                </div>
                <div>
                  <span className="muted">标签：</span>
                  {sandboxResult.result.tags?.length ? sandboxResult.result.tags.map((t) => `#${t}`).join(' ') : '(无)'}
                </div>
                <div>
                  <span className="muted">生效模板：</span>
                  <code className="mono text-xs">{sandboxResult.effective_template || '(不输出文本)'}</code>
                </div>
                {sandboxResult.result.cookie_expired ? (
                  <div className="text-xs" style={{ color: 'var(--warn)' }}>
                    ⚠️ 检测到当前配置的平台 Cookie 已失效，本次已自动回退游客通道
                  </div>
                ) : null}
              </div>

              <UrlDiffInspector
                diff={sandboxResult.url_diff}
                cleanUrlEnabled={config.media.clean_url}
                onCopy={(t) => void copyText(t)}
              />

              {sandboxResult.result.media && sandboxResult.result.media.length > 0 ? (
                <div>
                  <span className="text-xs muted">提取媒体流明细：</span>
                  <div className="media-stream-list">
                    {sandboxResult.result.media.slice(0, 12).map((m, idx) => {
                      const dim = m.width && m.height ? ` · ${m.width}×${m.height}` : '';
                      const dur = m.duration ? ` · ${formatShortDuration(m.duration)}` : '';
                      const backups =
                        (m.backup_urls && m.backup_urls.length) || (m.audio_backup_urls && m.audio_backup_urls.length)
                          ? ' · 含容灾源'
                          : '';
                      return (
                        <span key={idx} className="media-stream-pill">
                          #{idx + 1} {typeName(m.kind)}
                          {dim}
                          {dur}
                          {backups}
                        </span>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>

            <QQPreview
              headerTitle="QQ NT / OneBot 双消息投递仿真"
              headerRight={sandboxResult.show_cover ? '消息 1 含直出封面' : '无封面图'}
              renderedText={sandboxResult.rendered}
              showCover={sandboxResult.show_cover}
              groupReply={config.policy.group_reply}
              emptyHint="（当前模板模式下仅发送媒体，不输出文本块）"
              message2Mode={sandboxResult.message2_mode}
              visualItems={sandboxResult.visual_items}
              platformLabel={platformName(sandboxResult.result.platform)}
              authorLabel={sandboxResult.result.author || ''}
              fullTextForward={sandboxResult.full_text_forward}
              forwardChunks={sandboxResult.forward_text_chunks ?? []}
              mediaList={sandboxResult.result.media}
            />
          </div>
        ) : null}
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="card-header">
            <div>
              <h3>OneBot v11 反向 WebSocket 接入信息</h3>
              <p>在 NapCat / LLOneBot / Lagrange 中配置反向 WebSocket 地址与 Bearer Token</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRoute('onebot')}>
              前往配置 <ArrowRight size={13} />
            </button>
          </div>
          <div className="stack-sm">
            <div className="input-group">
              <input type="text" className="mono" readOnly value={status?.onebot_ws_url || ''} />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void copyText(status?.onebot_ws_url || '')}
              >
                <Copy size={13} />
                复制 WS 地址
              </button>
            </div>
            <p className="field-hint">
              数据目录：<code className="mono">{status?.data_dir || './data'}</code> · 缓存目录：
              <code className="mono">{status?.cache_dir || './media'}</code>
            </p>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h3>最近解析任务动态（SSE 实时增量）</h3>
              <p>实时展示最近触发的 6 条任务状态与净化直链</p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRoute('tasks')}>
              查看全部 <ArrowRight size={13} />
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>平台</th>
                  <th>纯净直链</th>
                  <th>状态</th>
                  <th>更新时间</th>
                  <th>备注</th>
                </tr>
              </thead>
              <tbody>
                {recentTasks.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty-state-box">
                        <strong>暂无近期解析任务</strong>
                        <span className="text-xs">在上方沙盒粘贴任意链接或等待群聊消息触发</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  recentTasks.map((t) => {
                    const stInfo = taskStatusInfo(t.status);
                    const elapsed = formatElapsed(t.created_at, t.updated_at);
                    const displayUrl = t.clean_url || t.url;
                    return (
                      <tr key={t.id}>
                        <td>
                          <span className="badge badge-neutral">{platformName(t.platform)}</span>
                        </td>
                        <td className="cell-url mono text-xs" title={t.url}>
                          {displayUrl}
                        </td>
                        <td>
                          <span className={`badge ${stInfo.cls}`}>{stInfo.label}</span>
                        </td>
                        <td className="text-xs muted">
                          {formatTime(t.updated_at || t.created_at)}
                          {elapsed ? <span className="mono"> ({elapsed})</span> : null}
                        </td>
                        <td className="text-xs muted">{t.message || '-'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
};
