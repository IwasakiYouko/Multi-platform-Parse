import React, { useState } from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { ChipInput, InstantNumber, InstantSwitch, InstantText } from '../components/InstantControls';
import { useApp } from '../store/AppContext';
import { formatTime } from '../utils/format';

export const OneBotPage: React.FC = () => {
  const {
    config,
    status,
    patchSection,
    rotateOneBotToken,
    getFieldState,
    toast,
  } = useApp();

  const [rotatedToken, setRotatedToken] = useState('');

  if (!config) return null;
  const ob = config.onebot;
  const pol = config.policy;
  const bots = status?.bots || [];

  const copyText = async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast('已复制到剪贴板', 'success');
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };

  const handleRotate = async () => {
    const token = await rotateOneBotToken();
    if (token) setRotatedToken(token);
  };

  return (
    <div className="grid-2">
      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3>OneBot v11 反向 WebSocket 鉴权</h3>
            <p>修改 Token 或允许列表会立即生效并主动踢出失效连接</p>
          </div>
        </div>

        <label className="field">
          <span className="field-label">反向 WebSocket 连接地址</span>
          <div className="input-group">
            <input type="text" className="mono" readOnly value={status?.onebot_ws_url || ''} />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void copyText(status?.onebot_ws_url || '')}
            >
              <Copy size={13} />
              复制
            </button>
          </div>
        </label>

        <InstantText
          label="Bearer Access Token（至少 24 字符 · 敏感项）"
          hint="轮换或修改后立即生效并断开旧连接；轮换密钥仅展示一次明文。"
          value={ob.token}
          mono
          password
          placeholder="至少 24 位高强度密钥"
          saveState={getFieldState('onebot.token')}
          validate={(v) => (v !== '********' && v.trim().length < 24 ? 'Token 至少需要 24 个字符' : '')}
          onCommit={(v) => patchSection('onebot', { token: v }, 'onebot.token')}
          rightSlot={
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleRotate()}>
              <KeyRound size={13} />
              随机轮换
            </button>
          }
        />

        {rotatedToken ? (
          <div className="alert alert-info stack-sm" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <strong>新生成的 OneBot Token（仅显示本次，请立即复制保存）：</strong>
            <div className="input-group">
              <input type="text" className="mono" readOnly value={rotatedToken} />
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyText(rotatedToken)}>
                <Copy size={13} />
                复制明文
              </button>
            </div>
          </div>
        ) : null}

        <ChipInput
          label="允许接入的机器人 QQ 号白名单（留空允许全部 · 敏感项）"
          hint="输入 QQ 号后按回车添加，支持多行批量粘贴；删除或新增即时生效"
          values={ob.self_ids || []}
          placeholder="例如 10001，回车添加…"
          saveState={getFieldState('onebot.self_ids')}
          validateItem={(s) => (/^[1-9]\d{4,18}$/.test(s) ? '' : '请输入有效的机器人 QQ 号')}
          onChange={(next) => patchSection('onebot', { self_ids: next }, 'onebot.self_ids')}
        />

        <div>
          <h4 className="text-sm" style={{ marginBottom: 8 }}>
            当前在线机器人 ({bots.length})
          </h4>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>机器人账号 (Self ID)</th>
                  <th>接入时间</th>
                  <th>最后心跳</th>
                </tr>
              </thead>
              <tbody>
                {bots.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="muted" style={{ textAlign: 'center', padding: 18 }}>
                      暂无已连接的 OneBot 客户端
                    </td>
                  </tr>
                ) : (
                  bots.map((b) => (
                    <tr key={b.self_id}>
                      <td className="mono">
                        <strong>{b.self_id}</strong>
                      </td>
                      <td className="text-xs muted">{formatTime(b.connected_at)}</td>
                      <td className="text-xs muted">{formatTime(b.last_seen)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card stack-md">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3>自动解析与群聊投递策略（实时生效）</h3>
            <p>所有开关、冷却与群黑白名单变更后即刻同步至消息调度与进行中任务</p>
          </div>
        </div>

        <InstantSwitch
          label="启用消息自动解析总开关"
          description="关闭后即时停止所有群聊与私聊触发，并中止进行中任务"
          checked={pol.enabled}
          saveState={getFieldState('policy.enabled')}
          onChange={(v) => patchSection('policy', { enabled: v }, 'policy.enabled')}
        />
        <InstantSwitch
          label="允许私聊消息解析"
          description="开启后机器人好友或私聊发送链接也可触发解析"
          checked={pol.private_enabled}
          saveState={getFieldState('policy.private_enabled')}
          onChange={(v) => patchSection('policy', { private_enabled: v }, 'policy.private_enabled')}
        />
        <InstantSwitch
          label="群聊消息引用回复原发送者"
          description="发送首条图文结果时自动前置 OneBot reply 消息段"
          checked={pol.group_reply}
          saveState={getFieldState('policy.group_reply')}
          onChange={(v) => patchSection('policy', { group_reply: v }, 'policy.group_reply')}
        />
        <InstantSwitch
          label="处理中自动贴表情回应（👀）"
          description="收到有效链接入队时贴轻量表情反馈，处理完成后自动移除"
          checked={pol.emoji_reaction}
          saveState={getFieldState('policy.emoji_reaction')}
          onChange={(v) => patchSection('policy', { emoji_reaction: v }, 'policy.emoji_reaction')}
        />
        <InstantSwitch
          label="群聊解析失败静默降噪"
          description="开启后群内失败仅记后台日志不公开刷屏报错，私聊仍回复详情"
          checked={pol.group_silent_error}
          saveState={getFieldState('policy.group_silent_error')}
          onChange={(v) => patchSection('policy', { group_silent_error: v }, 'policy.group_silent_error')}
        />

        <div className="grid-3">
          <InstantNumber
            label="同作品防刷屏冷却（秒）"
            hint="设为 0 立即清空已完成冷却"
            value={pol.cooldown_seconds}
            min={0}
            max={86400}
            saveState={getFieldState('policy.cooldown_seconds')}
            onCommit={(v) => patchSection('policy', { cooldown_seconds: v }, 'policy.cooldown_seconds')}
          />
          <InstantNumber
            label="单条消息最大链接数"
            value={pol.max_links_per_msg}
            min={1}
            max={32}
            saveState={getFieldState('policy.max_links_per_msg')}
            onCommit={(v) => patchSection('policy', { max_links_per_msg: v }, 'policy.max_links_per_msg')}
          />
          <InstantText
            label="默认策略拒绝文案"
            value={pol.reject_text}
            saveState={getFieldState('policy.reject_text')}
            onCommit={(v) => patchSection('policy', { reject_text: v }, 'policy.reject_text')}
          />
        </div>
        <span className="field-hint">
          提示：群友消息含 <code>-np</code>、<code>不解析</code> 或以 <code>/</code> 开头时自动跳过；聊天记录卡片不会套娃解析。
        </span>

        <ChipInput
          label="群聊白名单（填写后仅白名单群号生效）"
          hint="留空表示不启用白名单限制；支持粘贴多行群号"
          values={(pol.group_whitelist || []).map(String)}
          placeholder="输入群号并回车…"
          saveState={getFieldState('policy.group_whitelist')}
          validateItem={(s) => (/^[1-9]\d{4,18}$/.test(s) ? '' : '请输入有效数字群号')}
          onChange={(next) =>
            patchSection('policy', { group_whitelist: next.map(Number) }, 'policy.group_whitelist')
          }
        />

        <ChipInput
          label="群聊黑名单（白名单为空时生效）"
          hint="命中黑名单的群将被即时忽略并中止该群进行中任务"
          values={(pol.group_blacklist || []).map(String)}
          placeholder="输入要忽略的群号并回车…"
          saveState={getFieldState('policy.group_blacklist')}
          validateItem={(s) => (/^[1-9]\d{4,18}$/.test(s) ? '' : '请输入有效数字群号')}
          onChange={(next) =>
            patchSection('policy', { group_blacklist: next.map(Number) }, 'policy.group_blacklist')
          }
        />
      </section>
    </div>
  );
};
