import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { Landing } from './Landing';
import '@fontsource-variable/archivo/standard.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/400-italic.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './index.css';

export const APP_PATH = '/app';

function usePathname(): string {
  const [pathname, setPathname] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return pathname;
}

export function navigate(path: string) {
  if (window.location.pathname === path) return;
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0 });
}

function Root() {
  const pathname = usePathname();
  // /app?tab=storefront and /app?tab=cli open the war room on that tab, so a tab can be linked to.
  const [initialTab, setInitialTab] = useState<'WAR_ROOM' | 'STOREFRONT' | 'CLI_TERMINAL'>(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    return tab === 'storefront' ? 'STOREFRONT' : tab === 'cli' ? 'CLI_TERMINAL' : 'WAR_ROOM';
  });

  const isApp = pathname === APP_PATH || pathname.startsWith(`${APP_PATH}/`);
  if (isApp) {
    return <App initialTab={initialTab} onHome={() => navigate('/')} />;
  }
  return (
    <Landing
      onLaunchWarRoom={(tab = 'WAR_ROOM') => {
        setInitialTab(tab);
        navigate(APP_PATH);
      }}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
