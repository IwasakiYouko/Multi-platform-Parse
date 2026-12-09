import React, { useEffect, useRef } from 'react';
import { ForcePasswordScreen, LoginScreen } from './components/AuthScreens';
import { HistoryDrawer } from './components/HistoryDrawer';
import { PlatformDrawer } from './components/PlatformDrawer';
import { Shell } from './components/Shell';
import { SudoModal } from './components/SudoModal';
import { MediaProxyPage } from './pages/MediaProxyPage';
import { OneBotPage } from './pages/OneBotPage';
import { OverviewPage } from './pages/OverviewPage';
import { PlatformsPage } from './pages/PlatformsPage';
import { SystemPage } from './pages/SystemPage';
import { TasksCachePage } from './pages/TasksCachePage';
import { AppProvider, useApp } from './store/AppContext';

const ToastRoot: React.FC = () => {
  const { toasts } = useApp();
  return (
    <div className="toast-root" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
};

const ConsoleRouter: React.FC = () => {
  const { booting, me, route, setDrawerPlatformId, setHistoryOpen, cancelSudoPrompt, sudoPrompt } = useApp();
  const backgroundRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = backgroundRef.current;
    if (el && 'inert' in el) {
      (el as HTMLElement & { inert: boolean }).inert = sudoPrompt.open;
    }
  }, [sudoPrompt.open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sudoPrompt.open) {
          cancelSudoPrompt();
        } else {
          setDrawerPlatformId('');
          setHistoryOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sudoPrompt.open, cancelSudoPrompt, setDrawerPlatformId, setHistoryOpen]);

  if (booting) {
    return (
      <main className="auth-screen">
        <div className="muted text-sm">正在加载 MultiParse 管理控制台…</div>
      </main>
    );
  }

  if (!me) {
    return (
      <>
        <ToastRoot />
        <LoginScreen />
      </>
    );
  }

  if (me.must_change_password) {
    return (
      <>
        <ToastRoot />
        <ForcePasswordScreen />
      </>
    );
  }

  const renderPage = () => {
    switch (route) {
      case 'overview':
        return <OverviewPage />;
      case 'tasks':
        return <TasksCachePage />;
      case 'platforms':
        return <PlatformsPage />;
      case 'onebot':
        return <OneBotPage />;
      case 'media':
        return <MediaProxyPage />;
      case 'system':
        return <SystemPage />;
    }
  };

  return (
    <>
      <ToastRoot />
      <div ref={backgroundRef} aria-hidden={sudoPrompt.open || undefined}>
        <Shell>{renderPage()}</Shell>
        <PlatformDrawer />
        <HistoryDrawer />
      </div>
      <SudoModal />
    </>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <ConsoleRouter />
  </AppProvider>
);

export default App;
