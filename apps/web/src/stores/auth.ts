import type { User } from '@menfessin-aja/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { apiFetch } from '../utils/api';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  const token = ref<string | null>(
    localStorage.getItem('token') || sessionStorage.getItem('token')
  );
  const isLoading = ref(false);

  const isAuthenticated = computed(() => Boolean(token.value && user.value));
  const isAdmin = computed(() => user.value?.role === 'admin');
  const isSuspended = computed(() => user.value?.status === 'suspended');

  function getActiveStorage(): Storage {
    if (sessionStorage.getItem('token') && !localStorage.getItem('token')) {
      return sessionStorage;
    }
    return localStorage;
  }

  function setAuth(newUser: User, newToken: string, remember?: boolean) {
    const shouldRemember =
      remember !== undefined
        ? remember
        : !sessionStorage.getItem('token') || Boolean(localStorage.getItem('token'));
    user.value = newUser;
    token.value = newToken;
    const targetStorage = shouldRemember ? localStorage : sessionStorage;
    const otherStorage = shouldRemember ? sessionStorage : localStorage;
    targetStorage.setItem('token', newToken);
    targetStorage.setItem('user', JSON.stringify(newUser));
    otherStorage.removeItem('token');
    otherStorage.removeItem('user');
  }

  function logout() {
    user.value = null;
    token.value = null;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('user');
    // Bersihkan seluruh cache voting / komentar mock yang tersimpan di browser
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('menfessinaja_') || k.startsWith('vote_'))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));
  }

  async function login(
    email: string,
    password: string,
    turnstile_token: string,
    rememberMe = true
  ) {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, turnstile_token })
      });
      if (!response?.data?.user || !response?.data?.token) {
        throw new Error(response?.error || response?.message || 'Email atau kata sandi tidak valid');
      }
      setAuth(response.data.user, response.data.token, rememberMe);
      return response.data.user;
    } finally {
      isLoading.value = false;
    }
  }

  async function requestRegisterOtp(params: {
    email: string;
    turnstile_token?: string;
    previous_otp_token?: string;
  }): Promise<{
    otp_token: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
  }> {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify(params)
      });
      if (!response?.data?.otp_token) {
        throw new Error(response?.error || response?.message || 'Gagal mengirim kode OTP ke email');
      }
      return response.data;
    } finally {
      isLoading.value = false;
    }
  }

  async function register(
    email: string,
    password: string,
    turnstile_token: string,
    otp_code?: string,
    otp_token?: string
  ) {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          turnstile_token,
          otp_code,
          otp_token
        })
      });
      if (!response?.data?.user || !response?.data?.token) {
        throw new Error(response?.error || response?.message || 'Registrasi gagal, coba gunakan email lain');
      }
      setAuth(response.data.user, response.data.token);
      return response.data.user;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchCurrentUser() {
    if (!token.value) return null;
    const activeStorage = getActiveStorage();
    const cached = activeStorage.getItem('user');
    if (cached) {
      try {
        user.value = JSON.parse(cached);
      } catch {}
    }
    try {
      const response = await apiFetch('/api/auth/me');
      user.value = response.data.user;
      activeStorage.setItem('user', JSON.stringify(response.data.user));
      return response.data.user;
    } catch (err: any) {
      if (err?.status === 401) {
        logout();
        return null;
      }
      return user.value;
    }
  }

  function initFromStorage() {
    const lsToken = localStorage.getItem('token');
    const lsUser = localStorage.getItem('user');
    const ssToken = sessionStorage.getItem('token');
    const ssUser = sessionStorage.getItem('user');
    const savedToken = lsToken || ssToken;
    const savedUser = lsToken ? lsUser : ssUser;
    if (savedToken && savedUser) {
      try {
        token.value = savedToken;
        user.value = JSON.parse(savedUser);
        // Validasi kesegaran sesi token ke backend
        fetchCurrentUser();
      } catch {
        logout();
      }
    }
  }

  async function requestEmailChangeOtp(
    newEmail: string,
    currentPassword: string
  ): Promise<{
    otp_token: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
  }> {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/profile/request-email-otp', {
        method: 'POST',
        body: JSON.stringify({ email: newEmail, current_password: currentPassword })
      });
      if (!response?.data?.otp_token) {
        throw new Error(response?.error || response?.message || 'Gagal mengirim kode OTP ke email baru');
      }
      return response.data;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateProfile(newEmail: string, otpCode: string, otpToken: string) {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ email: newEmail, otp_code: otpCode, otp_token: otpToken })
      });
      if (response.data?.user) {
        if (response.data.token) {
          setAuth(response.data.user, response.data.token);
        } else {
          user.value = response.data.user;
          localStorage.setItem('user', JSON.stringify(response.data.user));
        }
        return response.data.user;
      }
      throw new Error(response?.error || response?.message || 'Gagal memperbarui email akun');
    } finally {
      isLoading.value = false;
    }
  }

  async function requestPasswordResetOtp(params: {
    email: string;
    turnstile_token?: string;
    previous_otp_token?: string;
  }): Promise<{
    otp_token: string;
    expires_in_seconds: number;
    resend_cooldown_seconds: number;
  }> {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/forgot-password/request-otp', {
        method: 'POST',
        body: JSON.stringify(params)
      });
      if (!response?.data?.otp_token) {
        throw new Error(response?.error || response?.message || 'Gagal mengirim kode OTP pemulihan');
      }
      return response.data;
    } finally {
      isLoading.value = false;
    }
  }

  async function resetPassword(params: {
    email: string;
    otp_code: string;
    otp_token: string;
    new_password: string;
  }) {
    isLoading.value = true;
    try {
      return await apiFetch('/api/auth/forgot-password/reset', {
        method: 'POST',
        body: JSON.stringify(params)
      });
    } finally {
      isLoading.value = false;
    }
  }

  async function updatePassword(oldPassword: string, newPassword: string) {
    isLoading.value = true;
    try {
      const response = await apiFetch('/api/auth/password', {
        method: 'PUT',
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword })
      });
      if (response?.data?.token) {
        token.value = response.data.token;
        getActiveStorage().setItem('token', response.data.token);
      }
      return response;
    } finally {
      isLoading.value = false;
    }
  }

  return {
    user,
    token,
    isLoading,
    isAuthenticated,
    isAdmin,
    isSuspended,
    login,
    requestRegisterOtp,
    register,
    requestPasswordResetOtp,
    resetPassword,
    logout,
    fetchCurrentUser,
    initFromStorage,
    updateProfile,
    requestEmailChangeOtp,
    updatePassword
  };
});
