<script setup lang="ts">
import TurnstileWidget from '@/components/common/TurnstileWidget.vue';
import { useAuthStore } from '@/stores/auth';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

type AuthViewMode = 'login' | 'forgot_request' | 'forgot_verify';
const viewMode = ref<AuthViewMode>('login');

// Login state
const email = ref('student@menfessinaja.ac.id');
const password = ref('password123');
const showPassword = ref(false);
const rememberMe = ref(true);
const turnstileToken = ref('');
const isSubmitting = ref(false);
const loginError = ref('');
const loginSuccess = ref('');

// Forgot Password OTP state
const forgotEmail = ref('');
const forgotTurnstileToken = ref('');
const resetOtpToken = ref('');
const otpDigits = ref<string[]>(['', '', '', '', '', '']);
const otpInputsRef = ref<(HTMLInputElement | null)[]>([]);
const newPassword = ref('');
const confirmNewPassword = ref('');
const showNewPassword = ref(false);
const isResendingOtp = ref(false);
const resendCountdown = ref(0);
let countdownInterval: ReturnType<typeof setInterval> | null = null;

function clearCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

function startResendCountdown(seconds = 60) {
  clearCountdown();
  resendCountdown.value = seconds;
  countdownInterval = setInterval(() => {
    if (resendCountdown.value > 0) {
      resendCountdown.value--;
    } else {
      clearCountdown();
    }
  }, 1000);
}

onMounted(() => {
  if (route.query.mode === 'forgot') {
    openForgotMode();
  }
});

onBeforeUnmount(() => {
  clearCountdown();
});

// Validation errors (Login)
const emailError = computed(() => {
  if (!email.value) return 'Email wajib diisi';
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.value.trim())) return 'Format email tidak valid (harus mengandung @ dan domain)';
  return '';
});

const passwordError = computed(() => {
  if (!password.value) return 'Kata sandi wajib diisi';
  if (password.value.length < 6) return 'Kata sandi minimal 6 karakter';
  return '';
});

const isFormValid = computed(() => {
  return !emailError.value && !passwordError.value && Boolean(turnstileToken.value);
});

// Validation errors (Forgot Password)
const forgotEmailError = computed(() => {
  if (!forgotEmail.value) return 'Email wajib diisi';
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(forgotEmail.value.trim())) return 'Format email tidak valid';
  return '';
});

const newPasswordError = computed(() => {
  if (!newPassword.value) return 'Kata sandi baru wajib diisi';
  if (newPassword.value.length < 8) return 'Kata sandi baru minimal 8 karakter';
  return '';
});

const confirmNewPasswordError = computed(() => {
  if (!confirmNewPassword.value) return 'Konfirmasi kata sandi wajib diisi';
  if (confirmNewPassword.value !== newPassword.value) return 'Konfirmasi kata sandi tidak cocok';
  return '';
});

const combinedOtp = computed(() => otpDigits.value.join(''));
const isOtpComplete = computed(() => /^\d{6}$/.test(combinedOtp.value));
const isResetSubmitValid = computed(() => {
  return isOtpComplete.value && !newPasswordError.value && !confirmNewPasswordError.value;
});

function setOtpInputRef(el: any, idx: number) {
  otpInputsRef.value[idx] = el as HTMLInputElement | null;
}

function handleOtpInput(idx: number, event: Event) {
  const input = event.target as HTMLInputElement;
  const digitsOnly = input.value.replace(/\D/g, '');
  if (!digitsOnly) {
    otpDigits.value[idx] = '';
    return;
  }
  if (digitsOnly.length > 1) {
    const chars = digitsOnly.slice(0, 6).split('');
    chars.forEach((ch, offset) => {
      if (idx + offset < 6) otpDigits.value[idx + offset] = ch;
    });
    const nextFocus = Math.min(5, idx + chars.length);
    otpInputsRef.value[nextFocus]?.focus();
    return;
  }
  otpDigits.value[idx] = digitsOnly;
  if (idx < 5) otpInputsRef.value[idx + 1]?.focus();
}

function handleOtpKeydown(idx: number, event: KeyboardEvent) {
  if (event.key === 'Backspace') {
    if (otpDigits.value[idx]) {
      otpDigits.value[idx] = '';
    } else if (idx > 0) {
      otpDigits.value[idx - 1] = '';
      otpInputsRef.value[idx - 1]?.focus();
    }
  } else if (event.key === 'ArrowLeft' && idx > 0) {
    otpInputsRef.value[idx - 1]?.focus();
  } else if (event.key === 'ArrowRight' && idx < 5) {
    otpInputsRef.value[idx + 1]?.focus();
  }
}

function handleOtpPaste(event: ClipboardEvent) {
  const pasted = event.clipboardData?.getData('text') || '';
  const digits = pasted.replace(/\D/g, '').slice(0, 6);
  if (!digits) return;
  event.preventDefault();
  for (let i = 0; i < 6; i++) {
    otpDigits.value[i] = digits[i] || '';
  }
  const focusIdx = Math.min(5, digits.length);
  otpInputsRef.value[focusIdx]?.focus();
}

function openForgotMode() {
  clearCountdown();
  loginError.value = '';
  loginSuccess.value = '';
  forgotEmail.value =
    email.value && !email.value.endsWith('@menfessinaja.ac.id') ? email.value.trim() : '';
  forgotTurnstileToken.value = '';
  resetOtpToken.value = '';
  otpDigits.value = ['', '', '', '', '', ''];
  newPassword.value = '';
  confirmNewPassword.value = '';
  viewMode.value = 'forgot_request';
}

function backToLogin(clearBanner = true) {
  clearCountdown();
  if (clearBanner) {
    loginError.value = '';
    loginSuccess.value = '';
  }
  turnstileToken.value = '';
  forgotTurnstileToken.value = '';
  viewMode.value = 'login';
  if (route.query.mode) {
    router.replace({ path: '/login' });
  }
}

async function handleRequestResetOtp() {
  if (forgotEmailError.value) {
    loginError.value = forgotEmailError.value;
    return;
  }
  if (!forgotTurnstileToken.value) {
    loginError.value = 'Silakan selesaikan verifikasi Cloudflare Turnstile terlebih dahulu';
    return;
  }

  loginError.value = '';
  loginSuccess.value = '';
  isSubmitting.value = true;

  try {
    const res = await authStore.requestPasswordResetOtp({
      email: forgotEmail.value.trim(),
      turnstile_token: forgotTurnstileToken.value
    });
    resetOtpToken.value = res.otp_token;
    otpDigits.value = ['', '', '', '', '', ''];
    viewMode.value = 'forgot_verify';
    loginSuccess.value = `Kode pemulihan 6 digit telah dikirim ke ${forgotEmail.value.trim()}.`;
    startResendCountdown(res.resend_cooldown_seconds || 60);

    await nextTick();
    otpInputsRef.value[0]?.focus();
  } catch (err: any) {
    loginError.value = err.message || 'Gagal mengirim kode OTP pemulihan kata sandi.';
    forgotTurnstileToken.value = '';
  } finally {
    isSubmitting.value = false;
  }
}

async function handleResendResetOtp() {
  if (resendCountdown.value > 0 || isResendingOtp.value || !resetOtpToken.value) return;

  loginError.value = '';
  loginSuccess.value = '';
  isResendingOtp.value = true;

  try {
    const res = await authStore.requestPasswordResetOtp({
      email: forgotEmail.value.trim(),
      previous_otp_token: resetOtpToken.value
    });
    resetOtpToken.value = res.otp_token;
    otpDigits.value = ['', '', '', '', '', ''];
    loginSuccess.value = 'Kode OTP baru telah dikirimkan ulang ke email Anda.';
    startResendCountdown(res.resend_cooldown_seconds || 60);

    await nextTick();
    otpInputsRef.value[0]?.focus();
  } catch (err: any) {
    loginError.value = err.message || 'Gagal mengirim ulang kode OTP.';
  } finally {
    isResendingOtp.value = false;
  }
}

async function handleConfirmResetPassword() {
  if (!isResetSubmitValid.value || isSubmitting.value) return;

  loginError.value = '';
  loginSuccess.value = '';
  isSubmitting.value = true;

  try {
    await authStore.resetPassword({
      email: forgotEmail.value.trim(),
      otp_code: combinedOtp.value,
      otp_token: resetOtpToken.value,
      new_password: newPassword.value
    });
    email.value = forgotEmail.value.trim();
    password.value = '';
    loginSuccess.value = 'Kata sandi berhasil diperbarui! Silakan masuk menggunakan kata sandi barumu.';
    backToLogin(false);
  } catch (err: any) {
    loginError.value = err.message || 'Gagal mengatur ulang kata sandi. Periksa kembali kode OTP Anda.';
  } finally {
    isSubmitting.value = false;
  }
}

async function handleLogin() {
  if (emailError.value) {
    loginError.value = emailError.value;
    return;
  }
  if (passwordError.value) {
    loginError.value = passwordError.value;
    return;
  }
  if (!turnstileToken.value) {
    loginError.value = 'Silakan selesaikan verifikasi Cloudflare Turnstile terlebih dahulu';
    return;
  }
  loginError.value = '';
  loginSuccess.value = '';
  isSubmitting.value = true;

  try {
    const user = await authStore.login(email.value.trim(), password.value, turnstileToken.value);
    if (user?.role === 'admin') {
      router.push('/admin');
    } else {
      router.push('/');
    }
  } catch (err: any) {
    loginError.value = err.message || 'Login gagal. Periksa kembali email dan kata sandi Anda.';
    turnstileToken.value = '';
  } finally {
    isSubmitting.value = false;
  }
}

function setPreset(type: 'member' | 'admin') {
  if (viewMode.value !== 'login') {
    backToLogin();
  }
  if (type === 'member') {
    email.value = 'student@menfessinaja.ac.id';
    password.value = 'password123';
  } else {
    email.value = 'admin@menfessinaja.ac.id';
    password.value = 'password123';
  }
  loginError.value = '';
  loginSuccess.value = '';
}
</script>

<template>
  <div class="py-4 sm:py-8 max-w-5xl mx-auto px-4">
    <!-- Back to Feed Link -->
    <div class="mb-6">
      <router-link
        to="/"
        class="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
      >
        <ArrowLeft class="w-3.5 h-3.5" />
        <span>Kembali ke linimasa utama</span>
      </router-link>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      <!-- Left Column: Branding / Philosophy -->
      <div class="lg:col-span-5 space-y-6">
        <div>
          <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight mb-3">
            Satu akun.<br />Tetap anonim.
          </h1>
          <p class="text-xs sm:text-sm text-ink-muted leading-relaxed">
            Akun digunakan untuk menjaga ruang ini tetap aman dan tertib, bukan untuk memajang identitasmu.
          </p>
        </div>

        <!-- Quote Box Editorial Style -->
        <div class="p-5 bg-surface border-l-4 border-primary text-ink text-xs sm:text-sm leading-relaxed rounded-r-sm space-y-2.5 shadow-xs">
          <p class="font-serif italic text-ink">
            "Di sini, ceritamu yang dikenal. Bukan namamu."
          </p>
          <p class="text-[11px] text-ink-muted">
            Identitas asli tidak tampil di feed publik. Tim moderator hanya meninjau akun jika melanggar pedoman komunitas.
          </p>
        </div>

        <!-- Demo Account Presets -->
        <div class="p-4 bg-surface border border-border rounded-sm space-y-2.5 text-xs">
          <span class="font-bold text-ink-muted text-[11px] uppercase tracking-wider block">
            Kredensial Demo Cepat:
          </span>
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              @click="setPreset('member')"
              class="px-2.5 py-2 border rounded-xs text-left transition-all hover:border-primary active:scale-98 cursor-pointer"
              :class="viewMode === 'login' && email.includes('student') ? 'bg-primary-soft border-primary text-primary font-bold' : 'bg-canvas border-border text-ink'"
            >
              <div class="font-bold text-[11px] flex items-center gap-1">
                <UserCheck class="w-3 h-3 text-primary" />
                <span>Akun Member</span>
              </div>
              <div class="text-[10px] text-ink-muted truncate">student@...</div>
            </button>

            <button
              type="button"
              @click="setPreset('admin')"
              class="px-2.5 py-2 border rounded-xs text-left transition-all hover:border-primary active:scale-98 cursor-pointer"
              :class="viewMode === 'login' && email.includes('admin') ? 'bg-primary-soft border-primary text-primary font-bold' : 'bg-canvas border-border text-ink'"
            >
              <div class="font-bold text-[11px] flex items-center gap-1">
                <ShieldCheck class="w-3 h-3 text-primary" />
                <span>Akun Admin</span>
              </div>
              <div class="text-[10px] text-ink-muted truncate">admin@...</div>
            </button>
          </div>
          <p class="text-[10px] text-ink-muted">Kata sandi: <span class="font-mono font-bold">password123</span></p>
        </div>
      </div>

      <!-- Right Column: Login or Forgot Password Card -->
      <div class="lg:col-span-7 bg-surface border border-border p-6 sm:p-8 rounded-sm shadow-xs space-y-5">
        <div>
          <div class="text-[11px] font-bold text-primary uppercase tracking-wider mb-1">
            {{
              viewMode === 'login'
                ? 'Autentikasi Pengguna'
                : viewMode === 'forgot_request'
                ? 'Langkah 1 dari 2 · Pemulihan Akun'
                : 'Langkah 2 dari 2 · Buat Kata Sandi Baru'
            }}
          </div>
          <h2 class="font-serif text-2xl text-ink font-normal">
            {{
              viewMode === 'login'
                ? 'Masuk ke Akun'
                : viewMode === 'forgot_request'
                ? 'Lupa Kata Sandi?'
                : 'Verifikasi OTP & Sandi Baru'
            }}
          </h2>
          <p class="text-xs text-ink-muted mt-1">
            {{
              viewMode === 'login'
                ? 'Silakan masukkan kredensial akunmu untuk melanjutkan obrolan.'
                : viewMode === 'forgot_request'
                ? 'Masukkan email akunmu yang terdaftar untuk menerima kode OTP 6 digit pemulihan kata sandi.'
                : 'Masukkan 6 digit kode dari emailmu beserta kata sandi baru yang ingin digunakan.'
            }}
          </p>
        </div>

        <!-- Alert Success Banner -->
        <div v-if="loginSuccess" class="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-sm flex items-start gap-2">
          <CheckCircle2 class="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{{ loginSuccess }}</span>
        </div>

        <!-- Alert Error Banner -->
        <div v-if="loginError" class="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm flex items-start gap-2">
          <AlertCircle class="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{{ loginError }}</span>
        </div>

        <!-- MODE 2: FORGOT PASSWORD - REQUEST OTP -->
        <form v-if="viewMode === 'forgot_request'" @submit.prevent="handleRequestResetOtp" class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-ink mb-1">
              Alamat Email Akun Terdaftar *
            </label>
            <div class="relative">
              <Mail class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="forgotEmail"
                type="email"
                required
                placeholder="nama@gmail.com atau email@kampus.ac.id"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="forgotEmail && forgotEmailError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="forgotEmail && forgotEmailError" class="text-[11px] text-red-600 mt-1">
              {{ forgotEmailError }}
            </p>
            <p v-else class="text-[10px] text-ink-muted mt-1">
              Kode OTP 6 digit akan dikirimkan dari <strong>noreply@menfessinaja.cloud</strong>.
            </p>
          </div>

          <div class="pt-1">
            <label class="block font-semibold text-ink mb-1.5 text-[11px]">
              Verifikasi Keamanan Manusia (Anti-Bot Cloudflare)
            </label>
            <TurnstileWidget key="forgot-turnstile" v-model="forgotTurnstileToken" />
          </div>

          <div class="space-y-2.5 pt-2">
            <button
              type="submit"
              :disabled="Boolean(forgotEmailError) || !forgotTurnstileToken || isSubmitting"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
              <KeyRound v-else class="w-3.5 h-3.5" />
              <span>{{ isSubmitting ? 'Mengirim Kode OTP...' : 'Kirim Kode OTP Reset Sandi' }}</span>
            </button>

            <button
              type="button"
              @click="backToLogin()"
              class="w-full py-2.5 px-4 bg-canvas border border-border hover:bg-surface-muted text-ink text-xs font-semibold rounded-sm transition-colors cursor-pointer"
            >
              Kembali ke Halaman Masuk
            </button>
          </div>
        </form>

        <!-- MODE 3: FORGOT PASSWORD - VERIFY 6-DIGIT OTP & SET NEW PASSWORD -->
        <form v-else-if="viewMode === 'forgot_verify'" @submit.prevent="handleConfirmResetPassword" class="space-y-4 text-xs">
          <div class="p-3 bg-canvas border border-border rounded-sm flex items-center justify-between gap-2">
            <div class="truncate">
              <span class="text-[11px] text-ink-muted block">Email pemulihan:</span>
              <span class="font-bold text-ink">{{ forgotEmail }}</span>
            </div>
            <button
              type="button"
              @click="openForgotMode"
              class="text-[11px] font-semibold text-primary hover:underline shrink-0 cursor-pointer"
            >
              Ganti Email
            </button>
          </div>

          <div>
            <label class="block font-semibold text-ink mb-2">
              Kode OTP 6 Digit *
            </label>
            <div class="grid grid-cols-6 gap-2 sm:gap-3" @paste="handleOtpPaste">
              <input
                v-for="(_, idx) in otpDigits"
                :key="idx"
                :ref="(el) => setOtpInputRef(el, idx)"
                :value="otpDigits[idx]"
                @input="handleOtpInput(idx, $event)"
                @keydown="handleOtpKeydown(idx, $event)"
                type="text"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                class="w-full h-12 sm:h-14 text-center font-mono text-lg sm:text-xl font-bold bg-canvas border border-border rounded-sm focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition-all text-ink"
              />
            </div>
            <div class="flex items-center justify-between mt-2 text-[11px]">
              <span class="text-ink-muted">Berlaku 5 menit (1x pakai).</span>
              <button
                type="button"
                @click="handleResendResetOtp"
                :disabled="resendCountdown > 0 || isResendingOtp"
                class="font-semibold inline-flex items-center gap-1"
                :class="
                  resendCountdown > 0 || isResendingOtp
                    ? 'text-ink-muted cursor-not-allowed'
                    : 'text-primary hover:underline cursor-pointer'
                "
              >
                <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isResendingOtp }" />
                <span>
                  {{
                    isResendingOtp
                      ? 'Mengirim ulang...'
                      : resendCountdown > 0
                      ? `Kirim ulang (${resendCountdown}d)`
                      : 'Kirim Ulang Kode'
                  }}
                </span>
              </button>
            </div>
          </div>

          <!-- New Password -->
          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="font-semibold text-ink">Kata Sandi Baru *</label>
              <button
                type="button"
                @click="showNewPassword = !showNewPassword"
                class="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                <EyeOff v-if="showNewPassword" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
                <span>{{ showNewPassword ? 'Sembunyikan' : 'Lihat' }}</span>
              </button>
            </div>
            <div class="relative">
              <Lock class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="newPassword"
                :type="showNewPassword ? 'text' : 'password'"
                required
                placeholder="Minimal 8 karakter"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="newPassword && newPasswordError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="newPassword && newPasswordError" class="text-[11px] text-red-600 mt-1">
              {{ newPasswordError }}
            </p>
          </div>

          <!-- Confirm New Password -->
          <div>
            <label class="block font-semibold text-ink mb-1">
              Ulangi Kata Sandi Baru *
            </label>
            <div class="relative">
              <Lock class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="confirmNewPassword"
                :type="showNewPassword ? 'text' : 'password'"
                required
                placeholder="Ketik ulang kata sandi baru"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="confirmNewPassword && confirmNewPasswordError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="confirmNewPassword && confirmNewPasswordError" class="text-[11px] text-red-600 mt-1">
              {{ confirmNewPasswordError }}
            </p>
          </div>

          <div class="space-y-2 pt-2">
            <button
              type="submit"
              :disabled="!isResetSubmitValid || isSubmitting"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
              <KeyRound v-else class="w-3.5 h-3.5" />
              <span>{{ isSubmitting ? 'Menyimpan Kata Sandi Baru...' : 'Simpan Kata Sandi Baru' }}</span>
            </button>

            <button
              type="button"
              @click="backToLogin()"
              class="w-full py-2 px-4 bg-canvas border border-border hover:bg-surface-muted text-ink text-xs font-semibold rounded-sm transition-colors cursor-pointer"
            >
              Batal & Kembali Masuk
            </button>
          </div>
        </form>

        <!-- MODE 1: STANDARD LOGIN FORM -->
        <form v-else @submit.prevent="handleLogin" class="space-y-4 text-xs">
          <!-- Email Input -->
          <div>
            <label class="block font-semibold text-ink mb-1">
              Alamat Email Kampus / Pribadi *
            </label>
            <div class="relative">
              <Mail class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="email"
                type="email"
                required
                placeholder="nama@gmail.com atau email@kampus.ac.id"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="email && emailError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="email && emailError" class="text-[11px] text-red-600 mt-1">
              {{ emailError }}
            </p>
          </div>

          <!-- Password Input -->
          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="font-semibold text-ink">Kata Sandi *</label>
              <button
                type="button"
                @click="showPassword = !showPassword"
                class="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
              >
                <EyeOff v-if="showPassword" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
                <span>{{ showPassword ? 'Sembunyikan' : 'Lihat' }}</span>
              </button>
            </div>
            <div class="relative">
              <Lock class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="password"
                :type="showPassword ? 'text' : 'password'"
                required
                placeholder="Minimal 6 karakter"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="password && passwordError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="password && passwordError" class="text-[11px] text-red-600 mt-1">
              {{ passwordError }}
            </p>
          </div>

          <!-- Remember Me & Forgot Password -->
          <div class="flex items-center justify-between text-xs pt-1">
            <label class="flex items-center gap-2 cursor-pointer select-none text-ink">
              <input v-model="rememberMe" type="checkbox" class="accent-primary rounded-xs" />
              <span>Ingat saya di perangkat ini</span>
            </label>
            <button
              type="button"
              @click="openForgotMode"
              class="text-primary hover:underline font-semibold transition-colors text-[11px] cursor-pointer"
            >
              Lupa kata sandi?
            </button>
          </div>

          <!-- Cloudflare Turnstile Human-Check -->
          <div class="pt-2">
            <label class="block font-semibold text-ink mb-1.5 text-[11px]">
              Verifikasi Keamanan Manusia (Anti-Bot Cloudflare)
            </label>
            <TurnstileWidget key="login-turnstile" v-model="turnstileToken" />
          </div>

          <!-- Submit Button -->
          <div class="pt-2">
            <button
              type="submit"
              :disabled="!isFormValid || isSubmitting"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting || (!turnstileToken && email && password)" class="w-3.5 h-3.5 animate-spin" />
              <span>
                {{
                  isSubmitting
                    ? 'Memproses Masuk...'
                    : !turnstileToken
                    ? 'Menunggu Verifikasi Cloudflare...'
                    : 'Masuk ke Akun'
                }}
              </span>
              <ArrowRight v-if="turnstileToken && !isSubmitting" class="w-3.5 h-3.5" />
            </button>
            <p v-if="!turnstileToken && email && password" class="text-[10px] text-ink-muted text-center mt-1.5 flex items-center justify-center gap-1">
              <span>Selesaikan verifikasi Cloudflare Turnstile di atas untuk melanjutkan.</span>
            </p>
          </div>
        </form>

        <!-- Switch to Register Screen Banner -->
        <div class="border-t border-border pt-4 text-center text-xs text-ink-muted space-y-2">
          <p>
            Belum memiliki akun di Menfessin Aja?
          </p>
          <router-link
            to="/register"
            class="inline-flex items-center gap-1.5 font-bold text-primary hover:underline"
          >
            <span>Daftar akun baru di sini</span>
            <ArrowRight class="w-3.5 h-3.5" />
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>
