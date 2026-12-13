<script setup lang="ts">
// =====================================================================
// KOMPONEN VERIFIKASI CLOUDFLARE TURNSTILE (TurnstileWidget.vue)
// - Membungkus widget anti-bot Cloudflare Turnstile dengan binding dua arah v-model (modelValue).
// - Otomatis memuat widget native di browser produksi, dengan fallback simulasi lokal jika offline.
// =====================================================================
import { Check, Loader2, RefreshCw, ShieldCheck } from 'lucide-vue-next';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    siteKey?: string;
    autoVerify?: boolean;
    label?: string;
  }>(),
  {
    modelValue: '',
    siteKey: '',
    autoVerify: false,
    label: 'Verifikasi bahwa Anda adalah manusia'
  }
);

const envSiteKey = (import.meta.env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY as string) || '';
const effectiveSiteKey = computed(() => props.siteKey || envSiteKey || '0x4AAAAAAGjuIe_0G4eSLjdp');
const isDevMode = import.meta.env.DEV;

const emit = defineEmits<{
  (e: 'update:modelValue', token: string): void;
  (e: 'success', token: string): void;
  (e: 'reset'): void;
}>();

const containerRef = ref<HTMLElement | null>(null);
const widgetId = ref<string | null>(null);
const isNativeTurnstileActive = ref(false);
const nativeLoadError = ref(false);

// State mode lokal / offline simulation
const isVerifying = ref(false);
const isVerified = ref(Boolean(props.modelValue));
let lastEmittedValue = props.modelValue || '';

function resetNativeWidget(): boolean {
  if (isNativeTurnstileActive.value && widgetId.value && (window as any).turnstile) {
    try {
      nativeLoadError.value = false;
      isVerified.value = false;
      isVerifying.value = true;
      (window as any).turnstile.reset(widgetId.value);
      return true;
    } catch {
      isVerifying.value = false;
      return false;
    }
  }
  return false;
}

function retryNativeTurnstile() {
  nativeLoadError.value = false;
  if (widgetId.value && (window as any).turnstile) {
    try {
      (window as any).turnstile.remove(widgetId.value);
    } catch {
      // ignore
    }
    widgetId.value = null;
  }
  if (!renderNativeTurnstile() && !isDevMode) {
    nativeLoadError.value = true;
  }
}

watch(
  () => props.modelValue,
  (newVal, oldVal) => {
    isVerified.value = Boolean(newVal);
    if (!newVal && oldVal && lastEmittedValue !== '') {
      isVerifying.value = false;
      resetNativeWidget();
    }
    lastEmittedValue = newVal || '';
  }
);

defineExpose({
  reset: () => resetNativeWidget()
});

let checkInterval: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  if (!renderNativeTurnstile()) {
    // Tunggu script Cloudflare async memuat jika belum siap di window
    let attempts = 0;
    checkInterval = setInterval(() => {
      attempts++;
      if (renderNativeTurnstile() || attempts > 25) {
        if (checkInterval) {
          clearInterval(checkInterval);
          checkInterval = null;
        }
        if (!widgetId.value) {
          if (isDevMode && props.autoVerify && !isVerified.value) {
            triggerOfflineVerification();
          } else if (!isDevMode) {
            nativeLoadError.value = true;
          }
        }
      }
    }, 150);
  }
});

onBeforeUnmount(() => {
  if (checkInterval) {
    clearInterval(checkInterval);
    checkInterval = null;
  }
  if (isNativeTurnstileActive.value && widgetId.value && (window as any).turnstile) {
    try {
      (window as any).turnstile.remove(widgetId.value);
    } catch {
      // ignore
    }
  }
});

function renderNativeTurnstile(): boolean {
  if (typeof window !== 'undefined' && (window as any).turnstile && containerRef.value) {
    if (widgetId.value) return true;
    try {
      isNativeTurnstileActive.value = true;
      isVerifying.value = true;
      widgetId.value = (window as any).turnstile.render(containerRef.value, {
        sitekey: effectiveSiteKey.value,
        callback: (token: string) => {
          nativeLoadError.value = false;
          isVerified.value = true;
          isVerifying.value = false;
          lastEmittedValue = token;
          emit('update:modelValue', token);
          emit('success', token);
        },
        'error-callback': () => {
          isVerifying.value = false;
          isVerified.value = false;
          lastEmittedValue = '';
          emit('update:modelValue', '');
          if (isDevMode) {
            isNativeTurnstileActive.value = false;
          } else {
            isNativeTurnstileActive.value = false;
            nativeLoadError.value = true;
          }
        },
        'expired-callback': () => {
          isVerified.value = false;
          isVerifying.value = false;
          lastEmittedValue = '';
          emit('update:modelValue', '');
          emit('reset');
          resetNativeWidget();
        }
      });
      return true;
    } catch {
      isNativeTurnstileActive.value = false;
      isVerifying.value = false;
      if (!isDevMode) {
        nativeLoadError.value = true;
      }
      return false;
    }
  }
  return false;
}

function handleBoxClick() {
  if (!isDevMode) {
    retryNativeTurnstile();
    return;
  }
  if (isVerifying.value || isVerified.value) return;
  triggerOfflineVerification();
}

function triggerOfflineVerification() {
  isVerifying.value = true;
  setTimeout(() => {
    isVerifying.value = false;
    isVerified.value = true;
    const token = 'cf-turnstile-verified-token-' + Date.now();
    lastEmittedValue = token;
    emit('update:modelValue', token);
    emit('success', token);
  }, 450); // delay realistis ~450ms
}

function handleReset(e: Event) {
  e.stopPropagation();
  isVerified.value = false;
  isVerifying.value = false;
  lastEmittedValue = '';
  emit('update:modelValue', '');
  emit('reset');
  resetNativeWidget();
}
</script>

<template>
  <div class="select-none my-1">
    <!-- Container untuk widget native Cloudflare Turnstile (jika script online) -->
    <div v-show="isNativeTurnstileActive" ref="containerRef" class="my-1"></div>
    <button
      v-if="isNativeTurnstileActive && !isVerified"
      type="button"
      @click="resetNativeWidget"
      class="text-[11px] text-primary hover:underline inline-flex items-center gap-1 mt-1 cursor-pointer"
    >
      <RefreshCw class="w-3 h-3" />
      <span>Muat ulang verifikasi Cloudflare</span>
    </button>

    <!-- Status Error Production jika script/widget Turnstile gagal dimuat -->
    <div
      v-if="nativeLoadError && !isDevMode"
      @click="retryNativeTurnstile"
      class="bg-amber-50 border border-amber-300 rounded-sm p-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-amber-100/70 transition-colors shadow-xs"
      title="Klik untuk memuat ulang Cloudflare Turnstile"
    >
      <div class="flex items-center gap-2.5 text-xs text-amber-900">
        <RefreshCw class="w-4 h-4 shrink-0 text-amber-700" />
        <div>
          <div class="font-semibold">Verifikasi Cloudflare gagal dimuat.</div>
          <div class="text-[10px] text-amber-800">Klik di sini untuk memuat ulang widget keamanan.</div>
        </div>
      </div>
      <span class="text-[10px] font-bold text-amber-900 uppercase shrink-0">Muat Ulang</span>
    </div>

    <!-- Interactive Offline / Standalone Cloudflare Widget (khusus mode pengembangan lokal) -->
    <div
      v-show="!isNativeTurnstileActive && isDevMode"
      @click="handleBoxClick"
      class="bg-surface border border-border rounded-sm p-3 flex items-center justify-between gap-3 transition-all cursor-pointer hover:border-ink/40 shadow-xs"
      :class="{
        'border-emerald-600/40 bg-emerald-50/20': isVerified,
        'pointer-events-none': isVerifying
      }"
      title="Klik untuk verifikasi Cloudflare Turnstile"
    >
      <div class="flex items-center gap-3">
        <!-- Checkbox / Spinner / Checkmark Box -->
        <div
          class="w-6 h-6 rounded-xs border flex items-center justify-center transition-all bg-canvas shrink-0"
          :class="[
            isVerified
              ? 'bg-emerald-600 border-emerald-600 text-white'
              : isVerifying
              ? 'border-primary'
              : 'border-ink/30 hover:border-ink'
          ]"
        >
          <Check v-if="isVerified" class="w-4 h-4 stroke-[3]" />
          <Loader2 v-else-if="isVerifying" class="w-4 h-4 text-primary animate-spin" />
        </div>

        <div>
          <div class="text-xs font-semibold text-ink flex items-center gap-1.5">
            <span>{{ isVerified ? 'Verifikasi Manusia Berhasil' : label }}</span>
          </div>
          <div class="text-[10px] text-ink-muted flex items-center gap-1">
            <span>Cloudflare Turnstile</span>
            <span>·</span>
            <span class="text-emerald-700 font-medium">Bekerja Offline / Lokal</span>
          </div>
        </div>
      </div>

      <!-- Cloudflare Branding & Status -->
      <div class="flex flex-col items-end shrink-0">
        <div class="flex items-center gap-1 text-[#F38020] font-bold text-[11px]">
          <ShieldCheck class="w-4 h-4 text-[#F38020]" />
          <span class="tracking-tighter">CLOUDFLARE</span>
        </div>
        <div class="flex items-center gap-1.5 text-[9px] text-ink-muted">
          <span v-if="isVerified" @click="handleReset" class="hover:underline text-ink cursor-pointer flex items-center gap-0.5">
            <RefreshCw class="w-2.5 h-2.5" /> Ulangi
          </span>
          <span v-else>Privasi · Ketentuan</span>
        </div>
      </div>
    </div>
  </div>
</template>
