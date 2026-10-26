import { WorkspaceApp } from './workspaces.js';
import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import {
  AuthLayout,
  Button,
  Dialog,
  Input,
  Menu,
  StateIcon,
  AccountIcon,
} from '../../../packages/ui/src/index.js';
import { vi } from './i18n/vi.js';
import '../../../packages/ui/tokens/tokens.css';
import '../../../packages/ui/src/styles.css';
import './styles.css';

type CopyKey = keyof typeof vi;
function t(key: CopyKey, values: Record<string, string | number> = {}): string {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
    vi[key],
  );
}
function returnPath(path: string | null): string {
  return path?.startsWith('/') && !path.startsWith('//') && !/[\\\s]/.test(path)
    ? path
    : '/';
}
interface Result {
  ok?: boolean;
  code?: string;
  resendAt?: number;
  retryAt?: number;
  user?: { id: string; email: string };
}
async function api(path: string, body?: object): Promise<Result> {
  const response = await fetch(`/api/auth/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = (await response.json()) as Result | null;
  return { ...data, ok: response.ok };
}
const initial = new URL(window.location.href);
function App() {
  const [usingLink, setUsingLink] = useState(
    initial.pathname === '/login/verify',
  );
  const [email, setEmail] = useState(
    usingLink ? (initial.searchParams.get('email') ?? '') : '',
  );
  const [code, setCode] = useState(
    usingLink ? (initial.searchParams.get('code') ?? '') : '',
  );
  const [screen, setScreen] = useState<
    'email' | 'code' | 'invalid' | 'account' | 'allowlist'
  >(usingLink ? 'code' : 'email');
  const [account, setAccount] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [rateUntil, setRateUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [attempts, setAttempts] = useState(0);
  const [dead, setDead] = useState(false);
  const [menu, setMenu] = useState(false);
  const closeMenu = useCallback(() => {
    setMenu(false);
  }, []);
  const [confirmAll, setConfirmAll] = useState(false);
  useEffect(() => {
    // Remove the secret from address/history immediately; no GET verifies a code.
    if (usingLink) window.history.replaceState({}, '', '/login/verify');
    void api('get-session')
      .then((data) => {
        if (data.user) {
          setAccount(data.user.email);
          setScreen('account');
        }
      })
      .catch(() => {
        setError(t('common.offline'));
      })
      .finally(() => {
        setLoading(false);
      });
    const interval = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, []);
  const seconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const isRateError = rateUntil > now && !!error;
  async function send(event?: SyntheticEvent) {
    event?.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError(t('auth.login.error_invalid'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await api('login/start', { email: normalized });
      if (result.ok) {
        setUsingLink(false);
        setEmail(normalized);
        setResendAt(result.resendAt ?? Date.now() + 60_000);
        setNow(Date.now());
        setCode('');
        setAttempts(0);
        setDead(false);
        setScreen('code');
      } else if (result.code === 'SIGNUP_NOT_ALLOWED') setScreen('allowlist');
      else if (result.retryAt) {
        if (result.code === 'RATE_LIMITED') {
          setRateUntil(result.retryAt);
          setError(
            t('auth.login.error_rate_limited', {
              time: new Date(result.retryAt).toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Ho_Chi_Minh',
              }),
            }),
          );
        } else setResendAt(result.retryAt);
      } else
        setError(
          result.code === 'INVALID_EMAIL'
            ? t('auth.login.error_invalid')
            : t('common.retry'),
        );
    } catch {
      setError(t('common.offline'));
    } finally {
      setBusy(false);
    }
  }
  async function verify(event: SyntheticEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('sign-in/email-otp', { email, otp: code });
      if (result.ok) {
        setAccount(email);
        setScreen('account');
        const target = returnPath(initial.searchParams.get('returnTo'));
        window.history.replaceState({}, '', target);
      } else if (usingLink) setScreen('invalid');
      else if (result.code === 'OTP_EXPIRED') {
        setDead(true);
        setError(t('auth.code.error_expired'));
      } else if (result.code === 'TOO_MANY_ATTEMPTS' || attempts >= 4) {
        setDead(true);
        setError(t('auth.code.error_locked'));
      } else {
        setAttempts(attempts + 1);
        setError(t('auth.code.error_wrong', { n: 4 - attempts }));
      }
    } catch {
      setError(t('common.offline'));
    } finally {
      setBusy(false);
    }
  }
  async function logout(all = false) {
    setBusy(true);
    setError('');
    try {
      const result = await api(all ? 'revoke-sessions' : 'sign-out', {});
      if (!result.ok) {
        setError(t('common.retry'));
        return;
      }
      if (all) await api('sign-out', {});
      setScreen('email');
      setEmail('');
      setCode('');
      setAccount('');
      setMenu(false);
      setConfirmAll(false);
      window.history.replaceState({}, '', '/login');
    } catch {
      setError(t('common.offline'));
    } finally {
      setBusy(false);
    }
  }
  function changeEmail() {
    setUsingLink(false);
    setScreen('email');
    setRateUntil(0);
    setError('');
    setDead(false);
    setCode('');
    window.history.replaceState({}, '', '/login');
  }
  if (loading)
    return (
      <AuthLayout>
        <p role="status">{t('common.loading')}</p>
      </AuthLayout>
    );
  if (screen === 'account')
    return (
      <WorkspaceApp
        onExpired={() => {
          void logout();
        }}
        accountButton={
          <Button
            aria-expanded={menu}
            aria-haspopup="menu"
            onClick={() => {
              setMenu(!menu);
            }}
          >
            {t('auth.account.menu')}
          </Button>
        }
      >
        {menu && (
          <Menu label={t('auth.account.menu')} onClose={closeMenu}>
            <p>{account}</p>
            <hr />
            <Button
              role="menuitem"
              tone="danger"
              disabled={busy}
              onClick={() => {
                void logout();
              }}
            >
              <AccountIcon />
              {t('auth.account.logout')}
            </Button>
            <Button
              role="menuitem"
              tone="danger"
              onClick={() => {
                setConfirmAll(true);
                setMenu(false);
              }}
            >
              <AccountIcon all />
              {t('auth.account.logout_all')}
            </Button>
          </Menu>
        )}
        {error && <p role="alert">{error}</p>}
        {confirmAll && (
          <Dialog
            title={t('auth.account.logout_all_confirm_title')}
            onClose={() => {
              setConfirmAll(false);
            }}
          >
            <p>{t('auth.account.logout_all_confirm_body')}</p>
            <div className="actions">
              <Button
                disabled={busy}
                onClick={() => {
                  setConfirmAll(false);
                }}
              >
                {t('common.later')}
              </Button>
              <Button
                tone="danger"
                disabled={busy}
                onClick={() => {
                  void logout(true);
                }}
              >
                {t('auth.account.logout_all_confirm')}
              </Button>
            </div>
          </Dialog>
        )}
      </WorkspaceApp>
    );
  if (screen === 'invalid')
    return (
      <AuthLayout>
        <StateIcon kind="link" />
        <h1 className="title">{t('auth.link.invalid_title')}</h1>
        <p className="lead">{t('auth.link.invalid_body')}</p>
        <Button tone="primary" onClick={changeEmail}>
          {t('auth.link.back')}
        </Button>
      </AuthLayout>
    );
  if (screen === 'allowlist')
    return (
      <AuthLayout>
        <StateIcon kind="lock" />
        <div className="stack">
          <h1 className="title">{t('auth.allowlist.title')}</h1>
          <p className="lead">{t('auth.allowlist.body', { email })}</p>
        </div>
        <Button onClick={changeEmail}>{t('auth.code.change_email')}</Button>
      </AuthLayout>
    );
  return (
    <AuthLayout>
      {screen === 'code' && <StateIcon />}
      <div className="stack">
        <h1 className="title">
          {t(screen === 'email' ? 'auth.login.title' : 'auth.code.title')}
        </h1>
        <p className="lead">
          {screen === 'email'
            ? t('auth.login.subtitle')
            : t('auth.code.subtitle', { email })
                .split('**')
                .map((part, index) =>
                  index % 2 ? <strong key={index}>{part}</strong> : part,
                )}
        </p>
      </div>
      <form
        className="stack"
        noValidate
        onSubmit={(event) => {
          void (screen === 'email' ? send(event) : verify(event));
        }}
      >
        <div className="field">
          <label htmlFor="credential">
            {t(
              screen === 'email' ? 'auth.login.email_label' : 'auth.code.label',
            )}
          </label>
          {screen === 'email' ? (
            <Input
              id="credential"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              autoFocus
              aria-invalid={!!error && !isRateError}
              aria-describedby="field-error"
              onChange={(event) => {
                setEmail(event.target.value);
                setRateUntil(0);
                setError('');
              }}
            />
          ) : (
            <Input
              key="code"
              id="credential"
              className="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              autoFocus
              disabled={dead}
              aria-invalid={!!error && !isRateError}
              aria-describedby="field-error"
              onChange={(event) => {
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6));
              }}
            />
          )}
          <div className="below" id="field-error">
            {error && !isRateError && (
              <span className="error" role="alert">
                {error}
              </span>
            )}
          </div>
        </div>
        {isRateError && (
          <div className="notice warn" role="alert" id="rate-error">
            {error}
          </div>
        )}
        {dead ? (
          <Button
            tone="primary"
            disabled={busy || seconds > 0}
            onClick={() => {
              void send();
            }}
          >
            {t('auth.code.send_new')}
          </Button>
        ) : (
          <Button
            type="submit"
            tone="primary"
            disabled={
              busy || (screen === 'email' ? rateUntil > now : code.length !== 6)
            }
            aria-busy={busy}
            aria-describedby={isRateError ? 'rate-error' : undefined}
          >
            {busy
              ? t('auth.login.sending')
              : t(
                  screen === 'email' ? 'auth.login.submit' : 'auth.code.submit',
                )}
          </Button>
        )}
      </form>
      {screen === 'code' && (
        <>
          <div className="row-btns">
            <Button
              tone="ghost"
              disabled={busy || seconds > 0 || rateUntil > now}
              onClick={() => {
                void send();
              }}
            >
              {seconds > 0
                ? t('auth.code.resend_wait', { seconds })
                : t('auth.code.resend')}
            </Button>
            <Button tone="ghost" disabled={busy} onClick={changeEmail}>
              {t('auth.code.change_email')}
            </Button>
          </div>
          <p className="fine">{t('auth.code.hint_spam')}</p>
        </>
      )}
    </AuthLayout>
  );
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(<App />);
