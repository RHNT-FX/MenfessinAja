export interface FetchOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
}

export async function apiFetch<T = any>(endpoint: string, options: FetchOptions = {}): Promise<T> {
  let url = endpoint.startsWith('http') ? endpoint : endpoint;

  if (options.params) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(options.params)) {
      if (value !== undefined) {
        searchParams.append(key, String(value));
      }
    }
    const queryString = searchParams.toString();
    if (queryString) {
      url += (url.includes('?') ? '&' : '?') + queryString;
    }
  }

  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const response = await fetch(url, {
      ...options,
      headers
    });

    if (response.ok) {
      const data = await response.json().catch(() => ({}));
      return data as T;
    }

    const skipUnauthorizedEviction =
      url.includes('/api/auth/login') ||
      url.includes('/api/auth/password') ||
      url.includes('/api/auth/profile/request-email-otp');
    if (response.status === 401 && token && !skipUnauthorizedEviction && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('menfess:auth-unauthorized'));
    }

    const errData = await response.json().catch(() => ({}));
    const message = errData.message || errData.error || `Permintaan gagal (${response.status})`;
    const err = new Error(message) as Error & { status?: number };
    err.status = response.status;
    throw err;
  } catch (err: any) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Terjadi kesalahan koneksi ke peladen');
  }
}
