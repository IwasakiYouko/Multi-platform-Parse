import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest, setCsrfToken, setUnauthorizedHandler } from '../api/client';
import type {
  BanRecord,
  CacheRecord,
  Config,
  ConfigApplyResponse,
  ConfigSnapshotMeta,
  FieldSaveState,
  MeResponse,
  ParsePreviewResponse,
  PlatformMeta,
  PlatformPolicy,
  RouteId,
  RuntimeStatus,
  TaskRecord,
} from '../types';

export interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'warn' | 'error';
}

export interface SudoPromptState {
  open: boolean;
  id: number;
  title: string;
  description: string;
}

export interface LastEffectBanner {
  id: number;
  text: string;
  detail?: string;
  tone: 'success' | 'warn' | 'error';
}

interface AppContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  booting: boolean;
  me: MeResponse | null;
  elevated: boolean;
  elevatedRemainingSec: number;
  route: RouteId;
  setRoute: (r: RouteId) => void;
  sseState: 'connecting' | 'connected' | 'reconnecting';

  config: Config | null;
  revision: number;
  status: RuntimeStatus | null;
  platforms: PlatformMeta[];
  tasks: TaskRecord[];
  cache: CacheRecord[];
  bans: BanRecord[];
  history: ConfigSnapshotMeta[];
  historyLoading: boolean;
  historyError: string;
  redirectBannerUrl: string;
  clearRedirectBanner: () => void;

  toasts: ToastItem[];
  toast: (msg: string, kind?: ToastItem['kind']) => void;
  lastEffect: LastEffectBanner | null;
  fieldStates: Record<string, FieldSaveState>;
  getFieldState: (key: string) => FieldSaveState;

  sudoPrompt: SudoPromptState;
  requestSudoUnlock: (title?: string, description?: string) => Promise<boolean>;
  confirmSudoPassword: (password: string) => Promise<void>;
  cancelSudoPrompt: () => void;
  lockSudo: () => Promise<void>;

  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  loadHistory: () => Promise<void>;
  rollbackRevision: (rev: number, force?: boolean) => Promise<boolean>;

  drawerPlatformId: string;
  setDrawerPlatformId: (id: string) => void;

  sandboxUrl: string;
  setSandboxUrl: (u: string) => void;
  sandboxTemplate: string;
  setSandboxTemplate: (t: string) => void;
  sandboxLoading: boolean;
  sandboxResult: ParsePreviewResponse | null;
  runSandboxPreview: (urlOverride?: string, templateOverride?: string) => Promise<void>;
  runSandboxEnqueue: (urlOverride?: string) => Promise<void>;
  replayInSandbox: (url: string) => void;

  enterConsole: (meData: MeResponse) => Promise<void>;
  logout: () => Promise<void>;
  refreshAll: (silent?: boolean) => Promise<void>;
  refreshRuntime: () => Promise<void>;

  patchSection: <K extends 'policy' | 'media' | 'cache' | 'proxy' | 'onebot' | 'security' | 'server'>(
    section: K,
    patch: Record<string, unknown>,
    fieldKey?: string,
    opts?: { force?: boolean; silentToast?: boolean },
  ) => Promise<ConfigApplyResponse | null>;
  patchPlatform: (
    platformId: string,
    patch: Partial<PlatformPolicy>,
    fieldKey?: string,
  ) => Promise<ConfigApplyResponse | null>;
  bulkPlatforms: (action: 'enable_all' | 'disable_all' | 'reset_templates' | 'reset_covers') => Promise<ConfigApplyResponse | null>;
  putFullConfig: (nextCfg: Config, force?: boolean, baseRevision?: number) => Promise<ConfigApplyResponse | null>;
  rotateOneBotToken: () => Promise<string | null>;
  deleteCacheItem: (key: string) => Promise<void>;
  clearCache: (all: boolean) => Promise<void>;
  clearCooldowns: () => Promise<void>;
  unbanIP: (ip: string) => Promise<void>;
  reloadTLS: () => Promise<{ subject?: string; not_after?: string; dns_names?: string[] } | null>;
  platformName: (id: string) => string;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}

function initialTheme(): 'light' | 'dark' {
  const saved = localStorage.getItem('multiparse_theme');
  if (saved === 'dark' || saved === 'light') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function taskStatusRank(status: string): number {
  switch (status) {
    case 'queued':
      return 0;
    case 'running':
      return 1;
    case 'completed':
    case 'failed':
    case 'cancelled':
    case 'rejected':
      return 2;
    default:
      return 0;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme);
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [elevatedUntilMs, setElevatedUntilMs] = useState<number>(0);
  const [elevatedRemainingSec, setElevatedRemainingSec] = useState<number>(0);
  const [route, setRoute] = useState<RouteId>('overview');
  const [sseState, setSseState] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');

  const [config, setConfig] = useState<Config | null>(null);
  const [revision, setRevision] = useState<number>(0);
  const revisionRef = useRef<number>(0);

  const [status, setStatus] = useState<RuntimeStatus | null>(null);
  const [platforms, setPlatforms] = useState<PlatformMeta[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [cache, setCache] = useState<CacheRecord[]>([]);
  const [bans, setBans] = useState<BanRecord[]>([]);
  const [history, setHistory] = useState<ConfigSnapshotMeta[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [redirectBannerUrl, setRedirectBannerUrl] = useState('');

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lastEffect, setLastEffect] = useState<LastEffectBanner | null>(null);
  const [fieldStates, setFieldStates] = useState<Record<string, FieldSaveState>>({});
  const fieldTimersRef = useRef<Record<string, number>>({});
  const effectTimerRef = useRef<number | null>(null);

  const [sudoPrompt, setSudoPrompt] = useState<SudoPromptState>({
    open: false,
    id: 0,
    title: '安全解锁（短期提权）',
    description: '验证一次管理员密码后，10 分钟内修改 Cookie、代理、OneBot 凭据与安全策略均可直接即时生效。',
  });
  const sudoSessionRef = useRef<{ id: number; waiters: Array<(ok: boolean) => void> } | null>(null);
  const sudoIdCounterRef = useRef(0);
  const sessionEpochRef = useRef(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [drawerPlatformId, setDrawerPlatformId] = useState('');

  const [sandboxUrl, setSandboxUrl] = useState('');
  const [sandboxTemplate, setSandboxTemplate] = useState('');
  const [sandboxPreviewing, setSandboxPreviewing] = useState(false);
  const [sandboxEnqueuing, setSandboxEnqueuing] = useState(false);
  const sandboxBusyRef = useRef(false);
  const [sandboxResult, setSandboxResult] = useState<ParsePreviewResponse | null>(null);
  const sandboxSeqRef = useRef(0);
  const sandboxLoading = sandboxPreviewing || sandboxEnqueuing;

  // Serialize config writes so rapid toggles always carry the newest revision cleanly.
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const toastIdRef = useRef(0);
  const effectIdRef = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('multiparse_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-4), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3800);
  }, []);

  const showEffectBanner = useCallback((text: string, detail?: string, tone: LastEffectBanner['tone'] = 'success') => {
    const id = ++effectIdRef.current;
    setLastEffect({ id, text, detail, tone });
    if (effectTimerRef.current) {
      window.clearTimeout(effectTimerRef.current);
    }
    effectTimerRef.current = window.setTimeout(() => {
      setLastEffect((cur) => (cur && cur.id === id ? null : cur));
    }, 4500);
  }, []);

  const setFieldState = useCallback((key: string | undefined, state: FieldSaveState) => {
    if (!key) return;
    if (fieldTimersRef.current[key]) {
      window.clearTimeout(fieldTimersRef.current[key]);
      delete fieldTimersRef.current[key];
    }
    setFieldStates((prev) => ({ ...prev, [key]: state }));
    if (state === 'saved' || state === 'error') {
      fieldTimersRef.current[key] = window.setTimeout(() => {
        setFieldStates((prev) => {
          if (prev[key] !== state) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }, state === 'saved' ? 2000 : 4000);
    }
  }, []);

  const getFieldState = useCallback(
    (key: string): FieldSaveState => fieldStates[key] || 'idle',
    [fieldStates],
  );

  // Sudo elevation countdown ticker.
  useEffect(() => {
    if (!elevatedUntilMs) {
      setElevatedRemainingSec(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.floor((elevatedUntilMs - Date.now()) / 1000));
      setElevatedRemainingSec(rem);
      if (rem === 0) {
        setElevatedUntilMs(0);
      }
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [elevatedUntilMs]);

  const applyMeState = useCallback((data: MeResponse) => {
    setMe(data);
    setCsrfToken(data.csrf_token || '');
    if (data.elevated && data.elevated_until) {
      const ts = new Date(data.elevated_until).getTime();
      if (!Number.isNaN(ts) && ts > Date.now()) {
        setElevatedUntilMs(ts);
        return;
      }
    }
    if (data.elevated && data.elevated_remaining_seconds > 0) {
      setElevatedUntilMs(Date.now() + data.elevated_remaining_seconds * 1000);
    } else {
      setElevatedUntilMs(0);
    }
  }, []);

  const adoptConfigSnapshot = useCallback((nextCfg: Config | undefined | null, nextRev: number, force = false) => {
    if (!nextCfg) return;
    if (!force && nextRev > 0 && nextRev < revisionRef.current) {
      return;
    }
    if (nextRev > 0 || force) {
      revisionRef.current = nextRev;
      setRevision(nextRev);
    }
    setConfig(nextCfg);
  }, []);

  const clearRedirectBanner = useCallback(() => {
    setRedirectBannerUrl('');
  }, []);

  const settleSudoWaiters = useCallback((ok: boolean, targetId?: number) => {
    const cur = sudoSessionRef.current;
    if (!cur) return;
    if (targetId !== undefined && cur.id !== targetId) return;
    sudoSessionRef.current = null;
    setSudoPrompt((prev) => ({ ...prev, open: false }));
    for (const resolve of cur.waiters) {
      resolve(ok);
    }
  }, []);

  const clearAuth = useCallback(() => {
    sessionEpochRef.current += 1;
    settleSudoWaiters(false);
    setMe(null);
    setCsrfToken('');
    setElevatedUntilMs(0);
    revisionRef.current = 0;
    setRevision(0);
    setConfig(null);
    setRedirectBannerUrl('');
    setDrawerPlatformId('');
    setHistoryOpen(false);
  }, [settleSudoWaiters]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuth();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuth]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await apiRequest<{ current_revision: number; items: ConfigSnapshotMeta[] }>('/api/config/history?limit=25');
      setHistory(res.items || []);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : '读取历史配置快照失败');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const refreshRuntime = useCallback(async () => {
    try {
      const [st, tk, ca, bn] = await Promise.all([
        apiRequest<RuntimeStatus>('/api/status').catch(() => null),
        apiRequest<TaskRecord[]>('/api/tasks?limit=200').catch(() => null),
        apiRequest<CacheRecord[]>('/api/cache').catch(() => null),
        apiRequest<BanRecord[]>('/api/bans').catch(() => null),
      ]);
      if (st) setStatus(st);
      if (tk) setTasks(tk);
      if (ca) setCache(ca);
      if (bn) setBans(bn);
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async (silent = false) => {
    try {
      const [plats, cfgState, st, tk, ca, bn] = await Promise.all([
        apiRequest<PlatformMeta[]>('/api/platforms'),
        apiRequest<{ revision: number; config: Config; client_ip: string; elevated: boolean }>('/api/config/state'),
        apiRequest<RuntimeStatus>('/api/status').catch(() => null),
        apiRequest<TaskRecord[]>('/api/tasks?limit=200').catch(() => []),
        apiRequest<CacheRecord[]>('/api/cache').catch(() => []),
        apiRequest<BanRecord[]>('/api/bans').catch(() => []),
      ]);
      setPlatforms(plats || []);
      adoptConfigSnapshot(cfgState.config, cfgState.revision, revisionRef.current === 0);
      setStatus(st);
      setTasks(tk || []);
      setCache(ca || []);
      setBans(bn || []);
      if (!silent) {
        toast('状态与配置已同步', 'info');
      }
    } catch (err) {
      if (!silent && err instanceof Error) {
        toast(err.message, 'error');
      }
    }
  }, [adoptConfigSnapshot, toast]);

  const enterConsole = useCallback(async (meData: MeResponse) => {
    sessionEpochRef.current += 1;
    settleSudoWaiters(false);
    applyMeState(meData);
    if (!meData.must_change_password) {
      await refreshAll(true);
    }
  }, [applyMeState, refreshAll, settleSudoWaiters]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearAuth();
  }, [clearAuth]);

  // Initial session bootstrap.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const meData = await apiRequest<MeResponse>('/api/me');
        if (!active) return;
        await enterConsole(meData);
      } catch {
        if (active) clearAuth();
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [enterConsole, clearAuth]);

  // Real-time SSE connection when logged in.
  useEffect(() => {
    if (!me || me.must_change_password) return;
    let closed = false;
    let hasConnectedOnce = false;
    let es: EventSource | null = null;
    let statusDebounce: number | null = null;
    let reconnectTimer: number | null = null;

    const scheduleStatusFetch = () => {
      if (statusDebounce) return;
      statusDebounce = window.setTimeout(async () => {
        statusDebounce = null;
        try {
          const st = await apiRequest<RuntimeStatus>('/api/status');
          if (!closed) setStatus(st);
        } catch {
          // ignore
        }
      }, 220);
    };

    const connect = () => {
      if (closed) return;
      setSseState('connecting');
      es = new EventSource('/api/events', { withCredentials: true });

      es.addEventListener('hello', (ev) => {
        setSseState('connected');
        const reconnected = hasConnectedOnce;
        hasConnectedOnce = true;
        try {
          const data = JSON.parse((ev as MessageEvent).data) as { revision?: number };
          if (data.revision && data.revision !== revisionRef.current && revisionRef.current > 0) {
            void refreshAll(true);
          } else if (reconnected) {
            void refreshRuntime();
          }
        } catch {
          if (reconnected) void refreshRuntime();
        }
      });

      es.addEventListener('config.updated', (ev) => {
        try {
          const data = JSON.parse((ev as MessageEvent).data) as {
            revision: number;
            config: Config;
            summary?: string;
            effects?: string[];
          };
          if (data.config && data.revision > 0) {
            adoptConfigSnapshot(data.config, data.revision);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('status.patch', () => {
        scheduleStatusFetch();
      });

      es.addEventListener('task.upsert', (ev) => {
        try {
          const t = JSON.parse((ev as MessageEvent).data) as TaskRecord;
          if (!t || !t.id) return;
          setTasks((prev) => {
            const idx = prev.findIndex((item) => item.id === t.id);
            if (idx >= 0) {
              const cur = prev[idx];
              const curRank = taskStatusRank(cur.status);
              const nextRank = taskStatusRank(t.status);
              if (nextRank < curRank) {
                return prev;
              }
              if (nextRank === curRank && cur.updated_at && t.updated_at) {
                const curTs = new Date(cur.updated_at).getTime();
                const nextTs = new Date(t.updated_at).getTime();
                if (!Number.isNaN(curTs) && !Number.isNaN(nextTs) && nextTs < curTs) {
                  return prev;
                }
              }
              const next = [...prev];
              next[idx] = { ...cur, ...t };
              return next;
            }
            return [t, ...prev].slice(0, 200);
          });
        } catch {
          // ignore
        }
      });

      es.addEventListener('tasks.changed', async () => {
        try {
          const tk = await apiRequest<TaskRecord[]>('/api/tasks?limit=200');
          if (!closed) setTasks(tk || []);
        } catch {
          // ignore
        }
      });

      es.addEventListener('cache.changed', async () => {
        try {
          const [ca, st] = await Promise.all([
            apiRequest<CacheRecord[]>('/api/cache'),
            apiRequest<RuntimeStatus>('/api/status'),
          ]);
          if (!closed) {
            setCache(ca || []);
            setStatus(st);
          }
        } catch {
          // ignore
        }
      });

      es.addEventListener('ban.changed', async () => {
        try {
          const bn = await apiRequest<BanRecord[]>('/api/bans');
          if (!closed) setBans(bn || []);
        } catch {
          // ignore
        }
      });

      es.addEventListener('resync', () => {
        void refreshAll(true);
      });

      es.onerror = () => {
        setSseState('reconnecting');
        es?.close();
        es = null;
        if (!closed && !reconnectTimer) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 3000);
        }
      };
    };

    connect();

    // Gentle 30s uptime refresh while tab is visible (no full DOM re-render in React!).
    const uptimeTimer = window.setInterval(() => {
      if (!document.hidden && !closed) {
        scheduleStatusFetch();
      }
    }, 30000);

    return () => {
      closed = true;
      if (statusDebounce) window.clearTimeout(statusDebounce);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(uptimeTimer);
      es?.close();
    };
  }, [me, adoptConfigSnapshot, refreshAll, refreshRuntime]);

  const requestSudoUnlock = useCallback((title?: string, description?: string): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      if (sudoSessionRef.current) {
        sudoSessionRef.current.waiters.push(resolve);
        return;
      }
      const id = ++sudoIdCounterRef.current;
      sudoSessionRef.current = { id, waiters: [resolve] };
      setSudoPrompt({
        open: true,
        id,
        title: title || '验证管理员密码（解锁 10 分钟）',
        description:
          description ||
          '本次操作涉及 Cookie、代理凭据、OneBot 鉴权、安全策略或网络监听。验证一次密码后，10 分钟内所有敏感修改均可直接即时生效。',
      });
    });
  }, []);

  const confirmSudoPassword = useCallback(async (password: string) => {
    const promptId = sudoSessionRef.current?.id;
    const epoch = sessionEpochRef.current;
    const res = await apiRequest<{
      elevated: boolean;
      elevated_until: string;
      elevated_remaining_seconds: number;
    }>('/api/auth/elevate', {
      method: 'POST',
      body: { current_password: password },
    });
    if (sessionEpochRef.current !== epoch) {
      return;
    }
    const until = res.elevated_until ? new Date(res.elevated_until).getTime() : Date.now() + res.elevated_remaining_seconds * 1000;
    setElevatedUntilMs(until);
    if (promptId !== undefined) {
      settleSudoWaiters(true, promptId);
    }
    toast('已进入安全解锁态（10 分钟内修改敏感配置免再输密码）', 'success');
  }, [settleSudoWaiters, toast]);

  const cancelSudoPrompt = useCallback(() => {
    settleSudoWaiters(false);
  }, [settleSudoWaiters]);

  const lockSudo = useCallback(async () => {
    try {
      await apiRequest('/api/auth/lock', { method: 'POST' });
      setElevatedUntilMs(0);
      toast('已手动锁定敏感配置编辑权限', 'info');
    } catch (err) {
      if (err instanceof Error) toast(err.message, 'error');
    }
  }, [toast]);

  // Execute a config-mutating call sequentially, handling 403 elevation_required and 409 revision_conflict cleanly.
  const runConfigMutation = useCallback(
    <T extends ConfigApplyResponse>(
      fn: (rev: number) => Promise<T>,
      fieldKey?: string,
      opts?: { silentToast?: boolean; fixedRevision?: number },
    ): Promise<T | null> => {
      const originEpoch = sessionEpochRef.current;
      const task = async (): Promise<T | null> => {
        if (sessionEpochRef.current !== originEpoch) {
          setFieldState(fieldKey, 'idle');
          return null;
        }
        setFieldState(fieldKey, 'saving');
        const execOnce = async (): Promise<T> => fn(opts?.fixedRevision !== undefined ? opts.fixedRevision : revisionRef.current);
        try {
          let res: T;
          try {
            res = await execOnce();
          } catch (err) {
            if (sessionEpochRef.current !== originEpoch) {
              setFieldState(fieldKey, 'idle');
              return null;
            }
            if (err instanceof ApiError && err.status === 403 && err.code === 'elevation_required') {
              const unlocked = await requestSudoUnlock();
              if (!unlocked || sessionEpochRef.current !== originEpoch) {
                setFieldState(fieldKey, 'idle');
                return null;
              }
              res = await execOnce();
            } else if (err instanceof ApiError && err.status === 409 && err.code === 'revision_conflict') {
              const latestRev = Number(err.payload?.revision || 0);
              const latestCfg = err.payload?.config as Config | undefined;
              if (latestCfg && latestRev > 0) {
                adoptConfigSnapshot(latestCfg, latestRev);
              }
              throw err;
            } else {
              throw err;
            }
          }
          if (sessionEpochRef.current !== originEpoch) {
            return null;
          }
          adoptConfigSnapshot(res.config, res.revision);
          if (res.redirect_url) {
            setRedirectBannerUrl(res.redirect_url);
          }
          setFieldState(fieldKey, 'saved');
          const effectDetail = res.effects && res.effects.length > 0 ? res.effects.join('；') : undefined;
          showEffectBanner('✓ 已即时生效', effectDetail, 'success');
          if (!opts?.silentToast && effectDetail) {
            toast(effectDetail, 'success');
          }
          return res;
        } catch (err) {
          if (sessionEpochRef.current !== originEpoch) {
            setFieldState(fieldKey, 'idle');
            return null;
          }
          setFieldState(fieldKey, 'error');
          const msg = err instanceof Error ? err.message : '保存失败';
          showEffectBanner('保存未生效', msg, 'error');
          toast(msg, 'error');
          return null;
        }
      };

      const chained = mutationQueueRef.current.then(task, task);
      mutationQueueRef.current = chained.then(
        () => undefined,
        () => undefined,
      );
      return chained;
    },
    [adoptConfigSnapshot, requestSudoUnlock, setFieldState, showEffectBanner, toast],
  );

  const patchSection = useCallback(
    async <K extends 'policy' | 'media' | 'cache' | 'proxy' | 'onebot' | 'security' | 'server'>(
      section: K,
      patch: Record<string, unknown>,
      fieldKey?: string,
      opts?: { force?: boolean; silentToast?: boolean },
    ) => {
      const qs = opts?.force ? '?force=1' : '';
      return runConfigMutation<ConfigApplyResponse>(
        (rev) =>
          apiRequest<ConfigApplyResponse>(`/api/config/${section}${qs}`, {
            method: 'PATCH',
            headers: rev > 0 ? { 'X-Config-Revision': String(rev) } : {},
            body: patch,
          }),
        fieldKey,
        opts,
      );
    },
    [runConfigMutation],
  );

  const patchPlatform = useCallback(
    async (platformId: string, patch: Partial<PlatformPolicy>, fieldKey?: string) => {
      return runConfigMutation<ConfigApplyResponse>(
        (rev) =>
          apiRequest<ConfigApplyResponse>(`/api/config/platforms/${encodeURIComponent(platformId)}`, {
            method: 'PATCH',
            headers: rev > 0 ? { 'X-Config-Revision': String(rev) } : {},
            body: patch,
          }),
        fieldKey,
      );
    },
    [runConfigMutation],
  );

  const bulkPlatforms = useCallback(
    async (action: 'enable_all' | 'disable_all' | 'reset_templates' | 'reset_covers') => {
      return runConfigMutation<ConfigApplyResponse>(
        (rev) =>
          apiRequest<ConfigApplyResponse>('/api/config/platforms/bulk', {
            method: 'POST',
            headers: rev > 0 ? { 'X-Config-Revision': String(rev) } : {},
            body: { action },
          }),
        'platforms.bulk',
      );
    },
    [runConfigMutation],
  );

  const putFullConfig = useCallback(
    async (nextCfg: Config, force = false, baseRevision?: number) => {
      const qs = force ? '?force=1' : '';
      const fixedRev = baseRevision !== undefined ? baseRevision : revisionRef.current;
      return runConfigMutation<ConfigApplyResponse>(
        (rev) =>
          apiRequest<ConfigApplyResponse>(`/api/config${qs}`, {
            method: 'PUT',
            headers: rev > 0 ? { 'X-Config-Revision': String(rev) } : {},
            body: nextCfg,
          }),
        'config.import',
        { fixedRevision: fixedRev > 0 ? fixedRev : undefined },
      );
    },
    [runConfigMutation],
  );

  const rollbackRevision = useCallback(
    async (revTarget: number, force = false): Promise<boolean> => {
      const qs = force ? '?force=1' : '';
      const res = await runConfigMutation<ConfigApplyResponse>(
        () =>
          apiRequest<ConfigApplyResponse>(`/api/config/rollback/${revTarget}${qs}`, {
            method: 'POST',
          }),
        'config.rollback',
      );
      if (res) {
        if (res.redirect_url) {
          setRedirectBannerUrl(res.redirect_url);
          toast(`已回滚至版本 #${revTarget}，监听地址已切换，请前往上方新地址继续访问`, 'warn');
        } else {
          toast(`已回滚并即时恢复至版本 #${revTarget}`, 'success');
        }
        void loadHistory();
        return true;
      }
      return false;
    },
    [loadHistory, runConfigMutation, toast],
  );

  const rotateOneBotToken = useCallback(async (): Promise<string | null> => {
    const originEpoch = sessionEpochRef.current;
    const exec = async () =>
      apiRequest<{ token: string; revision: number; config: Config; effects: string[] }>('/api/onebot/token', {
        method: 'POST',
        body: {},
      });
    try {
      let res;
      try {
        res = await exec();
      } catch (err) {
        if (sessionEpochRef.current !== originEpoch) return null;
        if (err instanceof ApiError && err.status === 403 && err.code === 'elevation_required') {
          const ok = await requestSudoUnlock('轮换 OneBot Access Token', '轮换后会立即断开旧 Token 的机器人连接，请先验证管理员密码。');
          if (!ok || sessionEpochRef.current !== originEpoch) return null;
          res = await exec();
        } else {
          throw err;
        }
      }
      if (sessionEpochRef.current !== originEpoch) return null;
      adoptConfigSnapshot(res.config, res.revision);
      showEffectBanner('✓ Token 已轮换生效', '旧连接已立即断开，请复制新密钥至 NapCat', 'success');
      toast('OneBot Token 已轮换并立即生效', 'success');
      return res.token;
    } catch (err) {
      if (sessionEpochRef.current === originEpoch && err instanceof Error) toast(err.message, 'error');
      return null;
    }
  }, [adoptConfigSnapshot, requestSudoUnlock, showEffectBanner, toast]);

  const deleteCacheItem = useCallback(
    async (key: string) => {
      try {
        await apiRequest(`/api/cache/${encodeURIComponent(key)}`, { method: 'DELETE' });
        setCache((prev) => prev.filter((item) => item.key !== key));
        toast('该条缓存记录已删除', 'success');
      } catch (err) {
        if (err instanceof Error) toast(err.message, 'error');
      }
    },
    [toast],
  );

  const clearCache = useCallback(
    async (all: boolean) => {
      try {
        await apiRequest('/api/cache/clear', { method: 'POST', body: { all } });
        await refreshRuntime();
        toast(all ? '已清空全部缓存' : '已清理过期缓存', 'success');
      } catch (err) {
        if (err instanceof Error) toast(err.message, 'error');
      }
    },
    [refreshRuntime, toast],
  );

  const clearCooldowns = useCallback(async () => {
    try {
      const res = await apiRequest<{ cleared: number }>('/api/cooldowns/clear', { method: 'POST' });
      toast(`已立即清空 ${res.cleared} 条已完成会话冷却记录`, 'success');
    } catch (err) {
      if (err instanceof Error) toast(err.message, 'error');
    }
  }, [toast]);

  const unbanIP = useCallback(
    async (ip: string) => {
      try {
        await apiRequest(`/api/bans?ip=${encodeURIComponent(ip)}`, { method: 'DELETE' });
        setBans((prev) => prev.filter((b) => b.ip !== ip));
        toast(`已解除对 ${ip} 的封禁`, 'success');
      } catch (err) {
        if (err instanceof Error) toast(err.message, 'error');
      }
    },
    [toast],
  );

  const reloadTLS = useCallback(async () => {
    const originEpoch = sessionEpochRef.current;
    const exec = async () =>
      apiRequest<{ ok: boolean; cert: { subject?: string; not_after?: string; dns_names?: string[] } }>('/api/system/tls/reload', {
        method: 'POST',
      });
    try {
      let res;
      try {
        res = await exec();
      } catch (err) {
        if (sessionEpochRef.current !== originEpoch) return null;
        if (err instanceof ApiError && err.status === 403 && err.code === 'elevation_required') {
          const ok = await requestSudoUnlock('原地热重载 TLS 证书', '请验证管理员密码以从磁盘重新加载当前证书与私钥。');
          if (!ok || sessionEpochRef.current !== originEpoch) return null;
          res = await exec();
        } else {
          throw err;
        }
      }
      if (sessionEpochRef.current !== originEpoch) return null;
      showEffectBanner('✓ TLS 证书已热重载', res.cert?.subject ? `主题：${res.cert.subject}` : undefined, 'success');
      toast('TLS 证书已从磁盘热重载生效', 'success');
      return res.cert || null;
    } catch (err) {
      if (sessionEpochRef.current === originEpoch && err instanceof Error) toast(err.message, 'error');
      return null;
    }
  }, [requestSudoUnlock, showEffectBanner, toast]);

  const runSandboxPreview = useCallback(
    async (urlOverride?: string, templateOverride?: string) => {
      if (sandboxBusyRef.current) return;
      const targetUrl = (urlOverride !== undefined ? urlOverride : sandboxUrl).trim();
      const targetTpl = templateOverride !== undefined ? templateOverride : sandboxTemplate;
      if (!targetUrl) {
        toast('请先输入要测试的链接或分享口令', 'error');
        return;
      }
      const seq = ++sandboxSeqRef.current;
      sandboxBusyRef.current = true;
      setSandboxPreviewing(true);
      try {
        const res = await apiRequest<ParsePreviewResponse>('/api/parse/preview', {
          method: 'POST',
          body: { url: targetUrl, template: targetTpl },
        });
        if (seq !== sandboxSeqRef.current) return;
        setSandboxResult({ ...res, request_url: targetUrl });
        toast('解析与直链净化预览完成', 'success');
      } catch (err) {
        if (seq === sandboxSeqRef.current && err instanceof Error) {
          toast(err.message, 'error');
        }
      } finally {
        if (seq === sandboxSeqRef.current) {
          sandboxBusyRef.current = false;
          setSandboxPreviewing(false);
        }
      }
    },
    [sandboxTemplate, sandboxUrl, toast],
  );

  const runSandboxEnqueue = useCallback(
    async (urlOverride?: string) => {
      if (sandboxBusyRef.current) return;
      const targetUrl = (urlOverride !== undefined ? urlOverride : sandboxUrl).trim();
      if (!targetUrl) {
        toast('请先输入要测试的链接或分享口令', 'error');
        return;
      }
      sandboxBusyRef.current = true;
      setSandboxEnqueuing(true);
      try {
        const res = await apiRequest<{ id: string }>('/api/parse', {
          method: 'POST',
          body: { url: targetUrl },
        });
        toast(`任务已入队执行 (ID: ${res.id.slice(0, 8)}…)`, 'success');
      } catch (err) {
        if (err instanceof Error) toast(err.message, 'error');
      } finally {
        sandboxBusyRef.current = false;
        setSandboxEnqueuing(false);
      }
    },
    [sandboxUrl, toast],
  );

  const replayInSandbox = useCallback(
    (url: string) => {
      setSandboxUrl(url);
      setRoute('overview');
      void runSandboxPreview(url, sandboxTemplate);
    },
    [runSandboxPreview, sandboxTemplate],
  );

  const platformName = useCallback(
    (id: string) => {
      const found = platforms.find((p) => p.id === id);
      return found ? found.name : id;
    },
    [platforms],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      theme,
      toggleTheme,
      booting,
      me,
      elevated: elevatedRemainingSec > 0,
      elevatedRemainingSec,
      route,
      setRoute,
      sseState,
      config,
      revision,
      status,
      platforms,
      tasks,
      cache,
      bans,
      history,
      historyLoading,
      historyError,
      redirectBannerUrl,
      clearRedirectBanner,
      toasts,
      toast,
      lastEffect,
      fieldStates,
      getFieldState,
      sudoPrompt,
      requestSudoUnlock,
      confirmSudoPassword,
      cancelSudoPrompt,
      lockSudo,
      historyOpen,
      setHistoryOpen,
      loadHistory,
      rollbackRevision,
      drawerPlatformId,
      setDrawerPlatformId,
      sandboxUrl,
      setSandboxUrl,
      sandboxTemplate,
      setSandboxTemplate,
      sandboxLoading,
      sandboxResult,
      runSandboxPreview,
      runSandboxEnqueue,
      replayInSandbox,
      enterConsole,
      logout,
      refreshAll,
      refreshRuntime,
      patchSection,
      patchPlatform,
      bulkPlatforms,
      putFullConfig,
      rotateOneBotToken,
      deleteCacheItem,
      clearCache,
      clearCooldowns,
      unbanIP,
      reloadTLS,
      platformName,
    }),
    [
      theme,
      toggleTheme,
      booting,
      me,
      elevatedRemainingSec,
      route,
      sseState,
      config,
      revision,
      status,
      platforms,
      tasks,
      cache,
      bans,
      history,
      historyLoading,
      historyError,
      redirectBannerUrl,
      clearRedirectBanner,
      toasts,
      toast,
      lastEffect,
      fieldStates,
      getFieldState,
      sudoPrompt,
      requestSudoUnlock,
      confirmSudoPassword,
      cancelSudoPrompt,
      lockSudo,
      historyOpen,
      loadHistory,
      rollbackRevision,
      drawerPlatformId,
      sandboxUrl,
      sandboxTemplate,
      sandboxLoading,
      sandboxResult,
      runSandboxPreview,
      runSandboxEnqueue,
      replayInSandbox,
      enterConsole,
      logout,
      refreshAll,
      refreshRuntime,
      patchSection,
      patchPlatform,
      bulkPlatforms,
      putFullConfig,
      rotateOneBotToken,
      deleteCacheItem,
      clearCache,
      clearCooldowns,
      unbanIP,
      reloadTLS,
      platformName,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};
