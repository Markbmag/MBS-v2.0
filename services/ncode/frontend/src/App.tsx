import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Button, Flex, Spinner, Text } from '@chakra-ui/react';
import { Route, Routes, useLocation } from 'react-router-dom';
import axios from 'axios';
import { getToken, http, setToken, UNAUTHORIZED_EVENT } from './api';
import type { User } from './api';
import { queryClient } from './lib/queryClient';
import Login from './Login';
import { AppRoutes } from './routes';
import { WorkspaceProvider } from './workspace/WorkspaceProvider';
import { t, tn } from './i18n/index.ts';

// Public links and embeds (M8) open without signing in.
const PublicPage = lazy(() => import('./public/PublicPage'));
const SHARED = /^\/(public|embed)\//;

function SharedApp() {
  return (
    <Suspense fallback={<Flex minH="100vh" align="center" justify="center"><Spinner color="brand.300" size="xl" /></Flex>}>
      <Routes>
        <Route path="/public/:token" element={<PublicPage mode="public" />} />
        <Route path="/embed/:token" element={<PublicPage mode="embed" />} />
      </Routes>
    </Suspense>
  );
}

function App() {
  const shared = SHARED.test(useLocation().pathname);
  return shared ? <SharedApp /> : <SignedInApp />;
}

const EMBEDDED_MBS = import.meta.env.VITE_MBS_EMBEDDED === '1';

// Who was signed in last (K2): a phone that opens the app without a connection stays signed in and
// says it is offline, instead of showing the sign-in page. Forgotten on sign-out and expiry.
const LAST_USER_KEY = 'ncode_last_user';

function rememberUser(user: User | null) {
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // private mode: nothing remembered
  }
}

function rememberedUser(): User | null {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function SignedInApp() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [notice, setNotice] = useState('');
  const [workspacePassword, setWorkspacePassword] = useState('');
  const [workspaceError, setWorkspaceError] = useState('');
  const [workspaceAuthorized, setWorkspaceAuthorized] = useState(!EMBEDDED_MBS);

  // On start: is there a valid session? (Also works when the server has auth disabled.)
  useEffect(() => {
    let active = true;
    const loadEmbeddedUser = async () => {
      const session = await fetch('/api/workspace/session', { credentials: 'same-origin', cache: 'no-store' });
      if (!session.ok) throw new Error('Не удалось проверить сессию MBS');
      const status = await session.json() as { authorized: boolean };
      if (!active) return;
      setWorkspaceAuthorized(status.authorized);
      if (!status.authorized) return;
      const response = await http.get<User>('/api/auth/me');
      if (!active) return;
      rememberUser(response.data);
      setUser(response.data);
    };
    if (EMBEDDED_MBS) {
      loadEmbeddedUser()
        .catch((err: unknown) => {
          if (!active) return;
          setUser(null);
          setNotice(axios.isAxiosError(err) && err.response?.status === 401
            ? 'Сессия MBS завершена. Введите пароль сервисов.'
            : 'MBS Search is starting or unavailable. Try again in a moment.');
        })
        .finally(() => { if (active) setChecking(false); });
    } else {
      http.get<User>('/api/auth/me')
        .then((res) => { rememberUser(res.data); setUser(res.data); })
        .catch((err: unknown) => {
          const unreachable = !(axios.isAxiosError(err) && err.response);
          const last = unreachable && getToken() ? rememberedUser() : null;
          setUser(last);
          if (unreachable && !last) setNotice(t('The server is not reachable. Make sure the backend is running.'));
        })
        .finally(() => { if (active) setChecking(false); });
    }
    return () => { active = false; };
  }, []);

  const unlockMbsWorkspace = async (event: React.FormEvent) => {
    event.preventDefault();
    setWorkspaceError('');
    try {
      const response = await fetch('/api/workspace/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: workspacePassword }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'Не удалось открыть сервис MBS');
      }
      const me = await http.get<User>('/api/auth/me');
      rememberUser(me.data);
      setUser(me.data);
      setWorkspaceAuthorized(true);
      setWorkspacePassword('');
      setNotice('');
    } catch (error) {
      setWorkspaceError(error instanceof Error ? error.message : 'Не удалось открыть сервис MBS');
    }
  };

  // Any 401 from the API (expired session, password changed, user disabled)
  useEffect(() => {
    const handler = () => {
      queryClient.clear(); // never show one user's data to the next
      rememberUser(null);
      setUser(null);
      if (EMBEDDED_MBS) setWorkspaceAuthorized(false);
      setNotice(EMBEDDED_MBS ? 'Сессия MBS завершена. Введите пароль сервисов.' : t('Your session has expired. Please sign in again.'));
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handler);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handler);
  }, []);

  const logout = useCallback(async () => {
    // K4: Kanban changes made without a connection that are not sent yet would be lost
    const offline = await import('./kanban/offline');
    const waiting = await offline.waitingCount();
    if (waiting && !window.confirm(tn(waiting, '{n} change made without a connection is not sent yet. Sign out anyway? It will be lost.', '{n} changes made without a connection are not sent yet. Sign out anyway? They will be lost.'))) return;
    if (EMBEDDED_MBS) {
      try {
        await fetch('/api/workspace/session', { method: 'DELETE', credentials: 'same-origin' });
      } catch {
        // the local session is cleared anyway
      }
      setToken(null);
      rememberUser(null);
      queryClient.clear();
      await offline.forgetOfflineData();
      window.location.replace('/services');
      return;
    }
    try {
      await http.post('/api/auth/logout');
    } catch {
      // the local session is cleared anyway
    }
    setToken(null);
    rememberUser(null);
    queryClient.clear();
    await offline.forgetOfflineData(); // nothing of this person stays on a shared phone
    setUser(null);
    setNotice('');
  }, []);

  const handleLogout = useCallback(() => {
    void logout();
  }, [logout]);

  if (checking) {
    return (
      <Flex minH="100vh" align="center" justify="center">
        <Spinner color="brand.300" size="xl" />
      </Flex>
    );
  }

  if (!user) {
    if (EMBEDDED_MBS) {
      if (!workspaceAuthorized) {
        return (
          <Flex minH="100vh" align="center" justify="center" direction="column" gap={4} px={6}>
            <form onSubmit={unlockMbsWorkspace} style={{ width: 'min(100%, 360px)' }}>
              <Text fontSize="xl" fontWeight="bold" mb={3}>Доступ к сервисам MBS</Text>
              <input
                type="password"
                autoComplete="current-password"
                required
                value={workspacePassword}
                onChange={(event) => setWorkspacePassword(event.target.value)}
                placeholder="Пароль сервисов MBS"
                style={{ width: '100%', padding: '12px', borderRadius: '8px', marginBottom: '12px' }}
              />
              {(workspaceError || notice) && <Text role="alert" mb={3}>{workspaceError || notice}</Text>}
              <Button type="submit" width="100%">Открыть</Button>
            </form>
          </Flex>
        );
      }
      return (
        <Flex minH="100vh" align="center" justify="center" direction="column" gap={4} px={6}>
          <Text role="status" textAlign="center">{notice || t('MBS Search is starting or unavailable. Try again in a moment.')}</Text>
          <Button onClick={() => window.location.reload()}>{t('Retry')}</Button>
        </Flex>
      );
    }
    return (
      <Login
        onLoggedIn={(u) => {
          rememberUser(u);
          setUser(u);
        }}
        notice={notice}
      />
    );
  }

  return (
    <WorkspaceProvider user={user} onLogout={handleLogout}>
      <AppRoutes />
    </WorkspaceProvider>
  );
}

export default App;
