import React from 'react';
import { Copy } from 'lucide-react';
import type { PreviewMediaItem, URLDiffSummary } from '../types';
import { formatShortDuration } from '../utils/format';

function renderHighlightedText(text: string): React.ReactNode {
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <span key={idx} className="qq-link">
        {part}
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

const QQRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="qq-chat-row">
    <div className="qq-avatar">MP</div>
    <div className="qq-msg-col">
      <div className="qq-sender-line">
        <span className="qq-bot-tag">BOT</span>
        <span>MultiParse 解析助手</span>
      </div>
      {children}
    </div>
  </div>
);

interface QQPreviewProps {
  headerTitle: string;
  headerRight: string;
  renderedText: string;
  showCover: boolean;
  groupReply: boolean;
  emptyHint?: string;
  message2Mode: 'none' | 'direct_video' | 'merged_forward' | 'text_forward' | 'sequential';
  visualItems: number;
  platformLabel: string;
  authorLabel?: string;
  fullTextForward?: boolean;
  forwardChunks?: string[] | null;
  mediaList?: PreviewMediaItem[];
}

export const QQPreview: React.FC<QQPreviewProps> = ({
  headerTitle,
  headerRight,
  renderedText,
  showCover,
  groupReply,
  emptyHint = '（已关闭文本输出，仅发媒体）',
  message2Mode,
  visualItems,
  platformLabel,
  authorLabel = '',
  fullTextForward = false,
  forwardChunks = [],
  mediaList = [],
}) => {
  const safeChunks = Array.isArray(forwardChunks) ? forwardChunks : [];
  const safeMediaList = Array.isArray(mediaList) ? mediaList : [];
  const sender = authorLabel ? `${platformLabel} · ${authorLabel}` : platformLabel;

  const renderMessage2 = () => {
    if (message2Mode === 'none') {
      return (
        <div className="text-xs muted" style={{ marginTop: 8, paddingLeft: 42 }}>
          消息 2：无（单图或精炼短文仅发送消息 1，零冗余刷屏）
        </div>
      );
    }
    if (message2Mode === 'direct_video') {
      return (
        <>
          <QQRow>
            <div className="chat-bubble">
              <div className="chat-msg-tag">消息 2 · 单视频直发</div>
              🎬 [高清无水印直出视频 · 群内点击直接播放]
            </div>
          </QQRow>
          {fullTextForward && safeChunks.length > 0 ? renderForwardCard('消息 2 · 长文合并转发阅读卡', safeChunks, []) : null}
        </>
      );
    }
    if (message2Mode === 'text_forward') {
      const chunks =
        safeChunks.length > 0
          ? safeChunks
          : ['[完整长文第 1 节：保留原始段落排版]', '[完整长文第 2 节：零折叠完整阅读]'];
      return renderForwardCard('消息 2 · 长文合并转发阅读卡', chunks, []);
    }
    if (message2Mode === 'merged_forward') {
      return renderForwardCard('消息 2 · 合并转发卡片', safeChunks, safeMediaList, Math.max(1, visualItems || 2));
    }
    return (
      <QQRow>
        <div className="chat-bubble">
          <div className="chat-msg-tag">消息 2 · 逐条发送</div>
          🎞️ [依次发送 {visualItems || 2} 项无水印媒体]
        </div>
      </QQRow>
    );
  };

  const renderForwardCard = (
    tag: string,
    chunks: string[],
    items: PreviewMediaItem[],
    fallbackMediaCount = 0,
  ) => {
    const normalizedChunks = Array.isArray(chunks) ? chunks : [];
    const expandedMediaNodes: Array<{ key: string; label: string }> = [];
    items.forEach((m, idx) => {
      const dim = m.width && m.height ? ` · ${m.width}×${m.height}` : '';
      const dur = m.duration ? ` · ${formatShortDuration(m.duration)}` : '';
      if (m.kind === 'livephoto') {
        expandedMediaNodes.push({
          key: `m-${idx}-img`,
          label: `📸 实况图 #${idx + 1} 静态高清原图${dim}`,
        });
        expandedMediaNodes.push({
          key: `m-${idx}-vid`,
          label: `🎞️ 实况图 #${idx + 1} 动态实况短片${dur}`,
        });
      } else {
        expandedMediaNodes.push({
          key: `m-${idx}`,
          label: `${m.kind === 'video' ? '🎬 无水印视频' : '🖼️ 无水印原图'} #${idx + 1}${dim}${dur}`,
        });
      }
    });
    const textNodeCount = normalizedChunks.length > 0 ? normalizedChunks.length : fullTextForward ? 1 : 0;
    const mediaCount = expandedMediaNodes.length > 0 ? expandedMediaNodes.length : fallbackMediaCount;
    const totalNodes = textNodeCount + mediaCount;
    const samplePlaceholders =
      expandedMediaNodes.length === 0 && mediaCount > 0
        ? Array.from({ length: Math.min(mediaCount, 6) }, (_, i) => i + 1)
        : [];

    return (
      <QQRow>
        <div className="chat-bubble chat-bubble-forward">
          <div className="chat-msg-tag">{tag}</div>
          <div className="forward-title">聊天记录</div>
          {textNodeCount > 0 ? (
            <div className="forward-line">
              {sender}: [完整未截断原文 · 共 {textNodeCount} 节]
            </div>
          ) : null}
          {mediaCount > 0 ? (
            <div className="forward-line">
              {sender}: [共 {mediaCount} 项无水印原图/视频整合收纳]
            </div>
          ) : null}
          <div className="forward-footer">查看 {totalNodes} 条转发消息</div>
          <details className="forward-expand-details">
            <summary>展开查看内部转发节点明细 ({totalNodes} 条) ▾</summary>
            <div className="forward-node-list">
              {normalizedChunks.map((chunk, i) => (
                <div key={`t-${i}`} className="forward-node-item">
                  <strong>
                    文本节点 #{i + 1} ({sender})：
                  </strong>
                  {'\n'}
                  {renderHighlightedText(chunk)}
                </div>
              ))}
              {expandedMediaNodes.map((node, i) => (
                <div key={node.key} className="forward-node-item">
                  <strong>
                    媒体节点 #{i + 1} ({sender})：
                  </strong>{' '}
                  {node.label}
                </div>
              ))}
              {samplePlaceholders.map((idx) => (
                <div key={`p-${idx}`} className="forward-node-item">
                  <strong>媒体节点 #{idx} ({sender})：</strong> 🖼️ [平台直出无水印原图 #{idx}]
                </div>
              ))}
            </div>
          </details>
        </div>
      </QQRow>
    );
  };

  return (
    <div className="chat-preview-box">
      <div className="chat-preview-header">
        <span>{headerTitle}</span>
        <span>{headerRight}</span>
      </div>
      <QQRow>
        <div className="chat-bubble">
          <div className="chat-msg-tag">消息 1 · 作品导览名片</div>
          {groupReply ? <div className="chat-reply-quote">回复 群成员的消息</div> : null}
          {showCover ? (
            <>
              <div className="chat-cover-mock">🖼️ [高清无水印直出封面图]</div>
              {'\n'}
            </>
          ) : null}
          {renderedText ? renderHighlightedText(renderedText) : <span className="muted">{emptyHint}</span>}
        </div>
      </QQRow>
      {renderMessage2()}
    </div>
  );
};

export const UrlDiffInspector: React.FC<{
  diff?: URLDiffSummary;
  cleanUrlEnabled?: boolean;
  onCopy: (text: string) => void;
}> = ({ diff, cleanUrlEnabled = true, onCopy }) => {
  if (!diff || !diff.clean) return null;
  const hasStripped = Boolean(diff.stripped_params && diff.stripped_params.length > 0);
  const showTrackingFreeLabels = cleanUrlEnabled || diff.changed || hasStripped;
  return (
    <div className="url-diff-box">
      <div className="row-between">
        <span className="text-xs muted">
          <strong>{showTrackingFreeLabels ? '链接净化前后对比（后端引擎实时输出）' : '最终展示链接（已关闭追踪参数净化）'}</strong>
        </span>
        <button type="button" className="btn btn-secondary btn-xs" onClick={() => onCopy(diff.clean)}>
          <Copy size={12} />
          {showTrackingFreeLabels ? '复制纯净直链' : '复制展示链接'}
        </button>
      </div>
      {diff.changed ? (
        <div className="url-diff-row">
          <span className="url-diff-label before">原始链接</span>
          <span className="mono text-xs muted truncate" title={diff.original}>
            {diff.original}
          </span>
        </div>
      ) : null}
      <div className="url-diff-row">
        <span className="url-diff-label after">{showTrackingFreeLabels ? '纯净直链' : '展示链接'}</span>
        <span className="mono text-xs truncate" title={diff.clean}>
          <strong>{diff.clean}</strong>
        </span>
      </div>
      {hasStripped ? (
        <div className="row-gap-sm">
          {diff.stripped_params.map((chip) => (
            <span key={chip} className="stripped-chip">
              {chip}
            </span>
          ))}
        </div>
      ) : showTrackingFreeLabels ? (
        <span className="text-xs muted">✓ 已为最简零追踪标准直链</span>
      ) : (
        <span className="text-xs muted">当前已关闭 URL 净化，展示链接未剥离原始参数</span>
      )}
    </div>
  );
};
