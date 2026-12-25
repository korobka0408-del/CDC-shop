import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LogIn, UserPlus, X } from 'lucide-react';
import type { CustomerOrderSummary, CustomerProfile } from '../types';

interface GoogleCredentialResponse {
  credential?: string;
}

let googleGsiLoadPromise: Promise<void> | null = null;
function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleGsiLoadPromise) return googleGsiLoadPromise;
  googleGsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('gsi_load_error')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      googleGsiLoadPromise = null;
      reject(new Error('gsi_load_error'));
    };
    document.head.appendChild(script);
  });
  return googleGsiLoadPromise;
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

interface CustomerAuthModalProps {
  open: boolean;
  onClose: () => void;
  googleOAuthClientId: string;
  onAuthenticated: (token: string, customer: CustomerProfile, orders: CustomerOrderSummary[]) => void;
}

export function CustomerAuthModal({
  open,
  onClose,
  googleOAuthClientId,
  onAuthenticated,
}: CustomerAuthModalProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const googleBtnRef = useRef<HTMLDivElement>(null);
  const onAuthRef = useRef(onAuthenticated);
  const onCloseRef = useRef(onClose);
  onAuthRef.current = onAuthenticated;
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setShowPassword(false);
  }, [open, tab]);

  useEffect(() => {
    const cleanClientId = (googleOAuthClientId || '').trim();
    if (!open || !cleanClientId) {
      setGoogleReady(false);
      return;
    }
    let cancelled = false;
    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        const gsi = window.google?.accounts?.id;
        if (!gsi) return;
        gsi.initialize({
          client_id: cleanClientId,
          callback: async (response: GoogleCredentialResponse) => {
            if (!response.credential) {
              setError('Google не повернув дані авторизації. Спробуйте ще раз.');
              return;
            }
            setError(null);
            setGoogleSubmitting(true);
            try {
              const res = await fetch('/api/customer/google', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential: response.credential }),
              });
              const data = await res.json();
              if (!res.ok) {
                setError(data.error || 'Не вдалося увійти через Google.');
                return;
              }
              onAuthRef.current(
                data.token as string,
                data.customer as CustomerProfile,
                (data.orders || []) as CustomerOrderSummary[]
              );
              setPassword('');
              onCloseRef.current();
            } catch {
              setError('Помилка зʼєднання під час входу через Google.');
            } finally {
              setGoogleSubmitting(false);
            }
          },
          auto_select: false,
          cancel_on_tap_outside: true,
        });

        if (googleBtnRef.current) {
          googleBtnRef.current.innerHTML = '';
          gsi.renderButton(googleBtnRef.current, {
            theme: 'outline',
            size: 'large',
            type: 'standard',
            text: 'continue_with',
            shape: 'rectangular',
            logo_alignment: 'left',
            locale: 'uk',
            width: Math.min(380, googleBtnRef.current.clientWidth || 340),
          });
          setGoogleReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) setGoogleReady(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tab, googleOAuthClientId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = tab === 'register' ? '/api/customer/register' : '/api/customer/login';
      const payload =
        tab === 'register'
          ? { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), password }
          : { phone: phone.trim(), password };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Не вдалося авторизуватись.');
        return;
      }
      onAuthenticated(
        data.token as string,
        data.customer as CustomerProfile,
        (data.orders || []) as CustomerOrderSummary[]
      );
      setPassword('');
      onClose();
    } catch {
      setError('Помилка зʼєднання. Спробуйте ще раз.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Вхід або реєстрація покупця"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white rounded-xl border border-[#E2E6EC] shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold text-[#111827]">Особистий кабінет покупця</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити"
            className="p-2 -mr-2 text-[#5B6472] hover:text-[#111827] hover:bg-[#F3F4F6] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('login')}
              className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'login' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
              }`}
            >
              Вхід
            </button>
            <button
              type="button"
              onClick={() => setTab('register')}
              className={`py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                tab === 'register' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#4B5563]'
              }`}
            >
              Реєстрація
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {tab === 'register' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auth-first" className="block text-xs font-medium text-[#374151] mb-1">
                    Імʼя *
                  </label>
                  <input
                    id="auth-first"
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Іван"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label htmlFor="auth-last" className="block text-xs font-medium text-[#374151] mb-1">
                    Прізвище *
                  </label>
                  <input
                    id="auth-last"
                    type="text"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Петренко"
                    className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-phone" className="block text-xs font-medium text-[#374151] mb-1">
                Номер телефону *
              </label>
              <input
                id="auth-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+38 (067) 000-00-00"
                className="w-full px-3 py-2 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#374151] mb-1">
                Пароль *
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={tab === 'register' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'register' ? 'Мінімум 6 символів' : 'Введіть пароль'}
                  className="w-full px-3 py-2 pr-10 text-sm border border-[#D1D5DB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Приховати пароль' : 'Показати пароль'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#111827] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || googleSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
            >
              {tab === 'register' ? <UserPlus className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              <span>
                {submitting
                  ? 'Зачекайте...'
                  : tab === 'register'
                    ? 'Створити акаунт'
                    : 'Увійти в кабінет'}
              </span>
            </button>
          </form>

          <div className="relative flex items-center justify-center">
            <div className="absolute inset-x-0 border-t border-[#E2E6EC]" />
            <span className="relative bg-white px-3 text-[11px] font-medium text-[#64748B]">або</span>
          </div>

          <div className="space-y-2">
            {googleOAuthClientId.trim() ? (
              <div className="flex flex-col items-center">
                <div ref={googleBtnRef} className="w-full flex justify-center min-h-[40px]" />
                {!googleReady && !googleSubmitting && (
                  <button
                    type="button"
                    disabled
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-[#374151] bg-white border border-[#D1D5DB] rounded-lg opacity-70"
                  >
                    <GoogleIcon />
                    <span>Продовжити через Google</span>
                  </button>
                )}
                {googleSubmitting && (
                  <p className="text-xs text-[#1D4ED8] mt-1">Виконується вхід через Google...</p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setError(
                    'Вхід через Google тимчасово недоступний. Скористайтеся входом за телефоном та паролем.'
                  )
                }
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-medium text-[#374151] bg-white hover:bg-[#F9FAFB] border border-[#D1D5DB] rounded-lg cursor-pointer transition-colors"
              >
                <GoogleIcon />
                <span>Продовжити через Google</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
