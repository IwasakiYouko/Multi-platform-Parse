import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { apiRequest } from '../api/client';
import { InstantNumber, InstantSwitch, SaveBadge } from '../components/InstantControls';
import { QQPreview } from '../components/QQPreview';
import { VarToolbar } from '../components/VarToolbar';
import { useApp } from '../store/AppContext';
import type { TemplateRenderResponse } from '../types';
import { DEFAULT_TEMPLATE, SECRET_SENTINEL, TEMPLATE_PRESETS } from '../utils/constants';
import { platformBrand, typeName } from '../utils/format';

export const PlatformsPage: React.FC = () => {
  const {
    config,
    platforms,
    status,
    patchSection,
    patchPlatform,
    bulkPlatforms,
    getFieldState,
    setDrawerPlatformId,
    setRoute,
    toast,
  } = useApp();

  const [filter, setFilter] = useState<'all' | 'domestic' | 'overseas' | 'enabled' | 'custom_tpl' | 'has_cookie'>('all');
  const [query, setQuery] = useState('');
  const [tplDraft, setTplDraft] = useState(config?.media.message_template || DEFAULT_TEMPLATE);
  const [preview, setPreview] = useState<TemplateRenderResponse | null>(null);

  const tplRef = useRef<HTMLTextAreaElement>(null);
  const tplTimerRef = useRef<number | null>(null);
  const previewSeqRef = useRef(0);
  const tplDirtyRef = useRef(false);
  const tplEditSeqRef = useRef(0);
  const tplDraftRef = useRef(tplDraft);
  tplDraftRef.current = tplDraft;

  useEffect(() => {
    if (config && !tplDirtyRef.current) {
      setTplDraft(config.media.message_template || DEFAULT_TEMPLATE);
    }
  }, [config?.media.message_template]);

  useEffect(() => {
    if (!config) return;
    const seq = ++previewSeqRef.current;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiRequest<TemplateRenderResponse>('/api/template/render', {
          method: 'POST',
          body: {
            template: tplDraft,
          },
        });
        if (seq === previewSeqRef.current) setPreview(res);
      } catch {
        // ignore transient preview error
      }
    }, 140);
    return () => window.clearTimeout(timer);
  }, [
    tplDraft,
    config?.media.show_info,
    config?.media.show_cover,
    config?.media.clean_url,
    config?.media.xhs_keep_token,
    config?.media.forward_enabled,
    config?.media.summary_length,
    config?.media.max_tags,
    config?.media.auto_download,
  ]);

  useEffect(() => {
    return () => {
      if (tplTimerRef.current) window.clearTimeout(tplTimerRef.current);
    };
  }, []);

  const filteredPlatforms = useMemo(() => {
    if (!config) return [];
    const q = query.trim().toLowerCase();
    return platforms.filter((p) => {
      const pol = config.platforms[p.id];
      if (!pol) return false;
      if (filter === 'domestic' && pol.overseas) return false;
      if (filter === 'overseas' && !pol.overseas) return false;
      if (filter === 'enabled' && !pol.enabled) return false;
      if (filter === 'custom_tpl' && pol.template_mode !== 'custom' && pol.template_mode !== 'none') return false;
      if (filter === 'has_cookie' && !pol.cookie) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.domains.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [platforms, config, filter, query]);

  if (!config) return null;
  const media = config.media;

  const commitGlobalTemplate = async (val: string, editSeq?: number) => {
    if (tplTimerRef.current) {
      window.clearTimeout(tplTimerRef.current);
      tplTimerRef.current = null;
    }
    const seq = editSeq ?? tplEditSeqRef.current;
    if (!val.trim()) return;
    if (val === config.media.message_template) {
      if (seq === tplEditSeqRef.current) {
        tplDirtyRef.current = false;
      }
      return;
    }
    const res = await patchSection('media', { message_template: val }, 'media.message_template');
    if (res && seq === tplEditSeqRef.current) {
      tplDirtyRef.current = false;
    }
  };

  const handleGlobalTplChange = (val: string) => {
    tplDirtyRef.current = true;
    const seq = ++tplEditSeqRef.current;
    setTplDraft(val);
    if (tplTimerRef.current) window.clearTimeout(tplTimerRef.current);
    if (val.trim()) {
      tplTimerRef.current = window.setTimeout(() => void commitGlobalTemplate(val, seq), 650);
    }
  };

  const insertGlobalVar = (token: string) => {
    const el = tplRef.current;
    if (!el) {
      handleGlobalTplChange(tplDraft + token);
      return;
    }
    const start = el.selectionStart ?? tplDraft.length;
    const end = el.selectionEnd ?? tplDraft.length;
    const next = tplDraft.slice(0, start) + token + tplDraft.slice(end);
    handleGlobalTplChange(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const cookieAlertFor = (id: string) => (status?.cookie_alerts || []).find((a) => a.platform === id);

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h3>全局默认消息块模板与排版策略（实时生效）</h3>
            <p>所有未单独定制的平台均继承下方排版与清洗规则；任意开关点击即立即生效</p>
          </div>
          <div className="row-gap-sm">
            {TEMPLATE_PRESETS.map((pr) => (
              <button
                key={pr.name}
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => {
                  if (tplTimerRef.current) {
                    window.clearTimeout(tplTimerRef.current);
                    tplTimerRef.current = null;
                  }
                  tplDirtyRef.current = true;
                  const seq = ++tplEditSeqRef.current;
                  setTplDraft(pr.value);
                  void patchSection('media', { message_template: pr.value, show_info: true }, 'media.message_template').then(
                    (res) => {
                      if (res && seq === tplEditSeqRef.current) {
                        tplDirtyRef.current = false;
                      }
                    },
                  );
                }}
              >
                {pr.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2" style={{ marginBottom: 14 }}>
          <InstantSwitch
            label="输出文本信息块（消息 1）"
            description="全局默认附带标题 / 标签 / 正文 / 链接文本"
            checked={media.show_info}
            saveState={getFieldState('media.show_info')}
            onChange={(v) => patchSection('media', { show_info: v }, 'media.show_info')}
          />
          <InstantSwitch
            label="消息 1 附带高清无水印封面"
            description="优先拉取平台官方无水印封面或首图"
            checked={media.show_cover}
            saveState={getFieldState('media.show_cover')}
            onChange={(v) => patchSection('media', { show_cover: v }, 'media.show_cover')}
          />
          <InstantSwitch
            label="标准直链重构与零追踪参数净化"
            description="全平台 24 站点解包分享外壳并剥离追踪指纹"
            checked={media.clean_url}
            saveState={getFieldState('media.clean_url')}
            onChange={(v) => patchSection('media', { clean_url: v }, 'media.clean_url')}
          />
          <InstantSwitch
            label="消息 2 多媒体 / 长文自动合并转发"
            description="多图 / 多视频 / 实况图及超长截断文章自动收纳进聊天记录卡片"
            checked={media.forward_enabled}
            saveState={getFieldState('media.forward_enabled')}
            onChange={(v) => patchSection('media', { forward_enabled: v }, 'media.forward_enabled')}
          />
          <InstantSwitch
            label={
              <>
                小红书直链保留网页免登录令牌 (<code>xsec_token</code>)
              </>
            }
            description="默认关闭（100% 零参数 /explore/{id}）；开启后仅附加 xsec_token，仍强制剥离 xsec_source 等追踪项"
            checked={media.xhs_keep_token}
            saveState={getFieldState('media.xhs_keep_token')}
            onChange={(v) => patchSection('media', { xhs_keep_token: v }, 'media.xhs_keep_token')}
            fullSpan
          />
        </div>

        <div className="grid-2" style={{ marginBottom: 16 }}>
          <InstantNumber
            label="消息 1 正文摘要字数上限（0 表示不截断）"
            hint="超长原文自动通过消息 2 合并转发卡片分段输出全文"
            value={media.summary_length}
            min={0}
            max={4000}
            saveState={getFieldState('media.summary_length')}
            onCommit={(v) => patchSection('media', { summary_length: v }, 'media.summary_length')}
          />
          <InstantNumber
            label="最大展示话题标签数 {tags}（0 表示不限制）"
            value={media.max_tags}
            min={0}
            max={50}
            saveState={getFieldState('media.max_tags')}
            onCommit={(v) => patchSection('media', { max_tags: v }, 'media.max_tags')}
          />
        </div>

        <div className="grid-2">
          <div className="stack-sm">
            <VarToolbar onInsert={insertGlobalVar} />
            <div className="field">
              <div className="field-head">
                <span className="field-label">全局消息模板（停止输入 650ms 自动生效）</span>
                <SaveBadge state={getFieldState('media.message_template')} />
              </div>
              <textarea
                ref={tplRef}
                rows={5}
                value={tplDraft}
                onChange={(e) => handleGlobalTplChange(e.target.value)}
                onBlur={() => void commitGlobalTemplate(tplDraftRef.current)}
                placeholder="输入全局默认消息模板，每行一个变量或自定义文字"
              />
            </div>
          </div>

          <QQPreview
            headerTitle="全局模板 QQ NT 实时预览（Go 引擎单一事实源）"
            headerRight={media.show_info ? '文本块已开启' : '全局文本块已关闭'}
            renderedText={preview?.rendered ?? ''}
            showCover={preview?.show_cover ?? media.show_cover}
            groupReply={config.policy.group_reply}
            emptyHint="（已关闭全局文本信息输出）"
            message2Mode={preview?.message2_mode ?? (media.forward_enabled ? 'merged_forward' : 'sequential')}
            visualItems={preview?.visual_items ?? 4}
            platformLabel="小红书"
            authorLabel={preview?.sample_author || '科技速递君'}
            fullTextForward={preview?.full_text_forward}
            forwardChunks={preview?.forward_text_chunks ?? []}
          />
        </div>
      </section>

      <section className="card">
        <div className="card-header">
          <div>
            <h3>24 平台独立开关与专属策略</h3>
            <p>卡片右侧开关即点即生效；点击「配置策略」打开侧滑抽屉定制专属模板、封面策略或 Cookie</p>
          </div>
          <div className="row-gap-sm">
            <button type="button" className="btn btn-secondary btn-xs" onClick={() => void bulkPlatforms('enable_all')}>
              一键全部启用
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => void bulkPlatforms('reset_templates')}
            >
              全部恢复跟随全局模板
            </button>
          </div>
        </div>

        <div className="row-between" style={{ marginBottom: 14 }}>
          <div className="segmented">
            {(
              [
                ['all', `全部 (${platforms.length})`],
                ['domestic', '国内平台'],
                ['overseas', '海外平台'],
                ['enabled', '已启用'],
                ['custom_tpl', '已定制模板'],
                ['has_cookie', '已配 Cookie'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`seg-btn ${filter === val ? 'active' : ''}`}
                onClick={() => setFilter(val)}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ width: 260, maxWidth: '100%' }}>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索平台名称 / ID / 域名…"
            />
          </div>
        </div>

        {filteredPlatforms.length === 0 ? (
          <div className="empty-state-box">
            <strong>没有符合筛选条件的平台</strong>
            <span className="text-xs">可清空搜索词或切换上方分类</span>
          </div>
        ) : (
          <div className="platform-grid">
            {filteredPlatforms.map((p) => {
              const pol = config.platforms[p.id];
              const brand = platformBrand(p.id, p.name);
              const alert = cookieAlertFor(p.id);
              const hasCookie = pol.cookie === SECRET_SENTINEL || Boolean(pol.cookie);

              return (
                <div key={p.id} className={`platform-card ${pol.enabled ? '' : 'disabled-card'}`}>
                  <div className="platform-card-top">
                    <div className="platform-card-head">
                      <span className="platform-brand-badge" style={{ background: brand.bg }}>
                        {brand.label}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div className="platform-name truncate">{p.name}</div>
                        <div className="platform-id mono truncate">
                          {p.id} · {p.types.map(typeName).join(' / ')}
                        </div>
                      </div>
                    </div>
                    <label className="switch" title={`即时启用或停用 ${p.name}`}>
                      <input
                        type="checkbox"
                        checked={pol.enabled}
                        onChange={(e) =>
                          void patchPlatform(p.id, { enabled: e.target.checked }, `plat.${p.id}.enabled`)
                        }
                      />
                      <span className="switch-slider" />
                    </label>
                  </div>

                  <div className="platform-tags">
                    {pol.template_mode === 'custom' ? (
                      <span className="badge badge-info">专属消息模板</span>
                    ) : pol.template_mode === 'none' ? (
                      <span className="badge badge-warn">仅发送媒体</span>
                    ) : (
                      <span className="badge badge-neutral">跟随全局模板</span>
                    )}
                    {pol.overseas ? <span className="badge badge-info">海外分流</span> : null}
                    {alert ? (
                      <span className="badge badge-warn">⚠️ Cookie 失效</span>
                    ) : hasCookie ? (
                      <span className="badge badge-success">已配 Cookie</span>
                    ) : null}
                    {pol.cover_mode === 'off' ? (
                      <span className="badge badge-neutral">无封面</span>
                    ) : pol.cover_mode === 'on' ? (
                      <span className="badge badge-info">强制封面</span>
                    ) : null}
                    {pol.nsfw_blocked ? <span className="badge badge-danger">NSFW 拦截</span> : null}
                  </div>

                  <div className="platform-card-footer">
                    <span className="text-xs muted truncate mono">{p.domains.slice(0, 2).join(', ')}</span>
                    <div className="row-gap-sm">
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          setRoute('overview');
                          toast(`已跳转沙盒，请粘贴 ${p.name} 链接或分享口令`, 'info');
                        }}
                      >
                        沙盒
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => setDrawerPlatformId(p.id)}
                      >
                        <SlidersHorizontal size={11} />
                        配置策略
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
};
