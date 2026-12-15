/**
 * Way2Better React Form Security Helper
 *
 * Fetches server-signed formSessionToken & public Turnstile config from /api/email-otp/config
 * and loads/renders Cloudflare Turnstile widgets when enabled.
 */

export interface FormSecurityConfig {
  sessionId: string;
  formSessionToken: string;
  turnstileEnabled: boolean;
  turnstileSiteKey: string | null;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          action?: string;
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<boolean> | null = null;

export function loadTurnstileScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.turnstile) return Promise.resolve(true);
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.turnstile));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

export async function fetchFormSecurityConfig(
  formType: string,
  sessionId?: string
): Promise<FormSecurityConfig> {
  const fallbackSession =
    sessionId || `w2b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  try {
    const params = new URLSearchParams({ formType, sessionId: fallbackSession });
    const res = await fetch(`/api/email-otp/config?${params.toString()}`);
    const data = await res.json();
    if (res.ok && data?.success) {
      return {
        sessionId: data.sessionId || fallbackSession,
        formSessionToken: data.formSessionToken || '',
        turnstileEnabled: Boolean(data.turnstile?.enabled && data.turnstile?.siteKey),
        turnstileSiteKey: data.turnstile?.siteKey || null
      };
    }
  } catch {
    // Fallback if offline
  }
  return {
    sessionId: fallbackSession,
    formSessionToken: '',
    turnstileEnabled: false,
    turnstileSiteKey: null
  };
}
