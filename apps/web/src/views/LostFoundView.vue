<script setup lang="ts">
// =====================================================================
// HALAMAN LOST & FOUND (LostFoundView.vue)
// - Papan informasi barang hilang dan ditemukan berbasis Grid 12-kolom (xl:grid-cols-12).
// - Kiri (7 kolom): daftar kartu laporan (LostFoundCard.vue) dengan filter status & pencarian.
// - Kanan (5 kolom, sticky top-24): form laporan baru wajib No WA + Turnstile + kompresi WebP.
// - Klik tombol aksi ('Saya menemukan ini ↗' / 'Saya kehilangan ini ↗') langsung ke chat WhatsApp.
// =====================================================================
import AppSidebar from '@/components/layout/AppSidebar.vue';
import ImageCropperModal from '@/components/common/ImageCropperModal.vue';
import LostFoundCard from '@/components/lost-found/LostFoundCard.vue';
import ReportPostModal from '@/components/common/ReportPostModal.vue';
import SuspendedNoticeBanner from '@/components/common/SuspendedNoticeBanner.vue';
import TurnstileWidget from '@/components/common/TurnstileWidget.vue';
import { useAuthStore } from '@/stores/auth';
import { apiFetch } from '@/utils/api';
import {
  Crop,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  X
} from 'lucide-vue-next';
import type { CompressionResult } from '@/utils/imageCompressor';
import { normalizePostImage } from '@/utils/noImage';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';

interface LostFoundItem {
  id: string;
  user_id?: string;
  is_owner?: boolean;
  tipe: 'Ditemukan' | 'Hilang' | 'Selesai';
  tipeRaw: 'Ditemukan' | 'Hilang';
  title: string;
  location: string;
  time: string;
  createdAtMs: number;
  description: string;
  image: string;
  contactWa: string;
  actionText: string;
  isResolved: boolean;
}

const router = useRouter();
const authStore = useAuthStore();

const searchQuery = ref('');
const activeFilter = ref<'Semua' | 'Hilang' | 'Ditemukan' | 'Selesai'>('Semua');
const sortOrder = ref<'newest' | 'oldest'>('newest');
const isDesktopXl = ref(
  typeof window !== 'undefined' ? window.matchMedia('(min-width: 1280px)').matches : true
);
let desktopMediaQuery: MediaQueryList | null = null;
function handleDesktopMediaChange(e: MediaQueryListEvent) {
  isDesktopXl.value = e.matches;
}
const reportType = ref<'ditemukan' | 'hilang'>('ditemukan');

const formNamaBarang = ref('');
const formLokasi = ref('');
const formWaktu = ref('');
const formCiri = ref('');
const formWa = ref('');
const turnstileToken = ref('');
const isSubmitting = ref(false);
const isSubmitted = ref(false);
const formError = ref('');
const isMobileFormOpen = ref(false);

// Form Validations
const formNamaBarangError = computed(() => {
  if (!formNamaBarang.value.trim()) return 'Nama barang wajib diisi';
  if (formNamaBarang.value.trim().length < 3) return 'Nama barang minimal 3 karakter';
  return '';
});

const formLokasiError = computed(() => {
  if (!formLokasi.value.trim()) return 'Lokasi kejadian wajib diisi';
  if (formLokasi.value.trim().length < 3) return 'Lokasi minimal 3 karakter';
  return '';
});

const formCiriError = computed(() => {
  if (!formCiri.value.trim()) return 'Ciri-ciri & keterangan wajib diisi';
  if (formCiri.value.trim().length < 5) return 'Ciri-ciri minimal 5 karakter';
  return '';
});

function handleWaInput(e: Event) {
  const input = e.target as HTMLInputElement;
  const cleaned = input.value.replace(/\D/g, '').slice(0, 14);
  formWa.value = cleaned;
  input.value = cleaned;
}

const formWaError = computed(() => {
  if (!formWa.value.trim()) return 'Nomor WhatsApp wajib diisi';
  if (!/^08\d{8,12}$/.test(formWa.value) && !/^628\d{8,12}$/.test(formWa.value)) {
    return 'Nomor WA harus angka diawali 08/628 (10-14 digit)';
  }
  return '';
});

const isFormValid = computed(() => {
  return !formNamaBarangError.value && !formLokasiError.value && !formCiriError.value && !formWaError.value && Boolean(turnstileToken.value);
});

// WebP image compression & 1:1 cropper state (SRS 1.3.3 & NFR-001)
const imagePreview = ref('');
const imageCompressionInfo = ref<{ originalKb: number; compressedKb: number; reduction: number } | null>(null);
const rawImageFile = ref<File | null>(null);
const isCropModalOpen = ref(false);

function handleFileSelect(event: Event) {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = '';
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    alert('Mohon pilih berkas gambar yang valid (JPEG, PNG, atau WebP).');
    return;
  }
  rawImageFile.value = file;
  isCropModalOpen.value = true;
}

function handleCropConfirm(res: CompressionResult) {
  imagePreview.value = res.dataUrl;
  imageCompressionInfo.value = {
    originalKb: res.originalSizeKb,
    compressedKb: res.compressedSizeKb,
    reduction: res.reductionPercentage
  };
  isCropModalOpen.value = false;
}

function handleOpenRecrop() {
  if (rawImageFile.value) {
    isCropModalOpen.value = true;
  }
}

function removeImage() {
  imagePreview.value = '';
  imageCompressionInfo.value = null;
  rawImageFile.value = null;
  isCropModalOpen.value = false;
}

const reports = ref<LostFoundItem[]>([]);
const isLoading = ref(false);
const errorMsg = ref('');

onMounted(() => {
  if (typeof window !== 'undefined') {
    desktopMediaQuery = window.matchMedia('(min-width: 1280px)');
    isDesktopXl.value = desktopMediaQuery.matches;
    desktopMediaQuery.addEventListener('change', handleDesktopMediaChange);
  }
  loadReports();
});

onUnmounted(() => {
  if (desktopMediaQuery) {
    desktopMediaQuery.removeEventListener('change', handleDesktopMediaChange);
    desktopMediaQuery = null;
  }
});

async function loadReports() {
  isLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await apiFetch('/api/posts', {
      params: { kategori: 'lost_found', limit: 100 }
    });
    if (res.success && res.data?.items) {
      const nextReported = new Set<string>();
      reports.value = res.data.items.map((item: any) => {
        if (item.has_reported) {
          nextReported.add(item.id);
        }
        const isResolved = item.status === 'resolved' || item.extra_meta?.is_resolved;
        const tipeRaw: 'Ditemukan' | 'Hilang' =
          item.extra_meta?.tipe_laporan === 'hilang' ? 'Hilang' : 'Ditemukan';
        const tipe = isResolved ? 'Selesai' : tipeRaw;

        return {
          id: item.id,
          user_id: item.user_id || '',
          is_owner: Boolean(item.is_owner ?? (item.user_id && item.user_id === authStore.user?.id)),
          tipe,
          tipeRaw,
          title: item.extra_meta?.judul || 'Laporan Barang',
          location: item.extra_meta?.lokasi || 'Kampus',
          time: new Date(item.created_at).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          createdAtMs: new Date(item.created_at).getTime() || 0,
          description: item.teks_konten,
          image: normalizePostImage(item.media_url),
          contactWa: String(item.extra_meta?.whatsapp || ''),
          actionText: isResolved
            ? '✓ Sudah diselesaikan'
            : tipeRaw === 'Ditemukan'
            ? 'Saya kehilangan ini ↗'
            : 'Saya menemukan ini ↗',
          isResolved
        };
      });
      reportedItemIds.value = nextReported;
    }
  } catch (err: any) {
    errorMsg.value = err.message || 'Gagal memuat laporan';
  } finally {
    isLoading.value = false;
  }
}

const filteredReports = computed(() => {
  const list = reports.value.filter((r) => {
    const matchFilter = activeFilter.value === 'Semua' || r.tipe === activeFilter.value;
    const matchSearch =
      !searchQuery.value ||
      r.title.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      r.description.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      r.location.toLowerCase().includes(searchQuery.value.toLowerCase());
    return matchFilter && matchSearch;
  });
  return [...list].sort((a, b) =>
    sortOrder.value === 'newest' ? b.createdAtMs - a.createdAtMs : a.createdAtMs - b.createdAtMs
  );
});

async function handleSubmitReport() {
  if (!isFormValid.value) {
    formError.value = formNamaBarangError.value || formLokasiError.value || formCiriError.value || formWaError.value || 'Mohon lengkapi semua kolom wajib';
    return;
  }
  formError.value = '';

  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }

  isSubmitting.value = true;
  try {
    const res = await apiFetch('/api/posts/lost_found', {
      method: 'POST',
      body: JSON.stringify({
        judul: formNamaBarang.value,
        lokasi: formLokasi.value,
        tipe_laporan: reportType.value,
        deskripsi: formCiri.value + (formWaktu.value ? ` (Waktu: ${formWaktu.value})` : ''),
        whatsapp: formWa.value,
        media_url: imagePreview.value || undefined,
        turnstile_token: turnstileToken.value
      })
    });

    if (res.flagged) {
      if (res.suspended_review) {
        authStore.fetchCurrentUser();
      }
      formNamaBarang.value = '';
      formLokasi.value = '';
      formWaktu.value = '';
      formCiri.value = '';
      formWa.value = '';
      removeImage();
      isMobileFormOpen.value = false;
      alert(
        res.message ||
          'Laporan Anda terdeteksi memerlukan peninjauan oleh AI Moderator sebelum ditayangkan.'
      );
      return;
    }

    if (res.success && res.data) {
      const tipeRaw: 'Ditemukan' | 'Hilang' =
        reportType.value === 'ditemukan' ? 'Ditemukan' : 'Hilang';
      const newReport: LostFoundItem = {
        id: res.data.id,
        user_id: res.data.user_id || authStore.user?.id || '',
        is_owner: true,
        tipe: tipeRaw,
        tipeRaw,
        title: formNamaBarang.value,
        location: formLokasi.value,
        time: 'Hari ini · Baru saja',
        createdAtMs: new Date(res.data.created_at || Date.now()).getTime() || Date.now(),
        description: res.data.teks_konten,
        image: normalizePostImage(res.data.media_url || imagePreview.value),
        contactWa: String(res.data.extra_meta?.whatsapp || formWa.value),
        actionText:
          tipeRaw === 'Ditemukan' ? 'Saya kehilangan ini ↗' : 'Saya menemukan ini ↗',
        isResolved: false
      };
      reports.value.unshift(newReport);
      isSubmitted.value = true;
      isMobileFormOpen.value = false;

      // Reset form
      formNamaBarang.value = '';
      formLokasi.value = '';
      formWaktu.value = '';
      formCiri.value = '';
      formWa.value = '';
      removeImage();

      setTimeout(() => {
        isSubmitted.value = false;
      }, 3000);
    }
  } catch (err: any) {
    alert(err.message || 'Gagal mengirim laporan');
  } finally {
    turnstileToken.value = '';
    isSubmitting.value = false;
  }
}

function formatWaInternational(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

function buildWhatsappLink(item: LostFoundItem): string {
  const waInt = formatWaInternational(item.contactWa);
  if (!waInt) return '';
  const msg =
    item.tipeRaw === 'Hilang'
      ? `Halo, saya melihat laporan kehilangan '${item.title}' (${item.location}) di Menfessin Aja. Sepertinya saya menemukan barang tersebut.`
      : `Halo, saya melihat laporan penemuan '${item.title}' (${item.location}) di Menfessin Aja. Sepertinya barang tersebut milik saya yang hilang.`;
  return `https://wa.me/${waInt}?text=${encodeURIComponent(msg)}`;
}

function isOwnReport(item: LostFoundItem): boolean {
  return Boolean(
    authStore.isAuthenticated &&
      (item.is_owner === true ||
        (authStore.user?.id && item.user_id && item.user_id === authStore.user.id))
  );
}

async function handleResolve(item: LostFoundItem) {
  if (!isOwnReport(item)) return;
  try {
    const res = await apiFetch(`/api/posts/${item.id}/resolve`, {
      method: 'PUT'
    });
    if (res.success) {
      item.isResolved = true;
      item.tipe = 'Selesai';
      item.actionText = '✓ Sudah diselesaikan';
    }
  } catch (err: any) {
    alert(err.message || 'Gagal menandai laporan selesai');
  }
}

// Report Lost & Found Modal State
const isReportModalOpen = ref(false);
const reportingItem = ref<LostFoundItem | null>(null);
const reportedItemIds = ref<Set<string>>(new Set());

function openReportItem(item: LostFoundItem) {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  reportingItem.value = item;
  isReportModalOpen.value = true;
}

function handleItemReported(postId: string) {
  const next = new Set(reportedItemIds.value);
  next.add(postId);
  reportedItemIds.value = next;
}
</script>

<template>
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Left Sidebar (Sesuai Figma) -->
    <AppSidebar />

    <!-- Main Content Area -->
    <div class="flex-1 min-w-0 w-full">
      <!-- Header Section + Tombol Buat Laporan cepat di Mobile/Tablet (< xl) -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <div class="text-[11px] font-semibold text-ink-muted tracking-wider uppercase mb-1">
            LOST & FOUND / SALING BANTU
          </div>
          <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight">
            Dicari. Ditemukan. Pulang.
          </h1>
          <p class="text-xs sm:text-sm text-ink-muted mt-1.5">
            Ketinggalan bukan berarti hilang selamanya. Cek papan ini dulu.
          </p>
        </div>

        <button
          type="button"
          @click="isMobileFormOpen = true"
          class="xl:hidden bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-4 py-2.5 rounded-sm transition-all flex items-center justify-center gap-1.5 shrink-0 shadow-xs cursor-pointer"
        >
          <Plus class="w-4 h-4" />
          <span>Buat Laporan</span>
        </button>
      </div>

      <!-- Search Input Bar (Sesuai Figma) -->
      <div class="mb-5">
        <div class="relative w-full">
          <Search class="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Cari barang atau lokasi..."
            class="w-full pl-10 pr-4 py-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink placeholder:text-ink-muted transition-colors"
          />
        </div>
      </div>

      <!-- Filter Categories Tabs (Sesuai Figma) -->
      <div class="flex items-center gap-5 sm:gap-6 border-b border-border pb-2.5 mb-5 text-xs font-medium overflow-x-auto whitespace-nowrap">
        <button
          v-for="flt in ['Semua', 'Hilang', 'Ditemukan', 'Selesai']"
          :key="flt"
          @click="activeFilter = flt as any"
          class="pb-1 transition-colors"
          :class="activeFilter === flt ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
        >
          {{ flt }}
        </button>
      </div>

      <!-- 2-Column Layout: Reports List (Left) & Create Form (Right) (Sesuai Figma 09) -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <!-- Left: Reports Feed -->
        <div class="xl:col-span-7 space-y-4">
          <!-- Loading State -->
          <div v-if="isLoading" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
            <Loader2 class="w-5 h-5 animate-spin text-primary" />
            <span>Memuat papan barang hilang & ditemukan...</span>
          </div>

          <!-- Error State -->
          <div v-else-if="errorMsg" class="p-4 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm mb-4">
            {{ errorMsg }}
          </div>

          <template v-else>
            <div class="flex items-center justify-between text-xs text-ink-muted font-medium mb-2">
              <span>{{ filteredReports.length }} laporan aktif</span>
              <button
                type="button"
                @click="sortOrder = sortOrder === 'newest' ? 'oldest' : 'newest'"
                class="hover:text-ink flex items-center gap-1 cursor-pointer"
              >
                <span>{{ sortOrder === 'newest' ? 'Terbaru' : 'Terlama' }}</span>
                <span>{{ sortOrder === 'newest' ? '↓' : '↑' }}</span>
              </button>
            </div>

            <!-- Empty State -->
            <div v-if="filteredReports.length === 0" class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted">
              <p class="font-medium text-ink mb-1">Belum ada laporan barang di kategori ini.</p>
              <p>Jika kamu kehilangan atau menemukan barang di area kampus, buat laporan di form sebelah kanan.</p>
            </div>

            <!-- Daftar Kartu Laporan menggunakan komponen LostFoundCard -->
            <LostFoundCard
              v-for="item in filteredReports"
              :key="item.id"
              :item="item"
              :whatsapp-link="buildWhatsappLink(item)"
              :is-owner="isOwnReport(item)"
              :is-reported="reportedItemIds.has(item.id)"
              @resolve="handleResolve(item)"
              @report="openReportItem(item)"
              @image-error="item.image = ''"
            />
          </template>
        </div>

        <!-- Kanan: Form Buat Laporan (Modal/Bottom-Sheet di Mobile & Tablet, Panel Sticky di Desktop xl >= 1280px) -->
        <div
          :class="
            isMobileFormOpen
              ? 'fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4 xl:static xl:z-auto xl:bg-transparent xl:backdrop-blur-none xl:block xl:p-0 xl:col-span-5 xl:sticky xl:top-24'
              : 'hidden xl:block xl:col-span-5 xl:sticky xl:top-24'
          "
          @click.self="isMobileFormOpen = false"
        >
          <div class="bg-surface border border-border p-5 sm:p-6 rounded-t-md sm:rounded-sm shadow-2xl xl:shadow-xs w-full sm:max-w-lg xl:max-w-none max-h-[90vh] xl:max-h-none overflow-y-auto xl:overflow-visible relative">
            <button
              type="button"
              @click="isMobileFormOpen = false"
              class="xl:hidden absolute top-4 right-4 p-1 text-ink-muted hover:text-ink cursor-pointer"
              title="Tutup form"
            >
              <X class="w-5 h-5" />
            </button>
            <div class="mb-4 pr-8 xl:pr-0">
            <div class="text-[11px] font-semibold text-ink-muted tracking-wider uppercase mb-1">
              LAPORKAN SEKARANG
            </div>
            <h2 class="font-serif text-2xl text-ink font-normal">
              Kehilangan atau nemu barang?
            </h2>
            <p class="text-xs text-ink-muted mt-1 leading-relaxed">
              Tulis ciri yang jelas agar pemilik atau penemu mudah mengenali barang tersebut.
            </p>
          </div>

          <!-- Type Selector (Radio Toggle) -->
          <div class="grid grid-cols-2 gap-2 mb-4">
            <button
              type="button"
              @click="reportType = 'ditemukan'"
              class="py-2 px-3 text-xs font-bold rounded-sm border transition-colors flex items-center justify-center gap-1.5"
              :class="reportType === 'ditemukan' ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-ink hover:bg-surface-muted'"
            >
              <span>Saya menemukan</span>
            </button>
            <button
              type="button"
              @click="reportType = 'hilang'"
              class="py-2 px-3 text-xs font-bold rounded-sm border transition-colors flex items-center justify-center gap-1.5"
              :class="reportType === 'hilang' ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-ink hover:bg-surface-muted'"
            >
              <span>Saya kehilangan</span>
            </button>
          </div>

          <SuspendedNoticeBanner v-if="authStore.isSuspended" compact class="mb-3.5" />

          <form @submit.prevent="handleSubmitReport" class="space-y-3.5 text-xs">
            <!-- Alert Banner jika ada error validasi -->
            <div v-if="formError" class="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm">
              {{ formError }}
            </div>

            <div>
              <label class="block font-semibold text-ink mb-1">Nama Barang *</label>
              <input
                v-model="formNamaBarang"
                type="text"
                required
                placeholder="Contoh: Dompet cokelat, Kunci motor..."
                class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
                :class="formNamaBarang && formNamaBarangError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
              <p v-if="formNamaBarang && formNamaBarangError" class="text-[11px] text-red-500 mt-1">
                {{ formNamaBarangError }}
              </p>
            </div>

            <div>
              <label class="block font-semibold text-ink mb-1">Lokasi kejadian *</label>
              <input
                v-model="formLokasi"
                type="text"
                required
                placeholder="Contoh: Kantin gedung A, Ruang baca perpus..."
                class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
                :class="formLokasi && formLokasiError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
              <p v-if="formLokasi && formLokasiError" class="text-[11px] text-red-500 mt-1">
                {{ formLokasiError }}
              </p>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block font-semibold text-ink mb-1">Waktu (Opsional)</label>
                <input
                  v-model="formWaktu"
                  type="text"
                  placeholder="Contoh: Tadi siang 13.00"
                  class="w-full p-2.5 bg-surface border border-border rounded-sm focus:outline-none focus:border-ink"
                />
              </div>
              <div>
                <label class="block font-semibold text-ink mb-1">No WA Kontak *</label>
                <input
                  v-model="formWa"
                  @input="handleWaInput"
                  type="tel"
                  maxlength="20"
                  inputmode="numeric"
                  required
                  placeholder="081234567890"
                  class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none font-mono transition-colors"
                  :class="formWa && formWaError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
                />
                <p v-if="formWa && formWaError" class="text-[11px] text-red-500 mt-1">
                  {{ formWaError }}
                </p>
              </div>
            </div>

            <div>
              <label class="block font-semibold text-ink mb-1">Ciri-ciri & Keterangan Tambahan *</label>
              <textarea
                v-model="formCiri"
                rows="3"
                required
                placeholder="Ciri unik, warna, gantungan, atau tempat barang dititipkan..."
                class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
                :class="formCiri && formCiriError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              ></textarea>
              <p v-if="formCiri && formCiriError" class="text-[11px] text-red-500 mt-1">
                {{ formCiriError }}
              </p>
            </div>

            <!-- WebP Image Upload & 1:1 Crop Section (SRS 1.3.3 & NFR-001) -->
            <div>
              <label class="block font-semibold text-ink mb-1">Foto Barang 1:1 (Opsional)</label>
              <div v-if="imagePreview" class="relative w-full max-w-[220px] mx-auto aspect-square bg-canvas border border-border rounded-sm overflow-hidden mb-2">
                <img :src="imagePreview" alt="Preview WebP 1:1" class="w-full h-full object-cover" />
                <div class="absolute top-2 right-2 flex items-center gap-1.5">
                  <button
                    v-if="rawImageFile"
                    type="button"
                    @click="handleOpenRecrop"
                    class="px-2 py-1 bg-black/75 hover:bg-black text-white text-[10px] font-semibold rounded-xs flex items-center gap-1 transition-colors cursor-pointer"
                    title="Atur ulang posisi crop 1:1"
                  >
                    <Crop class="w-3 h-3" />
                    <span>Crop</span>
                  </button>
                  <button
                    type="button"
                    @click="removeImage"
                    class="p-1 bg-black/75 text-white rounded-full hover:bg-black transition-colors cursor-pointer"
                    title="Hapus foto"
                  >
                    <X class="w-3.5 h-3.5" />
                  </button>
                </div>
                <div v-if="imageCompressionInfo" class="absolute bottom-2 left-2 px-2 py-0.5 bg-emerald-700 text-white text-[10px] font-bold rounded-xs shadow-xs">
                  ✓ 1:1 WebP • {{ imageCompressionInfo.compressedKb }} KB
                </div>
              </div>

              <div v-else>
                <label class="cursor-pointer border border-dashed border-border hover:border-ink/50 rounded-sm p-3 text-center block transition-colors bg-surface">
                  <input
                    type="file"
                    accept="image/*"
                    class="hidden"
                    @change="handleFileSelect"
                  />
                  <div class="flex flex-col items-center gap-1 text-ink-muted">
                    <ImageIcon class="w-4 h-4 text-ink-muted" />
                    <span class="text-[11px] font-medium text-ink">
                      Pilih Foto Barang
                    </span>
                    <span class="text-[10px] text-ink-muted">Bisa di-crop 1:1 · otomatis WebP ≤100 KB</span>
                  </div>
                </label>
              </div>
            </div>

            <!-- Cloudflare Turnstile Verification Widget -->
            <TurnstileWidget v-if="isDesktopXl || isMobileFormOpen" v-model="turnstileToken" />

            <div v-if="isSubmitted" class="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-sm">
              ✓ Laporan berhasil dipublikasikan ke papan Lost & Found!
            </div>

            <button
              type="submit"
              :disabled="isSubmitting || !isFormValid"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-semibold py-2.5 px-4 rounded-sm transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting || !turnstileToken" class="w-3.5 h-3.5 animate-spin" />
              <span>
                {{
                  isSubmitting
                    ? 'Memproses Laporan...'
                    : !turnstileToken
                    ? 'Menunggu Verifikasi Cloudflare...'
                    : 'Publikasikan Laporan'
                }}
              </span>
            </button>
          </form>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL LAPORKAN LOST & FOUND -->
    <ReportPostModal
      :open="isReportModalOpen"
      :post-id="reportingItem?.id || ''"
      :post-snippet="reportingItem?.title || ''"
      category-label="Laporan Lost & Found"
      @close="isReportModalOpen = false"
      @reported="handleItemReported"
    />

    <!-- MODAL CROP FOTO 1:1 -->
    <ImageCropperModal
      :open="isCropModalOpen"
      :file="rawImageFile"
      :output-size="800"
      :target-max-kb="100"
      @close="isCropModalOpen = false"
      @cropped="handleCropConfirm"
    />
  </div>
</template>
