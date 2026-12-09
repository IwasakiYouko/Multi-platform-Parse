import React, { useEffect, useRef, useState } from 'react';
import { Lock, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useApp } from '../store/AppContext';
import type { TemplateRenderResponse } from '../types';
import { DEFAULT_TEMPLATE, SECRET_SENTINEL, TEMPLATE_PRESETS } from '../utils/constants';
import { InstantSwitch, InstantText, SaveBadge } from './InstantControls';
import { QQPreview } from './QQPreview';
import { VarToolbar } from './VarToolbar';

export const PlatformDrawer: React.FC = () => {
  const {
    drawerPlatformId,
    setDrawerPlatformId,
    platforms,
    config,
    status,
    elevated,
    patchPlatform,
    getFieldState,
  } = useApp();

  const meta = platforms.find((p) => p.id === drawerPlatformId);
  const pol = config && drawerPlatformId ? config.platforms[drawerPlatformId] : undefined;

  const [tplDraft, setTplDraft] = useState('');
  const [cookieDraft, setCookieDraft] = useState('');
  const [previewState, setPreviewState] = useState<{
    platformId: string;
    data: TemplateRenderResponse | null;
    loading: boolean;
    failed: boolean;
  }>({ platformId: '', data: null, loading: false, failed: false });
  const tplRef = useRef<HTMLTextAreaElement>(null);
  const tplTimerRef = useRef<number | null>(null);
  const previewSeqRef = useRef(0);
  const drawerPlatformRef = useRef(drawerPlatformId);
  const cookieDraftVersionRef = useRef(0);
  const tplDirtyRef = useRef(false);
  const tplEditSeqRef = useRef(0);

  drawerPlatformRef.current = drawerPlatformId;

  // Reset both drafts & invalidate pending cookie/preview associations when switching platforms or closing.
  useEffect(() => {
    cookieDraftVersionRef.current += 1;
    tplDirtyRef.current = false;
    tplEditSeqRef.current += 1;
    if (tplTimerRef.current) {
      window.clearTimeout(tplTimerRef.current);
      tplTimerRef.current = null;
    }
    const curPol = config && drawerPlatformId ? config.platforms[drawerPlatformId] : undefined;
    setTplDraft(curPol?.message_template || '');
    setCookieDraft(curPol?.cookie || '');
    setPreviewState({ platformId: drawerPlatformId, data: null, loading: Boolean(drawerPlatformId), failed: false });
  }, [drawerPlatformId]);

  // Independently sync saved template when it changes on the server without overwriting newer local edits.
  useEffect(() => {
    if (!drawerPlatformId || !pol || tplDirtyRef.current) return;
    setTplDraft(pol.message_template || '');
  }, [pol?.message_template]);

  // Independently sync saved cookie when pol.cookie itself changes (never when template saves).
  useEffect(() => {
    if (!drawerPlatformId || !pol) return;
    cookieDraftVersionRef.current += 1;
    setCookieDraft(pol.cookie || '');
  }, [pol?.cookie]);

  // Fetch single-source-of-truth preview from Go backend whenever template/cover/global flags change.
  useEffect(() => {
    if (!drawerPlatformId || !pol || !config) return;
    const targetPlat = drawerPlatformId;
    const seq = ++previewSeqRef.current;
    setPreviewState((prev) =>
      prev.platformId === targetPlat
        ? { ...prev, loading: true, failed: false }
        : { platformId: targetPlat, data: null, loading: true, failed: false },
    );
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<TemplateRenderResponse>('/api/template/render', {
          method: 'POST',
          body: {
            platform: targetPlat,
            template_mode: pol.template_mode,
            template: pol.template_mode === 'custom' ? tplDraft : '',
            cover_mode: pol.cover_mode,
          },
        });
        if (seq === previewSeqRef.current && drawerPlatformRef.current === targetPlat) {
          setPreviewState({ platformId: targetPlat, data: res, loading: false, failed: false });
        }
      } catch {
        if (seq === previewSeqRef.current && drawerPlatformRef.current === targetPlat) {
          setPreviewState((prev) =>
            prev.platformId === targetPlat
              ? { ...prev, loading: false, failed: true }
              : { platformId: targetPlat, data: null, loading: false, failed: true },
          );
        }
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [
    drawerPlatformId,
    pol?.template_mode,
    pol?.cover_mode,
    tplDraft,
    config?.media.auto_download,
    config?.media.show_cover,
    config?.media.show_info,
    config?.media.clean_url,
    config?.media.xhs_keep_token,
    config?.media.forward_enabled,
    config?.media.summary_length,
    config?.media.max_tags,
    config?.media.message_template,
  ]);

  useEffect(() => {
    return () => {
      if (tplTimerRef.current) window.clearTimeout(tplTimerRef.current);
    };
  }, []);

  if (!drawerPlatformId || !meta || !pol || !config) return null;

  const cookieAlert = (status?.cookie_alerts || []).find((a) => a.platform === drawerPlatformId);
  const hasSavedCookie = pol.cookie === SECRET_SENTINEL;
  const cookieDirty = cookieDraft !== (pol.cookie || '');

  const commitTemplate = async (nextVal: string, editSeq?: number) => {
    if (tplTimerRef.current) {
      window.clearTimeout(tplTimerRef.current);
      tplTimerRef.current = null;
    }
    if (pol.template_mode === 'custom' && !nextVal.trim()) return;
    if (nextVal === (pol.message_template || '')) {
      if (editSeq === undefined || editSeq === tplEditSeqRef.current) {
        tplDirtyRef.current = false;
      }
      return;
    }
    const targetPlat = drawerPlatformId;
    const seq = editSeq ?? tplEditSeqRef.current;
    const res = await patchPlatform(targetPlat, { message_template: nextVal }, `plat.${targetPlat}.tpl`);
    if (res && drawerPlatformRef.current === targetPlat && tplEditSeqRef.current === seq) {
      tplDirtyRef.current = false;
    }
  };

  const handleTplChange = (nextVal: string) => {
    tplDirtyRef.current = true;
    const seq = ++tplEditSeqRef.current;
    setTplDraft(nextVal);
    if (tplTimerRef.current) window.clearTimeout(tplTimerRef.current);
    if (nextVal.trim()) {
      tplTimerRef.current = window.setTimeout(() => void commitTemplate(nextVal, seq), 650);
    }
  };

  const insertToken = (token: string) => {
    const el = tplRef.current;
    if (!el) {
      handleTplChange(tplDraft + token);
      return;
    }
    const start = el.selectionStart ?? tplDraft.length;
    const end = el.selectionEnd ?? tplDraft.length;
    const next = tplDraft.slice(0, start) + token + tplDraft.slice(end);
    handleTplChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSwitchTplMode = (mode: 'inherit' | 'custom' | 'none') => {
    if (mode === 'custom' && !tplDraft.trim()) {
      const initial = config.media.message_template || DEFAULT_TEMPLATE;
      setTplDraft(initial);
      void patchPlatform(
        drawerPlatformId,
        { template_mode: mode, message_template: initial },
        `plat.${drawerPlatformId}.mode`,
      );
      return;
    }
    void patchPlatform(drawerPlatformId, { template_mode: mode }, `plat.${drawerPlatformId}.mode`);
  };

  const handleApplyCookie = async () => {
    const targetPlat = drawerPlatformId;
    const submittedVersion = cookieDraftVersionRef.current;
    const submittedVal = cookieDraft;
    const res = await patchPlatform(targetPlat, { cookie: submittedVal }, `plat.${targetPlat}.cookie`);
    if (res && drawerPlatformRef.current === targetPlat && cookieDraftVersionRef.current === submittedVersion) {
      setCookieDraft(res.config.platforms[targetPlat]?.cookie || '');
    }
  };

  const handleClearCookie = async () => {
    const targetPlat = drawerPlatformId;
    const submittedVersion = cookieDraftVersionRef.current;
    const res = await patchPlatform(targetPlat, { cookie: '' }, `plat.${targetPlat}.cookie`);
    if (res && drawerPlatformRef.current === targetPlat && cookieDraftVersionRef.current === submittedVersion) {
      setCookieDraft('');
    }
  };

  const currentPreview = previewState.platformId === drawerPlatformId ? previewState.data : null;

  return (
    <>
      <div className="overlay-backdrop" onClick={() => setDrawerPlatformId('')} />
      <aside className="drawer" aria-label={`${meta.name} 详细配置`}>
        <div className="drawer-header">
          <div>
            <h3>
              {meta.name} ({meta.id})
            </h3>
            <p className="muted mono text-xs">{meta.domains.join(' · ')}</p>
          </div>
          <button type="button" className="icon-btn" onClick={() => setDrawerPlatformId('')} aria-label="关闭抽屉">
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          <div className="grid-2">
            <InstantSwitch
              label="启用该平台解析"
              description="关闭后即时停止解析该平台并中止进行中任务"
              checked={pol.enabled}
              saveState={getFieldState(`plat.${drawerPlatformId}.enabled`)}
              onChange={(v) => patchPlatform(drawerPlatformId, { enabled: v }, `plat.${drawerPlatformId}.enabled`)}
            />
            <InstantSwitch
              label="归属海外分流"
              description="代理模式为「仅海外」时走代理"
              checked={pol.overseas}
              saveState={getFieldState(`plat.${drawerPlatformId}.overseas`)}
              onChange={(v) => patchPlatform(drawerPlatformId, { overseas: v }, `plat.${drawerPlatformId}.overseas`)}
            />
            <InstantSwitch
              label="NSFW 风险拦截"
              description="开启后即时拒绝解析此平台内容"
              checked={pol.nsfw_blocked}
              saveState={getFieldState(`plat.${drawerPlatformId}.nsfw`)}
              onChange={(v) => patchPlatform(drawerPlatformId, { nsfw_blocked: v }, `plat.${drawerPlatformId}.nsfw`)}
            />
            <InstantSwitch
              label="拒绝时保持静默"
              description="平台停用或拦截时不向群内发送提示"
              checked={pol.silent}
              saveState={getFieldState(`plat.${drawerPlatformId}.silent`)}
              onChange={(v) => patchPlatform(drawerPlatformId, { silent: v }, `plat.${drawerPlatformId}.silent`)}
            />
          </div>

          <div className="field">
            <div className="field-head">
              <span className="field-label">视频封面图策略</span>
              <SaveBadge state={getFieldState(`plat.${drawerPlatformId}.cover`)} />
            </div>
            <div className="segmented">
              {(
                [
                  ['inherit', `跟随全局 (${config.media.show_cover ? '开启' : '关闭'})`],
                  ['on', '始终发送封面'],
                  ['off', '不发封面图'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn ${pol.cover_mode === mode ? 'active' : ''}`}
                  onClick={() => void patchPlatform(drawerPlatformId, { cover_mode: mode }, `plat.${drawerPlatformId}.cover`)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="row-between">
              <div className="row-gap-sm">
                <span className="field-label">消息块输出模式</span>
                <SaveBadge state={getFieldState(`plat.${drawerPlatformId}.mode`)} />
              </div>
              {pol.template_mode === 'custom' ? (
                <div className="row-gap-sm">
                  {TEMPLATE_PRESETS.map((pr) => (
                    <button
                      key={pr.name}
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={() => {
                        setTplDraft(pr.value);
                        void patchPlatform(
                          drawerPlatformId,
                          { template_mode: 'custom', message_template: pr.value },
                          `plat.${drawerPlatformId}.tpl`,
                        );
                      }}
                    >
                      {pr.name}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="segmented">
              {(
                [
                  ['inherit', '跟随全局模板'],
                  ['custom', '自定义专属模板'],
                  ['none', '仅发媒体（无文本）'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`seg-btn ${pol.template_mode === mode ? 'active' : ''}`}
                  onClick={() => handleSwitchTplMode(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {pol.template_mode === 'custom' ? (
            <div className="stack-sm">
              <VarToolbar onInsert={insertToken} />
              <div className="field">
                <div className="field-head">
                  <span className="field-label">专属模板内容（输入停顿自动生效）</span>
                  <SaveBadge state={getFieldState(`plat.${drawerPlatformId}.tpl`)} />
                </div>
                <textarea
                  ref={tplRef}
                  rows={5}
                  value={tplDraft}
                  className={!tplDraft.trim() ? 'invalid' : undefined}
                  onChange={(e) => handleTplChange(e.target.value)}
                  onBlur={() => commitTemplate(tplDraft)}
                  placeholder="例如只填 {title} 即可仅输出标题；支持任意穿插自定义文字与换行"
                />
                {!tplDraft.trim() ? (
                  <span className="field-error-text">自定义模式下模板内容不能为空，点击上方变量胶囊即可插入。</span>
                ) : null}
              </div>
            </div>
          ) : null}

          {currentPreview ? (
            <QQPreview
              headerTitle={`${meta.name} QQ NT 双消息投递实时预览（Go 引擎渲染）`}
              headerRight={
                pol.template_mode === 'inherit'
                  ? '继承全局'
                  : pol.template_mode === 'custom'
                    ? '专属定制'
                    : '无文本模式'
              }
              renderedText={currentPreview.rendered ?? ''}
              showCover={currentPreview.show_cover ?? false}
              groupReply={config.policy.group_reply}
              emptyHint="（仅发送图片/视频媒体，不附带文本消息块）"
              message2Mode={currentPreview.message2_mode ?? 'none'}
              visualItems={currentPreview.visual_items ?? 0}
              platformLabel={meta.name}
              authorLabel={currentPreview.sample_author || '示例创作者'}
              fullTextForward={currentPreview.full_text_forward}
              forwardChunks={currentPreview.forward_text_chunks ?? []}
            />
          ) : (
            <div className="chat-preview-box">
              <div className="chat-preview-header">
                <span>{meta.name} QQ NT 双消息投递实时预览（Go 引擎渲染）</span>
                <span>{previewState.failed ? '预览暂不可用' : '渲染中…'}</span>
              </div>
              <div className="muted text-xs" style={{ padding: '16px 12px' }}>
                {previewState.failed ? '无法获取该平台实时渲染结果，请稍后重试。' : `正在加载 ${meta.name} 的实时渲染预览…`}
              </div>
            </div>
          )}

          <InstantText
            label="自定义拒绝提示词（可选）"
            value={pol.reject_text || ''}
            placeholder="留空使用全局拒绝文案，支持 {platform} 与 {reason}"
            saveState={getFieldState(`plat.${drawerPlatformId}.reject`)}
            onCommit={(v) => patchPlatform(drawerPlatformId, { reject_text: v }, `plat.${drawerPlatformId}.reject`)}
          />

          <div className="field card-subtle stack-sm">
            <div className="row-between">
              <div className="row-gap-sm">
                <Lock size={14} color="var(--warn)" />
                <span className="field-label">平台登录 Cookie（AES-GCM 加密 · 改后自动失效旧缓存）</span>
                <SaveBadge state={getFieldState(`plat.${drawerPlatformId}.cookie`)} />
              </div>
              {cookieAlert ? (
                <span className="badge badge-warn">⚠️ Cookie 疑似失效</span>
              ) : hasSavedCookie ? (
                <span className="badge badge-success">已加密保存</span>
              ) : (
                <span className="badge badge-neutral">未配置</span>
              )}
            </div>
            <textarea
              rows={3}
              className="mono text-xs"
              value={cookieDraft}
              onChange={(e) => {
                cookieDraftVersionRef.current += 1;
                setCookieDraft(e.target.value);
              }}
              placeholder="粘贴 Header 或 Netscape 格式 Cookie；保存后立即生效并自动清理该平台旧缓存"
            />
            <div className="row-between">
              <span className="field-hint">
                {elevated ? '安全解锁态已激活，点击「应用 Cookie」免密码即时生效。' : '修改 Cookie 属于敏感项，提交时将触发一次 10 分钟安全解锁。'}
              </span>
              <div className="row-gap-sm">
                {hasSavedCookie || cookieDraft ? (
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => void handleClearCookie()}>
                    <Trash2 size={12} />
                    清空
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary btn-xs"
                  disabled={!cookieDirty}
                  onClick={() => void handleApplyCookie()}
                >
                  应用 Cookie 并失效旧缓存
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="drawer-footer">
          <span className="muted text-xs">所有非凭据开关与模板修改均已自动即时生效</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDrawerPlatformId('')}>
            完成
          </button>
        </div>
      </aside>
    </>
  );
};
