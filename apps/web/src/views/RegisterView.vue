<script setup lang="ts">
// =====================================================================
// HALAMAN REGISTRASI & VERIFIKASI OTP EMAIL (RegisterView.vue)
// - Layout Grid 12-kolom (lg:grid-cols-12): informasi privasi di kiri & kartu formulir di kanan.
// - Pendaftaran dinamis 2 tahap: input data + Turnstile -> verifikasi 6 kotak kode OTP via email Resend.
// =====================================================================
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
  UserPlus
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';

const router = useRouter();
const authStore = useAuthStore();

// Register Form State
const step = ref<'form' | 'otp'>('form');
const email = ref('');
const password = ref('');
const confirmPassword = ref('');
const showPassword = ref(false);
const agreePolicy = ref(true);
const turnstileToken = ref('');
const isSubmitting = ref(false);
const isResending = ref(false);
const isRedirecting = ref(false);
const regError = ref('');
const regSuccess = ref('');

// OTP Verification State
const otpToken = ref('');
const otpDigits = ref<string[]>(['', '', '', '', '', '']);
const otpInputsRef = ref<(HTMLInputElement | null)[]>([]);
const resendCountdown = ref(0);
let countdownInterval: ReturnType<typeof setInterval> | null = null;
let redirectTimer: ReturnType<typeof setTimeout> | null = null;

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

onBeforeUnmount(() => {
  clearCountdown();
  if (redirectTimer) {
    clearTimeout(redirectTimer);
    redirectTimer = null;
  }
});

// Real-time Validations
const emailError = computed(() => {
  if (!email.value) return 'Email wajib diisi';
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email.value.trim())) return 'Format email tidak valid (harus mengandung @ dan nama domain)';
  return '';
});

const passwordError = computed(() => {
  if (!password.value) return 'Kata sandi wajib diisi';
  if (password.value.length < 8) return 'Kata sandi minimal 8 karakter';
  return '';
});

const confirmPasswordError = computed(() => {
  if (!confirmPassword.value) return 'Konfirmasi kata sandi wajib diisi';
  if (confirmPassword.value !== password.value) return 'Konfirmasi kata sandi tidak cocok dengan kata sandi di atas';
  return '';
});

const isFormValid = computed(() => {
  return (
    !emailError.value &&
    !passwordError.value &&
    !confirmPasswordError.value &&
    agreePolicy.value &&
    Boolean(turnstileToken.value)
  );
});

const combinedOtp = computed(() => otpDigits.value.join(''));
const isOtpComplete = computed(() => /^\d{6}$/.test(combinedOtp.value));

function setOtpInputRef(el: any, idx: number) {
  otpInputsRef.value[idx] = el as HTMLInputElement | null;
}

function handleOtpInput(idx: number, event: Event) {
  const input = event.target as HTMLInputElement;
  const digitsOnly = input.value.replace(/\D/g, '');

  if (!digitsOnly) {
    otpDigits.value[idx] = '';
    input.value = '';
    return;
  }

  // Jika pengguna mengetik/auto-fill beberapa angka sekaligus pada satu kotak
  if (digitsOnly.length > 1) {
    const chars = digitsOnly.slice(0, 6).split('');
    chars.forEach((ch, offset) => {
      if (idx + offset < 6) {
        otpDigits.value[idx + offset] = ch;
      }
    });
    input.value = otpDigits.value[idx] || '';
    const nextFocus = Math.min(5, idx + chars.length);
    otpInputsRef.value[nextFocus]?.focus();
    return;
  }

  otpDigits.value[idx] = digitsOnly;
  input.value = digitsOnly;
  if (idx < 5) {
    otpInputsRef.value[idx + 1]?.focus();
  }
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

async function handleRequestOtp() {
  if (emailError.value) {
    regError.value = emailError.value;
    return;
  }
  if (passwordError.value) {
    regError.value = passwordError.value;
    return;
  }
  if (confirmPasswordError.value) {
    regError.value = confirmPasswordError.value;
    return;
  }
  if (!agreePolicy.value) {
    regError.value = 'Anda wajib menyetujui Pedoman Komunitas & Kebijakan Privasi';
    return;
  }
  if (!turnstileToken.value) {
    regError.value = 'Silakan selesaikan verifikasi Cloudflare Turnstile';
    return;
  }

  regError.value = '';
  regSuccess.value = '';
  isSubmitting.value = true;

  try {
    const res = await authStore.requestRegisterOtp({
      email: email.value.trim(),
      turnstile_token: turnstileToken.value
    });

    otpToken.value = res.otp_token;
    otpDigits.value = ['', '', '', '', '', ''];
    step.value = 'otp';
    regSuccess.value = `Kode verifikasi 6 digit telah dikirim ke ${email.value.trim()}. Cek kotak masuk (atau folder Spam).`;
    startResendCountdown(res.resend_cooldown_seconds || 60);

    await nextTick();
    otpInputsRef.value[0]?.focus();
  } catch (err: any) {
    regError.value = err.message || 'Gagal mengirim kode OTP. Silakan coba kembali.';
    // Token Turnstile bersifat sekali pakai; kosongkan agar user bisa verifikasi ulang bila terjadi error
    turnstileToken.value = '';
  } finally {
    isSubmitting.value = false;
  }
}

function isDeadOtpSessionError(msg: string): boolean {
  return /maksimal 5x|sudah pernah digunakan|tidak berlaku|ulangi verifikasi Cloudflare|telah berakhir|kedaluwarsa/i.test(
    msg
  );
}

function resetRegisterToTurnstileStep(reasonMsg: string) {
  clearCountdown();
  step.value = 'form';
  otpToken.value = '';
  otpDigits.value = ['', '', '', '', '', ''];
  turnstileToken.value = '';
  regSuccess.value = '';
  regError.value = `${reasonMsg} Silakan selesaikan verifikasi Cloudflare kembali untuk meminta OTP baru.`;
}

async function handleResendOtp() {
  if (resendCountdown.value > 0 || isResending.value || !otpToken.value) return;

  regError.value = '';
  regSuccess.value = '';
  isResending.value = true;

  try {
    const res = await authStore.requestRegisterOtp({
      email: email.value.trim(),
      previous_otp_token: otpToken.value
    });
    otpToken.value = res.otp_token;
    otpDigits.value = ['', '', '', '', '', ''];
    regSuccess.value = 'Kode OTP baru telah dikirimkan ulang ke email Anda.';
    startResendCountdown(res.resend_cooldown_seconds || 60);

    await nextTick();
    otpInputsRef.value[0]?.focus();
  } catch (err: any) {
    const msg = err.message || 'Gagal mengirim ulang kode OTP.';
    if (isDeadOtpSessionError(msg)) {
      resetRegisterToTurnstileStep(msg);
    } else {
      regError.value = msg;
    }
  } finally {
    isResending.value = false;
  }
}

function handleBackToForm() {
  clearCountdown();
  step.value = 'form';
  otpToken.value = '';
  otpDigits.value = ['', '', '', '', '', ''];
  turnstileToken.value = '';
  regError.value = '';
  regSuccess.value = '';
}

async function handleVerifyAndRegister() {
  if (!isOtpComplete.value || isSubmitting.value || isRedirecting.value) return;

  regError.value = '';
  regSuccess.value = '';
  isSubmitting.value = true;

  try {
    await authStore.register(
      email.value.trim(),
      password.value,
      '',
      combinedOtp.value,
      otpToken.value
    );
    clearCountdown();
    isRedirecting.value = true;
    regSuccess.value = 'Email terverifikasi & akun berhasil dibuat! Mengalihkan ke beranda...';
    redirectTimer = setTimeout(() => {
      router.push('/');
    }, 1000);
  } catch (err: any) {
    const msg = err.message || 'Verifikasi kode OTP gagal. Silakan periksa kembali kode Anda.';
    if (isDeadOtpSessionError(msg)) {
      resetRegisterToTurnstileStep(msg);
    } else {
      regError.value = msg;
    }
  } finally {
    isSubmitting.value = false;
  }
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
      <!-- Left Column: Information & Privacy Promise -->
      <div class="lg:col-span-5 space-y-6">
        <div>
          <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight mb-3">
            Bergabung.<br />Tanpa Mengorbankan Privasi.
          </h1>
          <p class="text-xs sm:text-sm text-ink-muted leading-relaxed">
            Daftarkan akunmu menggunakan email aktif untuk mulai menulis menfess, berdiskusi, jual-beli barang bekas, dan melapor barang hilang di kampus.
          </p>
        </div>

        <!-- Privacy Assurance Card -->
        <div class="p-5 bg-surface border border-border rounded-sm space-y-3.5 text-xs text-ink shadow-xs">
          <div class="font-bold text-ink flex items-center gap-2">
            <ShieldCheck class="w-4 h-4 text-emerald-700" />
            <span>Jaminan Privasi & Anonimitas</span>
          </div>
          <ul class="space-y-2 text-ink-muted text-[11px] leading-relaxed">
            <li class="flex items-start gap-2">
              <CheckCircle2 class="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>Email kamu hanya diverifikasi dengan kode OTP satu kali dan tidak pernah ditampilkan pada postingan publik.</span>
            </li>
            <li class="flex items-start gap-2">
              <CheckCircle2 class="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>Bebas menggunakan email aktif mana saja (Gmail, Yahoo, Outlook, maupun email kampus).</span>
            </li>
            <li class="flex items-start gap-2">
              <CheckCircle2 class="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
              <span>Kata sandi dienkripsi dengan standar industri (Bcrypt salt rounds 10).</span>
            </li>
          </ul>
        </div>
      </div>

      <!-- Right Column: Dedicated Register & OTP Card -->
      <div class="lg:col-span-7 bg-surface border border-border p-6 sm:p-8 rounded-sm shadow-xs space-y-5">
        <div>
          <div class="text-[11px] font-bold text-primary uppercase tracking-wider mb-1">
            {{ step === 'otp' ? 'Langkah 2 dari 2 · Verifikasi Email' : 'Langkah 1 dari 2 · Registrasi Anggota Baru' }}
          </div>
          <h2 class="font-serif text-2xl text-ink font-normal">
            {{ step === 'otp' ? 'Masukkan Kode OTP' : 'Bikin Akun Baru' }}
          </h2>
          <p class="text-xs text-ink-muted mt-1">
            {{
              step === 'otp'
                ? 'Kami baru saja mengirimkan 6 digit kode verifikasi dari noreply@menfessinaja.cloud.'
                : 'Isi formulir di bawah ini, lalu kami akan mengirimkan kode OTP 6 digit ke emailmu.'
            }}
          </p>
        </div>

        <!-- Success Banner -->
        <div v-if="regSuccess" class="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-sm flex items-start gap-2">
          <CheckCircle2 class="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <span>{{ regSuccess }}</span>
        </div>

        <!-- Error Alert Banner -->
        <div v-if="regError" class="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm flex items-start gap-2">
          <AlertCircle class="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
          <span>{{ regError }}</span>
        </div>

        <!-- STEP 2: 6-DIGIT OTP INPUT -->
        <form v-if="step === 'otp'" @submit.prevent="handleVerifyAndRegister" class="space-y-5 text-xs">
          <div class="p-3.5 bg-canvas border border-border rounded-sm flex items-center justify-between gap-2">
            <div class="truncate">
              <span class="text-[11px] text-ink-muted block">Dikirim ke alamat email:</span>
              <span class="font-bold text-ink">{{ email }}</span>
            </div>
            <button
              type="button"
              @click="handleBackToForm"
              class="text-[11px] font-semibold text-primary hover:underline shrink-0 cursor-pointer"
            >
              Ubah Email
            </button>
          </div>

          <div>
            <label class="block font-semibold text-ink mb-2">
              Kode Verifikasi 6 Digit *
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
            <p class="text-[11px] text-ink-muted mt-2">
              Kode berlaku selama <strong>5 menit</strong>. Kamu juga bisa langsung menempelkan (<em>paste</em>) 6 angka sekaligus.
            </p>
          </div>

          <div class="space-y-2.5 pt-1">
            <button
              type="submit"
              :disabled="!isOtpComplete || isSubmitting || isRedirecting"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
              <KeyRound v-else class="w-3.5 h-3.5" />
              <span>{{ isSubmitting ? 'Memverifikasi Kode OTP...' : 'Verifikasi & Aktifkan Akun' }}</span>
            </button>

            <div class="flex items-center justify-between pt-1 text-[11px]">
              <span class="text-ink-muted">Belum menerima email? Cek folder Spam/Promosi.</span>
              <button
                type="button"
                @click="handleResendOtp"
                :disabled="resendCountdown > 0 || isResending"
                class="font-semibold inline-flex items-center gap-1 transition-colors"
                :class="
                  resendCountdown > 0 || isResending
                    ? 'text-ink-muted cursor-not-allowed'
                    : 'text-primary hover:underline cursor-pointer'
                "
              >
                <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isResending }" />
                <span>
                  {{
                    isResending
                      ? 'Mengirim ulang...'
                      : resendCountdown > 0
                      ? `Kirim ulang (${resendCountdown}d)`
                      : 'Kirim Ulang Kode'
                  }}
                </span>
              </button>
            </div>
          </div>
        </form>

        <!-- STEP 1: FORM EMAIL & PASSWORD -->
        <form v-else @submit.prevent="handleRequestOtp" class="space-y-4 text-xs">
          <!-- Email Input -->
          <div>
            <label class="block font-semibold text-ink mb-1">
              Alamat Email Aktif *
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
            <p v-else class="text-[10px] text-ink-muted mt-1">
              Kode OTP 6 digit akan dikirim ke email ini. Identitas email tidak akan pernah dipublikasikan.
            </p>
          </div>

          <!-- Password Input -->
          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="font-semibold text-ink">Buat Kata Sandi *</label>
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
                placeholder="Minimal 8 karakter kombinasi huruf & angka"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="password && passwordError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="password && passwordError" class="text-[11px] text-red-600 mt-1">
              {{ passwordError }}
            </p>
            <p v-else-if="password.length >= 8" class="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-medium">
              <CheckCircle2 class="w-3 h-3" />
              <span>Panjang kata sandi memenuhi syarat</span>
            </p>
          </div>

          <!-- Confirm Password Input -->
          <div>
            <label class="block font-semibold text-ink mb-1">
              Ulangi Kata Sandi *
            </label>
            <div class="relative">
              <Lock class="w-4 h-4 absolute left-3 top-3 text-ink-muted" />
              <input
                v-model="confirmPassword"
                :type="showPassword ? 'text' : 'password'"
                required
                placeholder="Ketik ulang kata sandi yang sama persis"
                class="w-full pl-9 pr-3 py-2.5 bg-canvas border rounded-sm focus:outline-none transition-colors"
                :class="confirmPassword && confirmPasswordError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
            </div>
            <p v-if="confirmPassword && confirmPasswordError" class="text-[11px] text-red-600 mt-1">
              {{ confirmPasswordError }}
            </p>
            <p v-else-if="confirmPassword && !confirmPasswordError" class="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-medium">
              <CheckCircle2 class="w-3 h-3" />
              <span>Kata sandi cocok persis</span>
            </p>
          </div>

          <!-- Community Policy Checkbox -->
          <div class="pt-1">
            <label class="flex items-start gap-2.5 cursor-pointer select-none text-ink">
              <input v-model="agreePolicy" type="checkbox" class="accent-primary rounded-xs mt-0.5" />
              <span class="text-xs leading-relaxed text-ink-muted">
                Saya setuju dengan
                <router-link to="/pedoman" target="_blank" class="text-primary underline font-medium">Pedoman Komunitas</router-link>
                dan
                <router-link to="/privasi" target="_blank" class="text-primary underline font-medium">Kebijakan Privasi</router-link>
                Menfessin Aja (tidak melakukan doxxing, ujaran kebencian, atau penipuan).
              </span>
            </label>
          </div>

          <!-- Cloudflare Turnstile Human-Check -->
          <div class="pt-2">
            <label class="block font-semibold text-ink mb-1.5 text-[11px]">
              Verifikasi Keamanan Manusia (Anti-Bot Cloudflare)
            </label>
            <TurnstileWidget v-model="turnstileToken" />
          </div>

          <!-- Submit Button -->
          <div class="pt-2">
            <button
              type="submit"
              :disabled="!isFormValid || isSubmitting"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm transition-all flex items-center justify-center gap-2 shadow-xs disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting || (!turnstileToken && email && password)" class="w-3.5 h-3.5 animate-spin" />
              <UserPlus v-else-if="turnstileToken" class="w-3.5 h-3.5" />
              <span>
                {{
                  isSubmitting
                    ? 'Mengirim Kode OTP ke Email...'
                    : !turnstileToken
                    ? 'Menunggu Verifikasi Cloudflare...'
                    : 'Kirim Kode OTP Verifikasi'
                }}
              </span>
            </button>
            <p v-if="!turnstileToken && email && password" class="text-[10px] text-ink-muted text-center mt-1.5 flex items-center justify-center gap-1">
              <span>Selesaikan verifikasi Cloudflare Turnstile di atas untuk menerima kode OTP.</span>
            </p>
          </div>
        </form>

        <!-- Switch to Login Screen Banner -->
        <div class="border-t border-border pt-4 text-center text-xs text-ink-muted space-y-2">
          <p>
            Sudah memiliki akun terdaftar?
          </p>
          <router-link
            to="/login"
            class="inline-flex items-center gap-1.5 font-bold text-primary hover:underline"
          >
            <span>Masuk ke akunmu di sini</span>
            <ArrowRight class="w-3.5 h-3.5" />
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>
