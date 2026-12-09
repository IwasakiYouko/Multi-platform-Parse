import React, { useEffect, useState } from 'react';
import { Activity, Lock } from 'lucide-react';
import { ApiError, apiRequest } from '../api/client';
import { InstantNumber, InstantSelect, InstantSwitch, SaveBadge } from '../components/InstantControls';
import { useApp } from '../store/AppContext';
import { formatBytes } from '../utils/format';

export const MediaProxyPage: React.FC = () => {
  const {
    config,
    platforms,
    elevated,
    patchSection,
    requestSudoUnlock,
    getFieldState,
    platformName,
    toast,
  } = useApp();

  const [proxyUrlDraft, setProxyUrlDraft] = useState(config?.proxy.url || '');
  const [extUrlDraft, setExtUrlDraft] = useState(config?.server.external_url || '');
  const [extRedirectHint, setExtRedirectHint] = useState('');
  const [testPlatform, setTestPlatform] = useState('youtube');
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (config) {
      setProxyUrlDraft(config.proxy.url || '');
    }
  }, [config?.proxy.url]);

  useEffect(() => {
    if (config) {
      setExtUrlDraft(config.server.external_url || '');
    }
  }, [config?.server.external_url]);

  if (!config) return null;
  const m = config.media;
  const p = config.proxy;
  const maxMiB = Math.max(1, Math.round((m.max_bytes / (1024 * 1024)) * 100) / 100);
  const diskGiB = Math.max(0.1, Math.round((m.max_disk_bytes / (1024 * 1024 * 1024)) * 100) / 100);
  const proxyUrlDirty = proxyUrlDraft.trim() !== (p.url || '');

  const handleTransportChange = async (nextTransport: string) => {
    if (nextTransport === 'http' && !config.server.external_url) {
      toast('切换为 HTTP 签名传输前，请先在下方填写并应用「对外访问地址 External URL」', 'warn');
      return;
    }
    await patchSection('media', { transport: nextTransport }, 'media.transport');
  };

  const handleApplyExternalUrl = async () => {
    setExtRedirectHint('');
    const nextUrl = extUrlDraft.trim();
    const res = await patchSection('server', { external_url: nextUrl }, 'server.external_url');
    if (!res) return;
    if (res.redirect_url) {
      setExtRedirectHint(res.redirect_url);
      toast('对外访问地址已更新，请前往新控制台地址继续后续配置', 'warn');
      return;
    }
    if (m.transport !== 'http' && nextUrl) {
      toast('对外访问地址已更新，现在可将媒体传输切换为 HTTP', 'info');
    }
  };

  const handleProxyModeChange = async (nextMode: string) => {
    if (nextMode !== 'direct' && !p.url && !proxyUrlDraft.trim()) {
      toast('启用代理模式前，请先填写并应用代理服务器地址', 'warn');
      return;
    }
    if (proxyUrlDirty && proxyUrlDraft.trim()) {
      await patchSection('proxy', { mode: nextMode, url: proxyUrlDraft.trim() }, 'proxy.mode');
    } else {
      await patchSection('proxy', { mode: nextMode }, 'proxy.mode');
    }
  };

  const handleApplyProxyUrl = async () => {
    await patchSection('proxy', { url: proxyUrlDraft.trim() }, 'proxy.url');
  };

  const handleTestProxy = async () => {
    setTesting(true);
    const candidateUrl = proxyUrlDraft.trim();
    const testingCandidate = candidateUrl !== '' && (proxyUrlDirty || p.mode === 'direct');
    const body: Record<string, unknown> = { platform: testPlatform };
    if (testingCandidate) {
      body.mode = p.mode === 'direct' ? 'all' : p.mode;
      body.url = candidateUrl;
    }
    const exec = async () =>
      apiRequest<{ ok: boolean }>('/api/proxy/test', {
        method: 'POST',
        body,
      });
    try {
      try {
        await exec();
      } catch (err) {
        if (err instanceof ApiError && err.status === 403 && err.code === 'elevation_required') {
          const ok = await requestSudoUnlock('测试未保存的新代理地址', '验证密码后可直接测试当前输入的候选代理地址。');
          if (!ok) return;
          await exec();
        } else {
          throw err;
        }
      }
      toast(
        testingCandidate
          ? `${platformName(testPlatform)} 候选代理连通性测试通过`
          : `${platformName(testPlatform)} 当前路由连通性测试通过`,
        'success',
      );
    } catch (err) {
      toast(`连通性测试失败：${err instanceof Error ? err.message : '网络异常'}`, 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="grid-2">
      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3>媒体下载、画质与转码配额（实时生效）</h3>
            <p>调高并发立即唤醒等待任务；调低磁盘上限自动按最旧优先淘汰多余缓存</p>
          </div>
        </div>

        <InstantSwitch
          label="自动下载与处理媒体文件"
          description="关闭后仅解析元数据与净化直链，不下载图片或视频到本地"
          checked={m.auto_download}
          saveState={getFieldState('media.auto_download')}
          onChange={(v) => patchSection('media', { auto_download: v }, 'media.auto_download')}
        />

        <div className="grid-2">
          <InstantNumber
            label="单文件最大体积 (MiB)"
            hint={`精确值：${formatBytes(m.max_bytes)}`}
            value={maxMiB}
            min={1}
            max={4096}
            step={1}
            saveState={getFieldState('media.max_bytes')}
            onCommit={(mib) => patchSection('media', { max_bytes: Math.round(mib * 1024 * 1024) }, 'media.max_bytes')}
          />
          <InstantNumber
            label="本地缓存磁盘上限 (GiB)"
            hint={`精确值：${formatBytes(m.max_disk_bytes)}（调低将自动 LRU 淘汰旧缓存）`}
            value={diskGiB}
            min={0.1}
            max={1024}
            step={0.5}
            saveState={getFieldState('media.max_disk_bytes')}
            onCommit={(gib) =>
              patchSection('media', { max_disk_bytes: Math.round(gib * 1024 * 1024 * 1024) }, 'media.max_disk_bytes')
            }
          />
          <InstantSelect
            label="目标视频短边画质"
            value={m.quality}
            saveState={getFieldState('media.quality')}
            options={[360, 480, 720, 1080, 1440, 2160].map((q) => ({ value: q, label: `${q}p` }))}
            onChange={(v) => patchSection('media', { quality: Number(v) }, 'media.quality')}
          />
          <InstantNumber
            label="允许最大视频时长（秒）"
            value={m.max_duration_seconds}
            min={1}
            max={86400}
            saveState={getFieldState('media.max_duration_seconds')}
            onCommit={(v) => patchSection('media', { max_duration_seconds: v }, 'media.max_duration_seconds')}
          />
          <InstantNumber
            label="单帖最多图片张数"
            value={m.max_images}
            min={1}
            max={200}
            saveState={getFieldState('media.max_images')}
            onCommit={(v) => patchSection('media', { max_images: v }, 'media.max_images')}
          />
          <InstantNumber
            label="缓存保留时长（小时）"
            hint="缩短后立即清理已超期缓存与任务记录"
            value={config.cache.ttl_hours}
            min={1}
            max={8760}
            saveState={getFieldState('cache.ttl_hours')}
            onCommit={(v) => patchSection('cache', { ttl_hours: v }, 'cache.ttl_hours')}
          />
          <InstantNumber
            label="解析并发任务数 (1–16)"
            hint="调高后立即唤醒排队等待中的任务"
            value={m.concurrency}
            min={1}
            max={16}
            saveState={getFieldState('media.concurrency')}
            onCommit={(v) => patchSection('media', { concurrency: v }, 'media.concurrency')}
          />
          <InstantNumber
            label="FFmpeg 并发转码数 (1–4)"
            hint="调高后立即唤醒阻塞中的转码协程"
            value={m.transcode_concurrency}
            min={1}
            max={4}
            saveState={getFieldState('media.transcode_concurrency')}
            onCommit={(v) => patchSection('media', { transcode_concurrency: v }, 'media.transcode_concurrency')}
          />
        </div>

        <div className="grid-2">
          <InstantSelect
            label="超大媒体处理方式"
            value={m.oversize_mode}
            saveState={getFieldState('media.oversize_mode')}
            options={[
              { value: 'link', label: '降级发送导览名片与原链接 (link)' },
              { value: 'file', label: '转为群文件 / 私聊文件上传 (file)' },
            ]}
            onChange={(v) => patchSection('media', { oversize_mode: v }, 'media.oversize_mode')}
          />
          <InstantSelect
            label="OneBot 媒体传输方式"
            value={m.transport}
            saveState={getFieldState('media.transport')}
            options={[
              { value: 'file', label: '本地共享路径 file:// (同机共享卷)' },
              { value: 'http', label: 'HMAC 签名 HTTP 地址 (跨机部署)' },
            ]}
            onChange={(v) => void handleTransportChange(v)}
          />
        </div>

        <div className="field card-subtle stack-xs">
          <div className="field-head">
            <span className="field-label">对外访问地址 External URL（跨机 HTTP 传输必填 · 敏感项）</span>
            <SaveBadge state={getFieldState('server.external_url')} />
          </div>
          <div className="input-group">
            <input
              type="url"
              className="mono"
              value={extUrlDraft}
              onChange={(e) => setExtUrlDraft(e.target.value)}
              placeholder="例如 https://parse.example.com 或 http://192.168.1.10:10492"
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={extUrlDraft.trim() === (config.server.external_url || '')}
              onClick={() => void handleApplyExternalUrl()}
            >
              应用地址
            </button>
          </div>
          <span className="field-hint">
            使用 <code>http</code> 媒体传输时供 NapCat 拉取短期签名媒体文件；注意修改对外域名可能改变浏览器同源校验地址。
          </span>
          {extRedirectHint ? (
            <div className="alert alert-warn row-between" style={{ marginTop: 6 }}>
              <span>
                外部入口已切换，请从新地址打开控制台后再修改传输方式：
                <a href={extRedirectHint} className="qq-link mono" style={{ marginLeft: 6 }}>
                  {extRedirectHint}
                </a>
              </span>
              <a href={extRedirectHint} className="btn btn-primary btn-xs">
                前往新地址
              </a>
            </div>
          ) : null}
        </div>
      </section>

      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3>出站网络代理与候选连通性诊断</h3>
            <p>支持按平台「海外分流」自动路由，变更代理自动重置抖音设备池并内置 SSRF 防护</p>
          </div>
        </div>

        <InstantSelect
          label="代理分流模式（已配地址时点击即生效）"
          value={p.mode}
          saveState={getFieldState('proxy.mode')}
          options={[
            { value: 'direct', label: '全部直连 (direct)' },
            { value: 'overseas', label: '仅标记为「海外」的平台走代理 (overseas)' },
            { value: 'all', label: '所有平台统一走代理 (all)' },
          ]}
          onChange={(v) => void handleProxyModeChange(v)}
        />

        <div className="field">
          <div className="field-head">
            <div className="row-gap-sm">
              <Lock size={13} color="var(--warn)" />
              <span className="field-label">代理服务器地址（HTTP / HTTPS / SOCKS5 / SOCKS5H · 敏感项）</span>
            </div>
            <SaveBadge state={getFieldState('proxy.url')} />
          </div>
          <div className="input-group">
            <input
              type="text"
              className="mono"
              value={proxyUrlDraft}
              onChange={(e) => setProxyUrlDraft(e.target.value)}
              placeholder="例如 http://127.0.0.1:7890 或 socks5h://127.0.0.1:1080"
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!proxyUrlDirty}
              onClick={() => void handleApplyProxyUrl()}
            >
              应用代理
            </button>
          </div>
          <span className="field-hint">
            含认证凭据的地址自动脱敏为 <code>********</code>。
            {elevated ? '安全解锁已激活，点击「应用代理」即刻生效。' : '修改代理地址时将提示一次 10 分钟安全解锁。'}
          </span>
        </div>

        <div className="card-subtle stack-sm">
          <div className="row-gap-sm">
            <Activity size={15} color="var(--primary)" />
            <strong className="text-sm">在线连通性诊断（支持直接探测上方输入框中的候选代理）</strong>
          </div>
          <div className="input-group">
            <select value={testPlatform} onChange={(e) => setTestPlatform(e.target.value)}>
              {platforms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.id}) {config.platforms[item.id]?.overseas ? '· 海外' : '· 国内'}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-secondary" disabled={testing} onClick={() => void handleTestProxy()}>
              {testing ? '探测中…' : '发起连通性测试'}
            </button>
          </div>
          <span className="field-hint">
            通过 Cloudflare DoH 校验证明目标为公网 IP 后发起访问，不继承系统环境变量代理，失败绝不静默回退直连。
          </span>
        </div>
      </section>
    </div>
  );
};
