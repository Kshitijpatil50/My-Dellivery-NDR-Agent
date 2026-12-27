import { useCallback, useEffect, useState } from 'react';
import { ConsolePage } from './pages/ConsolePage';
import { CustomerChatPage } from './pages/CustomerChatPage';
import { LandingPage } from './pages/LandingPage';

export default function App() {
  const [path, setPath] = useState(() => window.location.pathname || '/');

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname) {
      window.history.pushState({}, '', nextPath);
      setPath(nextPath);
    }
  }, []);

  if (path === '/console' || path.startsWith('/console/')) {
    return <ConsolePage onNavigate={navigate} />;
  }

  const chatMatch = /^\/chat\/([^/]+)\/?$/.exec(path);
  if (chatMatch) {
    let convId = chatMatch[1];
    try {
      convId = decodeURIComponent(chatMatch[1]);
    } catch {
      // Keep raw segment so CustomerChatPage renders a clean "Conversation not found" error
    }
    return <CustomerChatPage conversationId={convId} onNavigate={navigate} />;
  }

  return <LandingPage onNavigate={navigate} />;
}
