function normalizeHttpBase(raw?: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^wss?:\/\//i.test(trimmed)) return trimmed.replace(/^ws/i, 'http');
  return `https://${trimmed.replace(/^\/+/, '')}`;
}

function normalizeWsBase(rawWs?: string, rawBackend?: string): string {
  const chosen = String(rawWs || '').trim() || String(rawBackend || '').trim();
  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';
  if (!chosen) {
    const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
    return `${isHttps ? 'wss:' : 'ws:'}//${host}/ws`;
  }
  const hasExplicitScheme = /^(wss?:\/\/|https?:\/\/)/i.test(chosen);
  const proto = chosen.toLowerCase().startsWith('ws://') || chosen.toLowerCase().startsWith('http://')
    ? (isHttps ? 'wss:' : 'ws:')
    : 'wss:';
  let cleaned = chosen.replace(/^(wss?:\/\/|https?:\/\/)+/i, '').replace(/^\/+|\/+$/g, '');
  if (!cleaned.endsWith('/ws') && !cleaned.includes('?')) {
    cleaned = `${cleaned}/ws`;
  }
  return `${hasExplicitScheme ? proto : 'wss:'}//${cleaned}`;
}

// Environment configuration with safe fallbacks
export const ENV_CONFIG = {
  CBE_ACCOUNT_NUMBER: (import.meta.env.VITE_CBE_ACCOUNT_NUMBER as string) || '',
  SUPPORT_EMAIL: (import.meta.env.VITE_SUPPORT_EMAIL as string) || 'support@oneworld.org',
  FOUNDER_NAME_AM: 'ዘበነ አስፍዬ',
  FOUNDER_NAME_EN: 'Zebene Asfye',
  CHAPA_PUBLIC_KEY: (import.meta.env.VITE_CHAPA_PUBLIC_KEY as string) || '',
  CHAPA_API_URL: (import.meta.env.VITE_CHAPA_API_URL as string) || 'https://api.chapa.co/v1',
  LEMONSQUEEZY_STORE_URL: (import.meta.env.VITE_LEMONSQUEEZY_STORE_URL as string) || '',
  OWC_PER_USD: 1000,
  ETB_PER_USD: Number(import.meta.env.VITE_ETB_PER_USD) || 120,
  ETB_PER_OWC: (Number(import.meta.env.VITE_ETB_PER_USD) || 120) / 1000,
  BACKEND_URL: normalizeHttpBase(import.meta.env.VITE_BACKEND_URL as string),
  WS_URL: (import.meta.env.VITE_WS_URL as string) || ''
};

export const getApiUrl = (endpoint: string): string => {
  const base = normalizeHttpBase(import.meta.env.VITE_BACKEND_URL as string);
  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return base ? `${base}${cleanEndpoint}` : cleanEndpoint;
};

export const getWsUrl = (): string => {
  return normalizeWsBase(
    import.meta.env.VITE_WS_URL as string,
    import.meta.env.VITE_BACKEND_URL as string
  );
};

let backendWarmed = false;
export const warmBackend = async (): Promise<boolean> => {
  if (backendWarmed) return true;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(getApiUrl('/api/health'), {
      method: 'GET',
      credentials: 'include',
      signal: controller.signal
    });
    clearTimeout(timer);
    if (res.ok) {
      backendWarmed = true;
      return true;
    }
  } catch {
    // Ignore warm-up network error; reconnect logic retries automatically
  }
  return false;
};
