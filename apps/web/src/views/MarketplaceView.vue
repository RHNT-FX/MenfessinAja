<script setup lang="ts">
import AppSidebar from '@/components/layout/AppSidebar.vue';
import ReportPostModal from '@/components/common/ReportPostModal.vue';
import { useAuthStore } from '@/stores/auth';
import { apiFetch } from '@/utils/api';
import { compressImageToWebp } from '@/utils/imageCompressor';
import { normalizePostImage } from '@/utils/noImage';
import {
  calculateMarketplaceBoostDiscount,
  calculateMarketplaceBoostPrice,
  clampBoostDays,
  computeBoostExpiresAt,
  formatRemainingBoostTime,
  isPostBoostActive,
  MARKETPLACE_BOOST_MAX_DAYS,
  MARKETPLACE_BOOST_MIN_DAYS
} from '@menfessin-aja/shared';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';

interface MarketplaceItem {
  id: string;
  title: string;
  shortTitle: string;
  price: number;
  category: string;
  condition: string;
  negotiable?: string;
  location: string;
  is_boosted: boolean;
  status: string;
  image: string;
  description: string;
  sellerWa: string;
  created_at?: string;
  extra_meta?: {
    boost_duration_days?: number;
    boosted_at?: string | null;
    boost_expires_at?: string | null;
    [key: string]: unknown;
  };
}

const router = useRouter();
const authStore = useAuthStore();

const searchQuery = ref('');
const activeCategory = ref('Semua');
const selectedProduct = ref<MarketplaceItem | null>(null);
const products = ref<MarketplaceItem[]>([]);
const isLoading = ref(false);
const errorMsg = ref('');

// Modal Pasang Iklan
const isCreateOpen = ref(false);
const isSubmitting = ref(false);
const formTitle = ref('');
const formPrice = ref<number | ''>('');
const formCondition = ref<'bekas' | 'baru'>('bekas');
const formCategory = ref('Elektronik');
const formLocation = ref('');
const formWa = ref('');
const formDesc = ref('');
const isBoostedSelected = ref(false);
const boostDurationDays = ref<number>(MARKETPLACE_BOOST_MIN_DAYS);
const formError = ref('');
const nowMs = ref(Date.now());
let expiryTimer: ReturnType<typeof setInterval> | null = null;

const boostPresetDays = [1, 3, 7, 15];
const selectedBoostPrice = computed(() => calculateMarketplaceBoostPrice(boostDurationDays.value));
const selectedBoostDiscount = computed(() => calculateMarketplaceBoostDiscount(boostDurationDays.value));
const boostSliderPercent = computed(() =>
  ((clampBoostDays(boostDurationDays.value) - MARKETPLACE_BOOST_MIN_DAYS) /
    (MARKETPLACE_BOOST_MAX_DAYS - MARKETPLACE_BOOST_MIN_DAYS)) *
  100
);

function handleBoostSliderInput() {
  if (!isBoostedSelected.value) {
    isBoostedSelected.value = true;
  }
}

function selectBoostPreset(days: number) {
  boostDurationDays.value = days;
  isBoostedSelected.value = true;
}

// Report Listing Modal State
const isReportModalOpen = ref(false);
const reportingProduct = ref<MarketplaceItem | null>(null);
const reportedProductIds = ref<Set<string>>(new Set());

function openReportListing(prod: MarketplaceItem) {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  reportingProduct.value = prod;
  isReportModalOpen.value = true;
}

function handleListingReported(postId: string) {
  const next = new Set(reportedProductIds.value);
  next.add(postId);
  reportedProductIds.value = next;
}

function isItemBoostActive(item: MarketplaceItem | null | undefined): boolean {
  return isPostBoostActive(item, nowMs.value);
}

function getItemBoostRemaining(item: MarketplaceItem | null | undefined): string {
  return formatRemainingBoostTime(item, nowMs.value);
}

function buildActivatedBoostItem(
  item: MarketplaceItem,
  durationDays: number,
  boostExpiresAt?: string | null
): MarketplaceItem {
  const validDays = clampBoostDays(durationDays, 1);
  const nowIso = new Date().toISOString();
  return {
    ...item,
    is_boosted: true,
    extra_meta: {
      ...(item.extra_meta || {}),
      boost_duration_days: validDays,
      boosted_at: nowIso,
      boost_expires_at: boostExpiresAt || computeBoostExpiresAt(validDays)
    }
  };
}

interface BoostCheckoutState {
  orderId: string;
  token: string;
  grossAmount: number;
  durationDays: number;
  status: 'pending' | 'settlement';
  postId: string;
}

const activeBoostCheckout = ref<BoostCheckoutState | null>(null);
const pendingCreatedProduct = ref<MarketplaceItem | null>(null);
const isPayingBoost = ref(false);
const isOpeningBoostQris = ref(false);
let boostPollInterval: ReturnType<typeof setInterval> | null = null;

function stopBoostPolling() {
  if (boostPollInterval) {
    clearInterval(boostPollInterval);
    boostPollInterval = null;
  }
}

function startBoostPolling(orderId: string, postId: string) {
  stopBoostPolling();
  boostPollInterval = setInterval(async () => {
    try {
      const res = await apiFetch(`/api/transactions/${orderId}/status`);
      if (res.success && res.data?.transaction?.status_pembayaran === 'settlement') {
        if (activeBoostCheckout.value) {
          activeBoostCheckout.value.status = 'settlement';
        }
        const activeDays =
          res.data?.durationDays || activeBoostCheckout.value?.durationDays || boostDurationDays.value;
        if (pendingCreatedProduct.value) {
          products.value.unshift(
            buildActivatedBoostItem(
              pendingCreatedProduct.value,
              activeDays,
              res.data?.boostExpiresAt
            )
          );
          selectedProduct.value = products.value[0];
          pendingCreatedProduct.value = null;
        } else {
          const idx = products.value.findIndex((p) => p.id === postId);
          if (idx !== -1) {
            products.value[idx] = buildActivatedBoostItem(
              products.value[idx],
              activeDays,
              res.data?.boostExpiresAt
            );
            if (selectedProduct.value?.id === postId) {
              selectedProduct.value = products.value[idx];
            }
          }
        }
        stopBoostPolling();
        setTimeout(() => {
          closeCreateModal(false);
        }, 1500);
      }
    } catch {
      // Abaikan error polling berkala
    }
  }, 2500);
}

async function triggerBoostSnapPay(tokenToUse?: string) {
  const token = tokenToUse || activeBoostCheckout.value?.token;
  if (!token || typeof window === 'undefined') return;

  isOpeningBoostQris.value = true;
  try {
    if (!(window as any).snap) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://app.sandbox.midtrans.com/snap/snap.js';
        script.setAttribute('data-client-key', 'Mid-client-uj3A_c06c_KlIv-g');
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }

    if ((window as any).snap && token) {
      (window as any).snap.pay(token, {
        onSuccess: async () => {
          if (activeBoostCheckout.value?.orderId) {
            await apiFetch(`/api/transactions/${activeBoostCheckout.value.orderId}/status`).catch(() => {});
          }
          const activeDays = activeBoostCheckout.value?.durationDays || boostDurationDays.value;
          if (activeBoostCheckout.value) activeBoostCheckout.value.status = 'settlement';
          if (pendingCreatedProduct.value) {
            products.value.unshift(buildActivatedBoostItem(pendingCreatedProduct.value, activeDays));
            selectedProduct.value = products.value[0];
            pendingCreatedProduct.value = null;
          } else {
            const idx = products.value.findIndex((p) => p.id === activeBoostCheckout.value?.postId);
            if (idx !== -1) {
              products.value[idx] = buildActivatedBoostItem(products.value[idx], activeDays);
              if (selectedProduct.value?.id === products.value[idx].id) {
                selectedProduct.value = products.value[idx];
              }
            }
          }
          stopBoostPolling();
          setTimeout(() => {
            closeCreateModal(false);
          }, 1500);
        },
        onPending: () => {
          if (activeBoostCheckout.value) activeBoostCheckout.value.status = 'pending';
        },
        onError: (err: any) => {
          console.warn('[Midtrans] Error payment:', err);
        },
        onClose: () => {
          console.log('[Midtrans] Snap popup ditutup');
        }
      });
    }
  } catch (err: any) {
    console.warn('[Midtrans] Gagal membuka Snap:', err);
  } finally {
    isOpeningBoostQris.value = false;
  }
}

async function handleSimulateBoostPayment() {
  if (!activeBoostCheckout.value) return;
  isPayingBoost.value = true;
  try {
    const res = await apiFetch(`/api/transactions/${activeBoostCheckout.value.orderId}/simulate`, {
      method: 'POST'
    });
    if (res.success) {
      const activeDays =
        res.data?.durationDays || activeBoostCheckout.value.durationDays || boostDurationDays.value;
      activeBoostCheckout.value.status = 'settlement';
      if (pendingCreatedProduct.value) {
        products.value.unshift(
          buildActivatedBoostItem(pendingCreatedProduct.value, activeDays, res.data?.boostExpiresAt)
        );
        selectedProduct.value = products.value[0];
        pendingCreatedProduct.value = null;
      } else {
        const idx = products.value.findIndex((p) => p.id === activeBoostCheckout.value?.postId);
        if (idx !== -1) {
          products.value[idx] = buildActivatedBoostItem(
            products.value[idx],
            activeDays,
            res.data?.boostExpiresAt
          );
          if (selectedProduct.value?.id === products.value[idx].id) {
            selectedProduct.value = products.value[idx];
          }
        }
      }
      stopBoostPolling();
      setTimeout(() => {
        closeCreateModal(false);
      }, 1500);
    }
  } catch (err: any) {
    alert(err.message || 'Gagal simulasi pembayaran');
  } finally {
    isPayingBoost.value = false;
  }
}

async function handleKeepAsNormalListing() {
  stopBoostPolling();
  const wasId = activeBoostCheckout.value?.postId;
  if (wasId) {
    try {
      await apiFetch(`/api/posts/${wasId}/publish-regular`, { method: 'POST' });
    } catch (e) {
      console.warn('Gagal mengubah listing ke reguler:', e);
    }
  }
  if (pendingCreatedProduct.value) {
    products.value.unshift({
      ...pendingCreatedProduct.value,
      is_boosted: false
    });
    selectedProduct.value = products.value[0];
    pendingCreatedProduct.value = null;
  }
  closeCreateModal(false);
  alert('Barang Anda berhasil dipasang sebagai listing biasa (tanpa disematkan).');
}

async function handleCancelAndDeleteListing() {
  const postId = activeBoostCheckout.value?.postId;
  stopBoostPolling();
  if (postId) {
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
      products.value = products.value.filter((p) => p.id !== postId);
    } catch (e) {
      console.warn('Gagal menghapus postingan barang:', e);
    }
  }
  pendingCreatedProduct.value = null;
  closeCreateModal(false);
  alert('Pemasangan iklan telah dibatalkan dan dihapus.');
}

function closeCreateModal(shouldDeleteUnpaid: boolean | unknown = true) {
  stopBoostPolling();
  const willDelete = typeof shouldDeleteUnpaid === 'boolean' ? shouldDeleteUnpaid : true;
  if (willDelete && activeBoostCheckout.value && activeBoostCheckout.value.status !== 'settlement' && activeBoostCheckout.value.postId) {
    const unpayId = activeBoostCheckout.value.postId;
    apiFetch(`/api/posts/${unpayId}`, { method: 'DELETE' }).catch(() => {});
  }
  isCreateOpen.value = false;
  activeBoostCheckout.value = null;
  pendingCreatedProduct.value = null;
  formTitle.value = '';
  formPrice.value = '';
  formDesc.value = '';
  formLocation.value = '';
  formWa.value = '';
  isBoostedSelected.value = false;
  boostDurationDays.value = MARKETPLACE_BOOST_MIN_DAYS;
  removeImage();
}

// Form Validations
const formWaError = computed(() => {
  if (!formWa.value) return 'Nomor WhatsApp wajib diisi';
  if (!/^08\d{8,11}$/.test(formWa.value) && !/^628\d{8,11}$/.test(formWa.value)) {
    return 'Nomor WA harus angka diawali 08/628 (10-13 digit)';
  }
  return '';
});

const formTitleError = computed(() => {
  if (!formTitle.value.trim()) return 'Judul barang wajib diisi';
  if (formTitle.value.trim().length < 3) return 'Judul barang minimal 3 karakter';
  return '';
});

const formPriceError = computed(() => {
  if (formPrice.value === '' || formPrice.value === null) return 'Harga wajib diisi';
  if (Number(formPrice.value) <= 0) return 'Harga harus lebih dari Rp 0';
  return '';
});

const formDescError = computed(() => {
  if (!formDesc.value.trim()) return 'Deskripsi wajib diisi';
  if (formDesc.value.trim().length < 5) return 'Deskripsi minimal 5 karakter';
  return '';
});

const isFormValid = computed(() => {
  return !formTitleError.value && !formPriceError.value && !formDescError.value && !formWaError.value;
});

// WebP image compression state
const imagePreview = ref('');
const imageCompressionInfo = ref<{ originalKb: number; compressedKb: number; reduction: number } | null>(null);
const isCompressing = ref(false);

async function handleFileSelect(event: Event) {
  const target = event.target as HTMLInputElement;
  if (!target.files || target.files.length === 0) return;
  const file = target.files[0];
  isCompressing.value = true;
  try {
    const res = await compressImageToWebp(file, 100);
    imagePreview.value = res.dataUrl;
    imageCompressionInfo.value = {
      originalKb: res.originalSizeKb,
      compressedKb: res.compressedSizeKb,
      reduction: res.reductionPercentage
    };
  } catch (err: any) {
    alert(err.message || 'Gagal mengompresi gambar');
  } finally {
    isCompressing.value = false;
  }
}

function removeImage() {
  imagePreview.value = '';
  imageCompressionInfo.value = null;
}

onMounted(() => {
  loadMarketplace();
  expiryTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 60000);
});

onUnmounted(() => {
  stopBoostPolling();
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = null;
  }
});

async function loadMarketplace() {
  isLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await apiFetch('/api/posts', {
      params: { kategori: 'marketplace' }
    });
    if (res.success && res.data?.items) {
      products.value = res.data.items.map((item: any) => ({
        id: item.id,
        title: item.extra_meta?.judul || 'Barang Kampus',
        shortTitle: item.extra_meta?.judul || 'Barang Kampus',
        price: item.extra_meta?.harga || 0,
        category: item.extra_meta?.kategori_barang || 'Umum',
        condition: item.extra_meta?.kondisi === 'baru' ? 'Baru' : 'Bekas, kondisi baik',
        negotiable: 'Bisa nego wajar',
        location: item.extra_meta?.lokasi || 'Sekitar kampus',
        is_boosted: item.is_boosted,
        status: item.extra_meta?.status_barang || (item.status === 'resolved' ? 'Terjual' : 'Tersedia'),
        image: normalizePostImage(item.media_url),
        description: item.teks_konten,
        sellerWa: item.extra_meta?.whatsapp || '081234567890',
        created_at: item.created_at,
        extra_meta: item.extra_meta
      }));
      if (products.value.length > 0 && !selectedProduct.value) {
        selectedProduct.value = products.value[0];
      }
    }
  } catch (err: any) {
    errorMsg.value = err.message || 'Gagal memuat barang marketplace';
  } finally {
    isLoading.value = false;
  }
}

function handleOpenCreate() {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  isCreateOpen.value = true;
}

async function handleCreateProduct() {
  if (!isFormValid.value) {
    formError.value = formTitleError.value || formPriceError.value || formWaError.value || formDescError.value || 'Mohon lengkapi semua kolom wajib';
    return;
  }
  formError.value = '';
  isSubmitting.value = true;
  try {
    const chosenDays = clampBoostDays(boostDurationDays.value, 1);
    const chosenBoostPrice = calculateMarketplaceBoostPrice(chosenDays);

    const res = await apiFetch('/api/posts/marketplace', {
      method: 'POST',
      body: JSON.stringify({
        judul: formTitle.value,
        harga: Number(formPrice.value),
        kondisi: formCondition.value,
        kategori_barang: formCategory.value,
        whatsapp: formWa.value || '081234567890',
        lokasi: formLocation.value || 'Sekitar kampus',
        deskripsi: formDesc.value,
        media_url: imagePreview.value || undefined,
        is_boosted: isBoostedSelected.value,
        boost_days: isBoostedSelected.value ? chosenDays : undefined
      })
    });

    if (res.flagged) {
      closeCreateModal(false);
      alert(
        res.message ||
          'Iklan barang Anda terdeteksi mengandung kalimat sensitif/rancu oleh AI Moderator dan sedang ditinjau Admin.'
      );
      return;
    }

    if (res.success && res.data) {
      const newItem: MarketplaceItem = {
        id: res.data.id,
        title: res.data.extra_meta?.judul || formTitle.value,
        shortTitle: res.data.extra_meta?.judul || formTitle.value,
        price: res.data.extra_meta?.harga || Number(formPrice.value),
        category: formCategory.value,
        condition: formCondition.value === 'baru' ? 'Baru' : 'Bekas, kondisi baik',
        negotiable: 'Bisa nego wajar',
        location: formLocation.value || 'Sekitar kampus',
        is_boosted: res.data.is_boosted,
        status: 'Tersedia',
        image: normalizePostImage(res.data.media_url || imagePreview.value),
        description: res.data.teks_konten,
        sellerWa: formWa.value || '081234567890',
        created_at: res.data.created_at || new Date().toISOString(),
        extra_meta: res.data.extra_meta || {}
      };

      // Jika TIDAK memilih Boost Listing (Pasang iklan gratis biasa)
      if (!isBoostedSelected.value) {
        products.value.unshift(newItem);
        selectedProduct.value = newItem;
        closeCreateModal(false);
        return;
      }

      // Jika MEMILIH Boost Listing (Berbayar sesuai durasi 1-15 hari)
      // Simpan draf barang tanpa menayangkannya ke katalog publik terlebih dahulu
      pendingCreatedProduct.value = newItem;

      try {
        const checkoutRes = await apiFetch('/api/transactions/checkout', {
          method: 'POST',
          body: JSON.stringify({
            post_id: res.data.id,
            feature_type: 'boost_listing',
            duration_days: chosenDays,
            gross_amount: chosenBoostPrice
          })
        });

        if (checkoutRes.success && checkoutRes.data?.token) {
          activeBoostCheckout.value = {
            orderId: checkoutRes.data.orderId,
            token: checkoutRes.data.token,
            grossAmount: checkoutRes.data.grossAmount || chosenBoostPrice,
            durationDays: checkoutRes.data.durationDays || chosenDays,
            status: 'pending',
            postId: res.data.id
          };

          startBoostPolling(checkoutRes.data.orderId, res.data.id);
          await triggerBoostSnapPay(checkoutRes.data.token);
          return;
        }
      } catch (checkoutErr: any) {
        console.warn('[Marketplace] Boost checkout notice:', checkoutErr);
      }
    }
  } catch (err: any) {
    alert(err.message || 'Gagal memasang barang');
  } finally {
    isSubmitting.value = false;
  }
}

async function handleMarkSold(prod: MarketplaceItem) {
  try {
    const res = await apiFetch(`/api/posts/${prod.id}/resolve`, {
      method: 'PUT'
    });
    if (res.success) {
      prod.status = 'Terjual';
    }
  } catch (err: any) {
    alert(err.message || 'Gagal memperbarui status');
  }
}

const filteredProducts = computed(() => {
  const list = products.value.filter((p) => {
    const matchCat = activeCategory.value === 'Semua' || p.category === activeCategory.value;
    const matchSearch =
      !searchQuery.value ||
      p.title.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      p.description.toLowerCase().includes(searchQuery.value.toLowerCase());
    return matchCat && matchSearch;
  });

  return list.sort((a, b) => {
    const aActive = isItemBoostActive(a);
    const bActive = isItemBoostActive(b);
    if (aActive && !bActive) return -1;
    if (!aActive && bActive) return 1;
    const timeB = b.created_at ? Date.parse(b.created_at) : 0;
    const timeA = a.created_at ? Date.parse(a.created_at) : 0;
    return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
  });
});

function formatRupiah(num: number) {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
}
</script>

<template>
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Left Sidebar (Sesuai Figma) -->
    <AppSidebar />

    <!-- Main Content Area -->
    <div class="flex-1 min-w-0">
      <!-- Header Section (Sesuai Figma 07_Marketplace_Desktop.png) -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <div class="text-[11px] font-semibold text-ink-muted tracking-wider uppercase mb-1">
            PASAR KAMPUS / JUAL-BELI LOKAL
          </div>
          <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight">
            Oper barang, hemat uang.
          </h1>
          <p class="text-xs sm:text-sm text-ink-muted mt-1.5">
            Buku bekas, perlengkapan kos, dan barang yang masih layak pakai. Ketemuan langsung di kampus.
          </p>
        </div>

        <button
          @click="handleOpenCreate"
          class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-4 py-2.5 rounded-sm transition-all flex items-center justify-center gap-1.5 shrink-0 shadow-xs"
        >
          <Plus class="w-4 h-4" />
          <span>Pasang Iklan</span>
        </button>
      </div>

      <!-- Search & Category Filters (Sesuai Figma) -->
      <div class="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-6">
        <!-- Search Input -->
        <div class="relative flex-1 max-w-sm">
          <Search class="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Cari buku, lampu meja, kipas..."
            class="w-full pl-10 pr-4 py-2 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink placeholder:text-ink-muted/80"
          />
        </div>

        <!-- Filter Pills -->
        <div class="flex items-center gap-2 overflow-x-auto text-xs pb-1 sm:pb-0">
          <button
            v-for="cat in ['Semua', 'Elektronik', 'Perlengkapan kos', 'Buku']"
            :key="cat"
            @click="activeCategory = cat"
            class="px-3 py-1.5 rounded-sm font-medium transition-colors whitespace-nowrap"
            :class="activeCategory === cat ? 'bg-ink text-white' : 'bg-surface border border-border text-ink hover:bg-surface-muted'"
          >
            {{ cat }}
          </button>
        </div>
      </div>

      <!-- Loading State -->
      <div v-if="isLoading" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
        <Loader2 class="w-5 h-5 animate-spin text-primary" />
        <span>Memuat etalase pasar kampus...</span>
      </div>

      <!-- Error State -->
      <div v-else-if="errorMsg" class="p-4 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm mb-4">
        {{ errorMsg }}
      </div>

      <!-- Empty State -->
      <div v-else-if="filteredProducts.length === 0" class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted">
        <p class="font-medium text-ink mb-1">Belum ada barang di etalase marketplace.</p>
        <p class="mb-4">Jadilah yang pertama menjual barang bekas atau perlengkapan kos di kampus!</p>
        <button
          @click="handleOpenCreate"
          class="bg-primary text-white px-4 py-2 rounded-sm font-semibold hover:bg-primary-hover transition-colors inline-flex items-center gap-1.5"
        >
          <Plus class="w-3.5 h-3.5" />
          <span>Pasang Iklan Sekarang</span>
        </button>
      </div>

      <!-- 2-Column Layout: Grid Katalog & Sticky Product Detail (Sesuai Figma) -->
      <div v-else class="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <!-- Left: Product Grid Cards (Sesuai Figma) -->
        <div class="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div
            v-for="prod in filteredProducts"
            :key="prod.id"
            @click="selectedProduct = prod"
            class="bg-surface border p-3 rounded-sm cursor-pointer transition-all hover:border-ink/40 group flex flex-col justify-between"
            :class="[
              selectedProduct?.id === prod.id ? 'border-primary ring-1 ring-primary' : 'border-border',
              isItemBoostActive(prod) ? 'bg-primary-soft/30' : ''
            ]"
          >
            <div>
              <!-- Product Image Container -->
              <div class="w-full h-40 bg-surface-muted rounded-xs overflow-hidden mb-3 relative border border-border/60">
                <img
                  v-if="prod.image"
                  :src="prod.image"
                  :alt="prod.title"
                  @error="prod.image = ''"
                  class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div
                  v-else
                  class="w-full h-full flex flex-col items-center justify-center bg-[#E8E6DF] text-ink-muted select-none"
                >
                  <ImageOff class="w-7 h-7 opacity-55 mb-1.5" />
                  <span class="text-[10px] font-bold tracking-widest uppercase opacity-75">NO IMAGE</span>
                  <span class="text-[9px] opacity-60">Tidak ada foto</span>
                </div>
                <!-- Boosted Badge (Aktif sesuai hari yang dipilih, lalu kembali jadi biasa) -->
                <span
                  v-if="isItemBoostActive(prod)"
                  class="absolute top-2 left-2 px-1.5 py-0.5 bg-primary text-white text-[9px] font-bold uppercase rounded-xs tracking-wider flex items-center gap-1 shadow-xs"
                >
                  <Sparkles class="w-2.5 h-2.5" />
                  <span>BOOSTED{{ getItemBoostRemaining(prod) ? ` · ${getItemBoostRemaining(prod)}` : '' }}</span>
                </span>
                <!-- Status Badge -->
                <span
                  class="absolute bottom-2 right-2 px-1.5 py-0.5 text-[10px] font-semibold rounded-xs backdrop-blur-md"
                  :class="prod.status === 'Terjual' ? 'bg-ink/80 text-white' : 'bg-surface/90 text-ink border border-border'"
                >
                  {{ prod.status }}
                </span>
              </div>

              <!-- Price & Category -->
              <div class="flex items-baseline justify-between gap-2 mb-1">
                <span class="font-bold text-ink text-sm sm:text-base">
                  {{ formatRupiah(prod.price) }}
                </span>
                <span class="text-[10px] text-ink-muted">
                  {{ prod.condition }}
                </span>
              </div>

              <!-- Title -->
              <h3 class="text-xs font-semibold text-ink group-hover:text-primary transition-colors line-clamp-1 mb-1">
                {{ prod.shortTitle }}
              </h3>

              <!-- Location & Nego -->
              <div class="text-[11px] text-ink-muted flex items-center justify-between">
                <span>{{ prod.location }}</span>
                <span>{{ prod.negotiable }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Right: Sticky Product Detail Card (Sesuai Figma 07) -->
        <div v-if="selectedProduct" class="lg:col-span-5 bg-surface border border-border p-6 rounded-sm sticky top-24 shadow-xs">
          <div>
            <!-- Header Detail -->
            <div class="flex items-center justify-between text-[11px] text-ink-muted mb-2">
              <span class="font-bold uppercase tracking-wider text-primary">DETAIL BARANG</span>
              <span class="px-2 py-0.5 rounded-xs text-[10px] font-semibold" :class="selectedProduct.status === 'Terjual' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'">
                {{ selectedProduct.status }}
              </span>
            </div>

            <div
              v-if="isItemBoostActive(selectedProduct)"
              class="mb-3 px-2.5 py-1.5 bg-primary-soft border border-primary/20 rounded-xs text-[11px] font-semibold text-primary flex items-center justify-between gap-2"
            >
              <span class="flex items-center gap-1">
                <Sparkles class="w-3.5 h-3.5" />
                Boost Listing Aktif
              </span>
              <span class="flex items-center gap-1 text-[10px] text-primary/80">
                <Clock class="w-3 h-3" />
                {{ getItemBoostRemaining(selectedProduct) }}
              </span>
            </div>

            <!-- Big Image Preview -->
            <div class="w-full h-52 bg-surface-muted rounded-xs overflow-hidden mb-4 border border-border">
              <img
                v-if="selectedProduct.image"
                :src="selectedProduct.image"
                :alt="selectedProduct.title"
                @error="selectedProduct.image = ''"
                class="w-full h-full object-cover"
              />
              <div
                v-else
                class="w-full h-full flex flex-col items-center justify-center bg-[#E8E6DF] text-ink-muted select-none"
              >
                <ImageOff class="w-9 h-9 opacity-55 mb-1.5" />
                <span class="text-[11px] font-bold tracking-widest uppercase opacity-75">NO IMAGE</span>
                <span class="text-[10px] opacity-60">Penjual tidak melampirkan foto</span>
              </div>
            </div>

            <h2 class="font-serif text-xl text-ink font-normal mb-1">
              {{ selectedProduct.title }}
            </h2>
            <div class="text-2xl font-bold text-ink mb-4">
              {{ formatRupiah(selectedProduct.price) }}
            </div>

            <!-- Meta details row -->
            <div class="grid grid-cols-2 gap-2 text-xs border-t border-b border-border py-3 mb-4">
              <div>
                <span class="text-[10px] text-ink-muted block">Kondisi</span>
                <span class="font-medium text-ink">{{ selectedProduct.condition }}</span>
              </div>
              <div>
                <span class="text-[10px] text-ink-muted block">Lokasi temu</span>
                <span class="font-medium text-ink">{{ selectedProduct.location }}</span>
              </div>
            </div>

            <!-- Description -->
            <div class="text-xs text-ink leading-relaxed mb-6 whitespace-pre-line">
              <span class="font-bold block mb-1 text-[11px] uppercase tracking-wider text-ink-muted">Catatan Penjual</span>
              {{ selectedProduct.description }}
            </div>

            <!-- WhatsApp Chat Button (Sesuai Figma) -->
            <a
              :href="`https://wa.me/${selectedProduct.sellerWa}?text=Halo,%20saya%20tertarik%20dengan%20barang%20'${encodeURIComponent(selectedProduct.title)}'%20di%20Menfessin%20Aja.`"
              target="_blank"
              rel="noopener noreferrer"
              class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm flex items-center justify-center gap-2 shadow-xs transition-all mb-3"
            >
              <span>Hubungi penjual via WhatsApp</span>
              <ArrowRight class="w-3.5 h-3.5" />
            </a>

            <!-- Sepakati Langsung Box (Sesuai Figma) -->
            <div class="p-3 bg-primary-soft text-xs text-ink leading-relaxed rounded-xs mb-3">
              <span class="font-bold text-primary block mb-0.5">Sepakati langsung dengan penjual.</span>
              Pembayaran dan ambil barang diatur lewat WhatsApp. Menfessin Aja tidak menyediakan checkout atau pengiriman.
            </div>

            <div class="flex items-center justify-between text-xs">
              <button
                v-if="selectedProduct.status !== 'Terjual'"
                @click="handleMarkSold(selectedProduct)"
                class="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
              >
                Tandai sudah terjual
              </button>
              <button
                type="button"
                @click="openReportListing(selectedProduct)"
                class="text-xs flex items-center gap-1 transition-colors cursor-pointer"
                :class="
                  reportedProductIds.has(selectedProduct.id)
                    ? 'text-emerald-700 font-semibold'
                    : 'text-ink-muted hover:text-red-700'
                "
              >
                <Flag class="w-3 h-3" />
                <span>{{ reportedProductIds.has(selectedProduct.id) ? 'Listing dilaporkan' : 'Laporkan listing' }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- PASANG IKLAN MODAL -->
    <div
      v-if="isCreateOpen"
      class="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div class="bg-canvas border border-border w-full max-w-lg p-6 sm:p-8 rounded-sm shadow-2xl relative my-8">
        <button
          @click="closeCreateModal(true)"
          class="absolute top-5 right-5 text-ink-muted hover:text-ink p-1 transition-colors cursor-pointer"
          title="Tutup & Batalkan"
        >
          <X class="w-5 h-5" />
        </button>

        <div class="mb-4">
          <div class="text-[10px] font-bold text-ink-muted uppercase tracking-wider">PASAR KAMPUS</div>
          <h2 class="font-serif text-2xl text-ink font-normal mt-0.5">
            {{ activeBoostCheckout ? 'Pembayaran Boost Listing' : 'Pasang Iklan Barang' }}
          </h2>
        </div>

        <!-- TAMPILAN PEMBAYARAN BOOST JIKA SEDANG CHECKOUT -->
        <div v-if="activeBoostCheckout" class="space-y-4 text-xs">
          <div class="p-3.5 bg-primary-soft border border-primary/30 rounded-sm">
            <div class="flex items-center justify-between text-xs mb-1">
              <span class="font-bold text-primary flex items-center gap-1.5">
                <Sparkles class="w-4 h-4" />
                Boost Listing (Sematkan Teratas)
              </span>
              <span
                class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase"
                :class="activeBoostCheckout.status === 'settlement' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'"
              >
                {{ activeBoostCheckout.status === 'settlement' ? '✓ Lunas' : 'Menunggu Pembayaran' }}
              </span>
            </div>
            <p class="text-[11px] text-ink-muted leading-relaxed">
              Iklan Anda telah dibuat. Selesaikan pembayaran QRIS
              <strong>{{ formatRupiah(activeBoostCheckout.grossAmount) }}</strong> untuk menyematkannya di posisi teratas selama
              <strong>{{ activeBoostCheckout.durationDays }} hari ({{ activeBoostCheckout.durationDays * 24 }} jam)</strong>, setelah itu otomatis kembali menjadi listing biasa.
            </p>
          </div>

          <!-- QRIS Display Card -->
          <div class="bg-surface border border-dashed border-border p-5 rounded-sm text-center">
            <div class="w-36 h-36 mx-auto bg-canvas border border-border flex flex-col items-center justify-center p-2 rounded-xs shadow-xs relative">
              <QrCode class="w-24 h-24 text-ink" />
              <span class="text-[9px] font-bold text-ink tracking-widest mt-1">QRIS STANDAR</span>
              <div
                v-if="activeBoostCheckout.status === 'settlement'"
                class="absolute inset-0 bg-emerald-700/95 text-white flex flex-col items-center justify-center p-2 rounded-xs"
              >
                <CheckCircle2 class="w-8 h-8 mb-1" />
                <span class="text-[10px] font-bold">LUNAS</span>
              </div>
            </div>

            <div class="text-[11px] font-mono text-ink-muted mt-2">
              Order ID: {{ activeBoostCheckout.orderId }} · Durasi: <strong>{{ activeBoostCheckout.durationDays }} Hari</strong> · Total: <strong>{{ formatRupiah(activeBoostCheckout.grossAmount) }}</strong>
            </div>
            <div class="text-[10px] text-ink-muted mt-1">
              Pindai dengan GoPay, OVO, Dana, BCA, atau Livin Mandiri.
            </div>
          </div>

          <!-- Actions -->
          <div v-if="activeBoostCheckout.status === 'pending'" class="space-y-2 pt-1">
            <button
              type="button"
              @click="triggerBoostSnapPay()"
              :disabled="isOpeningBoostQris"
              class="w-full py-2.5 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Loader2 v-if="isOpeningBoostQris" class="w-3.5 h-3.5 animate-spin" />
              <QrCode v-else class="w-3.5 h-3.5" />
              <span>{{ isOpeningBoostQris ? 'Menghubungkan Midtrans...' : '📱 Buka Pop-up QRIS Midtrans' }}</span>
            </button>

            <button
              type="button"
              @click="handleSimulateBoostPayment"
              :disabled="isPayingBoost"
              class="w-full py-2 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              title="Simulasikan pembayaran QRIS sukses untuk pengujian instan"
            >
              <Loader2 v-if="isPayingBoost" class="w-3.5 h-3.5 animate-spin" />
              <Zap v-else class="w-3.5 h-3.5" />
              <span>{{ isPayingBoost ? 'Memproses Webhook...' : '⚡ Simulasikan Bayar Lunas (Demo)' }}</span>
            </button>

            <div class="pt-2 border-t border-border space-y-1.5">
              <div class="text-[10px] text-ink-muted text-center">Batal bayar atau tutup pop-up?</div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  @click="handleKeepAsNormalListing"
                  class="py-1.5 px-2 bg-surface border border-border hover:bg-surface-muted text-ink text-[11px] font-semibold rounded-xs transition-colors text-center"
                >
                  Tetap Pasang Biasa
                </button>
                <button
                  type="button"
                  @click="handleCancelAndDeleteListing"
                  class="py-1.5 px-2 bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 text-[11px] font-semibold rounded-xs transition-colors text-center flex items-center justify-center gap-1"
                >
                  <Trash2 class="w-3 h-3" />
                  <span>Hapus Iklan</span>
                </button>
              </div>
            </div>
          </div>

          <div
            v-else-if="activeBoostCheckout.status === 'settlement'"
            class="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-xs flex flex-col gap-2"
          >
            <div class="flex items-center gap-1.5">
              <CheckCircle2 class="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Boost Listing aktif! Iklan barang Anda disematkan di urutan teratas katalog.</span>
            </div>
            <button
              type="button"
              @click="closeCreateModal"
              class="w-full py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xs transition-colors"
            >
              Selesai & Lihat Katalog
            </button>
          </div>
        </div>

        <form v-else @submit.prevent="handleCreateProduct" class="space-y-3.5 text-xs">
          <!-- Alert Banner jika ada error validasi -->
          <div v-if="formError" class="p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm">
            {{ formError }}
          </div>

          <div>
            <label class="block font-semibold text-ink mb-1">Nama / Judul Barang *</label>
            <input
              v-model="formTitle"
              type="text"
              required
              placeholder="Contoh: Lampu meja belajar atau Kalkulator TI-84"
              class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
              :class="formTitle && formTitleError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
            />
            <p v-if="formTitle && formTitleError" class="text-[11px] text-red-500 mt-1">
              {{ formTitleError }}
            </p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-ink mb-1">Harga (Rp) *</label>
              <input
                v-model="formPrice"
                type="number"
                min="1"
                required
                placeholder="50000"
                class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
                :class="formPrice !== '' && formPriceError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
              <p v-if="formPrice !== '' && formPriceError" class="text-[11px] text-red-500 mt-1">
                {{ formPriceError }}
              </p>
            </div>
            <div>
              <label class="block font-semibold text-ink mb-1">Kondisi</label>
              <select
                v-model="formCondition"
                class="w-full p-2.5 bg-surface border border-border rounded-sm focus:outline-none focus:border-ink"
              >
                <option value="bekas">Bekas (Layak)</option>
                <option value="baru">Baru</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-ink mb-1">No WhatsApp Penjual *</label>
              <input
                v-model="formWa"
                @input="e => formWa = (e.target as HTMLInputElement).value.replace(/\D/g, '')"
                type="tel"
                maxlength="14"
                inputmode="numeric"
                placeholder="081234567890"
                class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none font-mono transition-colors"
                :class="formWa && formWaError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
              />
              <p v-if="formWa && formWaError" class="text-[11px] text-red-500 mt-1">
                {{ formWaError }}
              </p>
            </div>
            <div>
              <label class="block font-semibold text-ink mb-1">Lokasi Temu</label>
              <input
                v-model="formLocation"
                type="text"
                placeholder="Kantin atau Gerbang Utama"
                class="w-full p-2.5 bg-surface border border-border rounded-sm focus:outline-none focus:border-ink"
              />
            </div>
          </div>

          <div>
            <label class="block font-semibold text-ink mb-1">Deskripsi / Catatan Barang *</label>
            <textarea
              v-model="formDesc"
              rows="3"
              required
              placeholder="Jelaskan kondisi barang, kelengkapan, alasan dijual..."
              class="w-full p-2.5 bg-surface border rounded-sm focus:outline-none transition-colors"
              :class="formDesc && formDescError ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
            ></textarea>
            <p v-if="formDesc && formDescError" class="text-[11px] text-red-500 mt-1">
              {{ formDescError }}
            </p>
          </div>

          <!-- WebP Image Upload Section (SRS 1.3.3 & NFR-001) -->
          <div>
            <label class="block font-semibold text-ink mb-1">Foto Barang (Opsional)</label>
            <div v-if="imagePreview" class="relative w-full h-40 bg-canvas border border-border rounded-sm overflow-hidden mb-2">
              <img :src="imagePreview" alt="Preview WebP" class="w-full h-full object-cover" />
              <button
                type="button"
                @click="removeImage"
                class="absolute top-2 right-2 p-1 bg-black/70 text-white rounded-full hover:bg-black transition-colors"
                title="Hapus foto"
              >
                <X class="w-3.5 h-3.5" />
              </button>
              <div v-if="imageCompressionInfo" class="absolute bottom-2 left-2 px-2 py-0.5 bg-emerald-700 text-white text-[10px] font-bold rounded-xs shadow-xs">
                ✓ WebP • {{ imageCompressionInfo.compressedKb }} KB (Hemat {{ imageCompressionInfo.reduction }}%)
              </div>
            </div>

            <div v-else>
              <label class="cursor-pointer border border-dashed border-border hover:border-ink/50 rounded-sm p-4 text-center block transition-colors bg-surface">
                <input
                  type="file"
                  accept="image/*"
                  class="hidden"
                  @change="handleFileSelect"
                />
                <div class="flex flex-col items-center gap-1 text-ink-muted">
                  <Loader2 v-if="isCompressing" class="w-5 h-5 animate-spin text-primary" />
                  <ImageIcon v-else class="w-5 h-5 text-ink-muted" />
                  <span class="font-semibold text-ink text-xs">
                    {{ isCompressing ? 'Mengompresi ke WebP...' : 'Pilih Foto dari Perangkat' }}
                  </span>
                  <span class="text-[10px]">Otomatis dikonversi ke WebP &lt; 100 KB</span>
                </div>
              </label>
            </div>
          </div>

          <!-- Boost Listing Checkbox + Always-Visible Draggable Duration Slider (1 - 15 Hari) -->
          <div class="p-3.5 bg-primary-soft border border-primary/25 rounded-sm space-y-3">
            <label class="flex items-start gap-2.5 cursor-pointer select-none">
              <input v-model="isBoostedSelected" type="checkbox" class="accent-primary mt-0.5 w-4 h-4 cursor-pointer" />
              <div class="text-xs flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-bold text-primary flex items-center gap-1">
                    <Sparkles class="w-3.5 h-3.5" />
                    Sematkan dengan Boost Listing
                  </span>
                  <span
                    class="text-[10px] font-bold px-2 py-0.5 rounded-xs"
                    :class="isBoostedSelected ? 'bg-primary text-white' : 'bg-surface text-primary border border-primary/20'"
                  >
                    {{ isBoostedSelected ? `Aktif · ${boostDurationDays} Hari (${formatRupiah(selectedBoostPrice)})` : 'Geser / Centang untuk Boost' }}
                  </span>
                </div>
                <span class="text-ink-muted text-[11px] block mt-0.5 leading-normal">
                  Tampil di urutan teratas katalog sesuai jumlah hari yang dipilih, lalu otomatis kembali menjadi iklan biasa.
                </span>
              </div>
            </label>

            <!-- Interactive Slider Durasi Hari (Selalu tampil agar langsung terlihat & bisa langsung digeser) -->
            <div
              class="p-3 bg-surface border rounded-xs space-y-2.5 transition-opacity"
              :class="isBoostedSelected ? 'border-primary/40 opacity-100' : 'border-border opacity-85 hover:opacity-100'"
            >
              <div class="flex items-baseline justify-between gap-2">
                <div>
                  <span class="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    Geser Durasi Boost (1 – 15 Hari)
                  </span>
                  <span class="text-sm font-bold text-ink">
                    {{ boostDurationDays }} Hari
                    <span class="text-[11px] font-normal text-ink-muted">({{ boostDurationDays * 24 }} jam aktif)</span>
                  </span>
                </div>
                <div class="text-right">
                  <span class="text-base font-bold text-primary block">
                    {{ formatRupiah(selectedBoostPrice) }}
                  </span>
                  <span
                    v-if="selectedBoostDiscount > 0"
                    class="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded-xs bg-emerald-100 text-emerald-800"
                  >
                    Hemat {{ formatRupiah(selectedBoostDiscount) }}
                  </span>
                  <span v-else class="text-[10px] text-ink-muted">1 hari = Rp1.000 · 15 hari = Rp10.000</span>
                </div>
              </div>

              <div class="pt-1.5 pb-0.5">
                <input
                  v-model.number="boostDurationDays"
                  @input="handleBoostSliderInput"
                  @change="handleBoostSliderInput"
                  type="range"
                  :min="MARKETPLACE_BOOST_MIN_DAYS"
                  :max="MARKETPLACE_BOOST_MAX_DAYS"
                  step="1"
                  aria-label="Pilih durasi hari Boost Listing"
                  class="boost-range-slider w-full h-2.5 rounded-lg appearance-none cursor-grab active:cursor-grabbing accent-primary"
                  :style="{
                    background: `linear-gradient(to right, #284DB0 0%, #284DB0 ${boostSliderPercent}%, #CDCAC1 ${boostSliderPercent}%, #CDCAC1 100%)`
                  }"
                />
                <div class="flex items-center justify-between text-[10px] text-ink-muted font-medium mt-1.5">
                  <span>1 Hari (Rp1rb)</span>
                  <span>7 Hari (Rp5rb)</span>
                  <span>15 Hari (Rp10rb)</span>
                </div>
              </div>

              <!-- Quick Preset Buttons -->
              <div class="flex items-center gap-1.5 pt-0.5 flex-wrap">
                <button
                  v-for="preset in boostPresetDays"
                  :key="preset"
                  type="button"
                  @click="selectBoostPreset(preset)"
                  class="px-2.5 py-1 text-[10px] font-semibold rounded-xs border transition-colors cursor-pointer"
                  :class="
                    isBoostedSelected && boostDurationDays === preset
                      ? 'bg-primary text-white border-primary'
                      : 'bg-canvas text-ink border-border hover:border-primary/50'
                  "
                >
                  {{ preset }} Hari · {{ formatRupiah(calculateMarketplaceBoostPrice(preset)) }}
                </button>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-3 pt-2">
            <button
              type="submit"
              :disabled="isSubmitting || !isFormValid"
              class="bg-primary hover:bg-primary-hover text-white font-semibold px-5 py-2.5 rounded-sm transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
              <span>
                {{
                  isBoostedSelected
                    ? `Pasang & Bayar Boost (${formatRupiah(selectedBoostPrice)})`
                    : 'Pasang Sekarang'
                }}
              </span>
            </button>
            <button
              type="button"
              @click="closeCreateModal(true)"
              class="bg-surface border border-border text-ink px-4 py-2.5 rounded-sm hover:bg-surface-muted transition-colors cursor-pointer"
            >
              Batal
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- MODAL LAPORKAN LISTING MARKETPLACE -->
    <ReportPostModal
      :open="isReportModalOpen"
      :post-id="reportingProduct?.id || ''"
      :post-snippet="reportingProduct?.title || ''"
      category-label="Listing Marketplace"
      @close="isReportModalOpen = false"
      @reported="handleListingReported"
    />
  </div>
</template>

<style scoped>
.boost-range-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background: #284DB0;
  border: 2.5px solid #FFFEFA;
  box-shadow: 0 1px 4px rgba(32, 33, 31, 0.35);
  cursor: grab;
  transition: transform 0.12s ease;
}
.boost-range-slider::-webkit-slider-thumb:active {
  cursor: grabbing;
  transform: scale(1.12);
}
.boost-range-slider::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background: #284DB0;
  border: 2.5px solid #FFFEFA;
  box-shadow: 0 1px 4px rgba(32, 33, 31, 0.35);
  cursor: grab;
  transition: transform 0.12s ease;
}
.boost-range-slider::-moz-range-thumb:active {
  cursor: grabbing;
  transform: scale(1.12);
}
</style>
