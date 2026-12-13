<script setup lang="ts">
// =====================================================================
// HALAMAN MARKETPLACE C2C (MarketplaceView.vue)
// - Etalase jual-beli barang kampus dengan filter pencarian & kondisi (Semua / Barang Bekas / Barang Baru).
// - Layout responsif 12-kolom (lg:grid-cols-12): katalog kartu 1:1 di kiri & detail produk sticky di kanan.
// - Terintegrasi dengan ImageCropperModal (crop kotak 1:1 + WebP < 100 KB), Cloudflare Turnstile,
//   otorisasi pemilik ('Tandai sudah terjual'), & slider durasi Boost Listing (1-15 hari).
// =====================================================================
import AppSidebar from '@/components/layout/AppSidebar.vue';
import ImageCropperModal from '@/components/common/ImageCropperModal.vue';
import MarketplaceDetailPanel from '@/components/marketplace/MarketplaceDetailPanel.vue';
import MarketplaceProductCard from '@/components/marketplace/MarketplaceProductCard.vue';
import ReportPostModal from '@/components/common/ReportPostModal.vue';
import SuspendedNoticeBanner from '@/components/common/SuspendedNoticeBanner.vue';
import TurnstileWidget from '@/components/common/TurnstileWidget.vue';
import { useAuthStore } from '@/stores/auth';
import { apiFetch } from '@/utils/api';
import type { CompressionResult } from '@/utils/imageCompressor';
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
  CheckCircle2,
  Crop,
  Image as ImageIcon,
  Loader2,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  X
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

interface MarketplaceItem {
  id: string;
  user_id?: string;
  is_owner?: boolean;
  title: string;
  shortTitle: string;
  price: number;
  category: string;
  conditionKey: 'baru' | 'bekas';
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
const isMobileDetailOpen = ref(false);
const products = ref<MarketplaceItem[]>([]);
const isLoading = ref(false);
const errorMsg = ref('');

// Modal Pasang Iklan
const isCreateOpen = ref(false);
const isSubmitting = ref(false);
const formTitle = ref('');
const formPrice = ref<number | ''>('');
const formCondition = ref<'bekas' | 'baru'>('bekas');
const formLocation = ref('');
const formWa = ref('');
const formDesc = ref('');
const turnstileToken = ref('');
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
  status: 'pending' | 'settlement' | 'expire' | 'cancel';
  postId: string;
}

const activeBoostCheckout = ref<BoostCheckoutState | null>(null);
const pendingCreatedProduct = ref<MarketplaceItem | null>(null);
const isOpeningBoostQris = ref(false);
let boostPollInterval: ReturnType<typeof setInterval> | null = null;
let boostAutoCloseTimer: ReturnType<typeof setTimeout> | null = null;

function clearBoostAutoCloseTimer() {
  if (boostAutoCloseTimer) {
    clearTimeout(boostAutoCloseTimer);
    boostAutoCloseTimer = null;
  }
}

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
      const txnStatus = res.data?.transaction?.status_pembayaran;
      if (res.success && txnStatus === 'settlement') {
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
        clearBoostAutoCloseTimer();
        boostAutoCloseTimer = setTimeout(() => {
          closeCreateModal(false);
        }, 1500);
      } else if (res.success && (txnStatus === 'expire' || txnStatus === 'cancel')) {
        if (activeBoostCheckout.value) {
          activeBoostCheckout.value.status = txnStatus;
        }
        stopBoostPolling();
        alert(
          txnStatus === 'expire'
            ? 'Sesi QRIS Boost kedaluwarsa. Anda masih bisa menayangkannya sebagai listing biasa atau membatalkannya.'
            : 'Pembayaran QRIS Boost dibatalkan.'
        );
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
          let settled = false;
          let activeDays = activeBoostCheckout.value?.durationDays || boostDurationDays.value;
          let expiresAtFromServer: string | undefined;
          if (activeBoostCheckout.value?.orderId) {
            const statusRes = await apiFetch(`/api/transactions/${activeBoostCheckout.value.orderId}/status`).catch(() => null);
            settled = statusRes?.data?.transaction?.status_pembayaran === 'settlement';
            if (statusRes?.data?.durationDays) activeDays = statusRes.data.durationDays;
            expiresAtFromServer = statusRes?.data?.boostExpiresAt;
          }
          if (!settled) {
            return;
          }
          if (activeBoostCheckout.value) activeBoostCheckout.value.status = 'settlement';
          if (pendingCreatedProduct.value) {
            products.value.unshift(buildActivatedBoostItem(pendingCreatedProduct.value, activeDays, expiresAtFromServer));
            selectedProduct.value = products.value[0];
            pendingCreatedProduct.value = null;
          } else {
            const idx = products.value.findIndex((p) => p.id === activeBoostCheckout.value?.postId);
            if (idx !== -1) {
              products.value[idx] = buildActivatedBoostItem(products.value[idx], activeDays, expiresAtFromServer);
              if (selectedProduct.value?.id === products.value[idx].id) {
                selectedProduct.value = products.value[idx];
              }
            }
          }
          stopBoostPolling();
          clearBoostAutoCloseTimer();
          boostAutoCloseTimer = setTimeout(() => {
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

async function handleKeepAsNormalListing() {
  stopBoostPolling();
  const wasId = activeBoostCheckout.value?.postId;
  if (wasId) {
    try {
      const res = await apiFetch(`/api/posts/${wasId}/publish-regular`, { method: 'POST' });
      if (!res?.success) {
        alert(res?.error || 'Gagal mengubah listing menjadi iklan biasa.');
        return;
      }
      if (res.data?.status === 'flagged') {
        pendingCreatedProduct.value = null;
        closeCreateModal(false);
        alert('Kiriman Anda disimpan dan masuk antrean moderasi Admin sebelum tayang.');
        return;
      }
    } catch (e: any) {
      alert(e?.message || 'Gagal mengubah listing menjadi iklan biasa.');
      return;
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
  clearBoostAutoCloseTimer();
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
  turnstileToken.value = '';
  isBoostedSelected.value = false;
  boostDurationDays.value = MARKETPLACE_BOOST_MIN_DAYS;
  removeImage();
}

// Form Validations
function handleWaInput(e: Event) {
  const input = e.target as HTMLInputElement;
  const cleaned = input.value.replace(/\D/g, '').slice(0, 14);
  formWa.value = cleaned;
  input.value = cleaned;
}

const formWaError = computed(() => {
  if (!formWa.value) return 'Nomor WhatsApp wajib diisi';
  if (!/^08\d{8,12}$/.test(formWa.value) && !/^628\d{8,12}$/.test(formWa.value)) {
    return 'Nomor WA harus angka diawali 08/628 (10-14 digit)';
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
  return (
    !formTitleError.value &&
    !formPriceError.value &&
    !formDescError.value &&
    !formWaError.value &&
    Boolean(turnstileToken.value)
  );
});

// WebP image compression & 1:1 cropper state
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

onMounted(() => {
  loadMarketplace();
  expiryTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 60000);
});

onUnmounted(() => {
  stopBoostPolling();
  clearBoostAutoCloseTimer();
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
      params: { kategori: 'marketplace', limit: 100 }
    });
    if (res.success && res.data?.items) {
      const nextReported = new Set<string>();
      products.value = res.data.items.map((item: any) => {
        if (item.has_reported) nextReported.add(item.id);
        const condKey: 'baru' | 'bekas' = item.extra_meta?.kondisi === 'baru' ? 'baru' : 'bekas';
        const isSoldStatus = item.status === 'resolved' || item.status === 'sold';
        return {
          id: item.id,
          user_id: item.user_id || '',
          is_owner: Boolean(item.is_owner ?? (item.user_id && item.user_id === authStore.user?.id)),
          title: item.extra_meta?.judul || 'Barang Kampus',
          shortTitle: item.extra_meta?.judul || 'Barang Kampus',
          price: item.extra_meta?.harga || 0,
          category: condKey === 'baru' ? 'Barang Baru' : 'Barang Bekas',
          conditionKey: condKey,
          condition: condKey === 'baru' ? 'Baru' : 'Bekas',
          negotiable: 'Bisa nego wajar',
          location: item.extra_meta?.lokasi || 'Sekitar kampus',
          is_boosted: item.is_boosted,
          status: isSoldStatus ? 'Terjual' : (item.extra_meta?.status_barang || 'Tersedia'),
          image: normalizePostImage(item.media_url),
          description: item.teks_konten,
          sellerWa: item.extra_meta?.whatsapp || '',
          created_at: item.created_at,
          extra_meta: item.extra_meta
        };
      });
      reportedProductIds.value = nextReported;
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
    formError.value =
      formTitleError.value ||
      formPriceError.value ||
      formWaError.value ||
      formDescError.value ||
      (!turnstileToken.value ? 'Menunggu verifikasi keamanan Cloudflare...' : 'Mohon lengkapi semua kolom wajib');
    return;
  }
  formError.value = '';
  isSubmitting.value = true;
  try {
    const chosenDays = clampBoostDays(boostDurationDays.value, 1);
    const chosenBoostPrice = calculateMarketplaceBoostPrice(chosenDays);
    const effectiveBoosted = authStore.isSuspended ? false : isBoostedSelected.value;

    const conditionLabel = formCondition.value === 'baru' ? 'Barang Baru' : 'Barang Bekas';

    const res = await apiFetch('/api/posts/marketplace', {
      method: 'POST',
      body: JSON.stringify({
        judul: formTitle.value,
        harga: Number(formPrice.value),
        kondisi: formCondition.value,
        kategori_barang: conditionLabel,
        whatsapp: formWa.value.trim(),
        lokasi: formLocation.value || 'Sekitar kampus',
        deskripsi: formDesc.value,
        media_url: imagePreview.value || undefined,
        is_boosted: effectiveBoosted,
        boost_days: effectiveBoosted ? chosenDays : undefined,
        turnstile_token: turnstileToken.value
      })
    });

    if (res.flagged) {
      if (res.suspended_review) {
        authStore.fetchCurrentUser();
      }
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
        user_id: res.data.user_id || authStore.user?.id || '',
        is_owner: true,
        title: res.data.extra_meta?.judul || formTitle.value,
        shortTitle: res.data.extra_meta?.judul || formTitle.value,
        price: res.data.extra_meta?.harga || Number(formPrice.value),
        category: conditionLabel,
        conditionKey: formCondition.value,
        condition: formCondition.value === 'baru' ? 'Baru' : 'Bekas',
        negotiable: 'Bisa nego wajar',
        location: formLocation.value || 'Sekitar kampus',
        is_boosted: res.data.is_boosted,
        status: 'Tersedia',
        image: normalizePostImage(res.data.media_url || imagePreview.value),
        description: res.data.teks_konten,
        sellerWa: formWa.value.trim(),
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
        await apiFetch(`/api/posts/${res.data.id}`, { method: 'DELETE' }).catch(() => {});
        pendingCreatedProduct.value = null;
        alert(checkoutRes?.error || 'Gagal menyiapkan pembayaran QRIS Boost. Draf dibatalkan, silakan coba lagi.');
      } catch (checkoutErr: any) {
        console.warn('[Marketplace] Boost checkout notice:', checkoutErr);
        await apiFetch(`/api/posts/${res.data.id}`, { method: 'DELETE' }).catch(() => {});
        pendingCreatedProduct.value = null;
        alert(checkoutErr?.message || 'Gagal menyiapkan pembayaran QRIS Boost. Draf dibatalkan, silakan coba lagi.');
      }
    }
  } catch (err: any) {
    alert(err.message || 'Gagal memasang barang');
  } finally {
    turnstileToken.value = '';
    isSubmitting.value = false;
  }
}

function isOwnProduct(prod: MarketplaceItem | null | undefined): boolean {
  return Boolean(
    prod &&
      authStore.isAuthenticated &&
      (prod.is_owner === true ||
        (authStore.user?.id && prod.user_id && prod.user_id === authStore.user.id))
  );
}

async function handleMarkSold(prod: MarketplaceItem) {
  if (!isOwnProduct(prod)) return;
  try {
    const res = await apiFetch(`/api/posts/${prod.id}/resolve`, {
      method: 'PUT'
    });
    if (res.success) {
      prod.status = 'Terjual';
      prod.is_boosted = false;
      if (prod.extra_meta) {
        prod.extra_meta.boost_expires_at = null;
        prod.extra_meta.status_barang = 'Terjual';
      }
    }
  } catch (err: any) {
    alert(err.message || 'Gagal memperbarui status');
  }
}

const filteredProducts = computed(() => {
  const list = products.value.filter((p) => {
    const matchCat =
      activeCategory.value === 'Semua' ||
      (activeCategory.value === 'Barang Baru' && p.conditionKey === 'baru') ||
      (activeCategory.value === 'Barang Bekas' && p.conditionKey === 'bekas');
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

function handleSelectProduct(prod: MarketplaceItem) {
  selectedProduct.value = prod;
  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
    isMobileDetailOpen.value = true;
  }
}

watch(filteredProducts, (list) => {
  if (list.length === 0) {
    selectedProduct.value = null;
    isMobileDetailOpen.value = false;
    return;
  }
  if (!selectedProduct.value || !list.some((item) => item.id === selectedProduct.value?.id)) {
    selectedProduct.value = list[0];
    isMobileDetailOpen.value = false;
  }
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
    <div class="flex-1 min-w-0 w-full">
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
            v-for="cat in ['Semua', 'Barang Bekas', 'Barang Baru']"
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

      <!-- Layout 2 Kolom Grid 12-Kolom (lg:grid-cols-12): Katalog Kartu Kiri + Panel Detail Sticky Kanan -->
      <div v-else class="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        <!-- Kiri (7 kolom): Grid Produk 2 kolom langsung di mobile (ala Facebook Marketplace) & tablet/desktop -->
        <div class="lg:col-span-7 grid grid-cols-2 gap-2.5 sm:gap-4">
          <MarketplaceProductCard
            v-for="prod in filteredProducts"
            :key="prod.id"
            :product="prod"
            :is-selected="selectedProduct?.id === prod.id"
            :is-boosted="isItemBoostActive(prod)"
            :boost-remaining="getItemBoostRemaining(prod)"
            :formatted-price="formatRupiah(prod.price)"
            @select="handleSelectProduct(prod)"
            @image-error="prod.image = ''"
          />
        </div>

        <!-- Kanan (5 kolom): Panel Detail Sticky khusus Desktop (>= 1024px); di mobile muncul sebagai modal saat item diklik -->
        <div
          v-if="selectedProduct"
          class="hidden lg:block lg:col-span-5 bg-surface border border-border p-6 rounded-sm sticky top-24 shadow-xs"
        >
          <MarketplaceDetailPanel
            :product="selectedProduct"
            :formatted-price="formatRupiah(selectedProduct.price)"
            :is-boosted="isItemBoostActive(selectedProduct)"
            :boost-remaining="getItemBoostRemaining(selectedProduct)"
            :is-owner="isOwnProduct(selectedProduct)"
            :is-reported="reportedProductIds.has(selectedProduct.id)"
            @mark-sold="handleMarkSold(selectedProduct)"
            @report="openReportListing(selectedProduct)"
            @image-error="selectedProduct.image = ''"
          />
        </div>
      </div>
    </div>

    <!-- PASANG IKLAN MODAL -->
    <div
      v-if="isCreateOpen"
      class="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div class="bg-canvas border border-border w-full max-w-lg rounded-sm shadow-2xl relative flex flex-col max-h-[90vh] overflow-hidden">
        <!-- Fixed Header -->
        <div class="px-5 pt-5 pb-3 sm:px-7 sm:pt-6 border-b border-border/60 shrink-0 relative pr-12">
          <button
            @click="closeCreateModal(true)"
            class="absolute top-4 right-4 sm:top-5 sm:right-5 text-ink-muted hover:text-ink p-1 transition-colors cursor-pointer"
            title="Tutup & Batalkan"
          >
            <X class="w-5 h-5" />
          </button>

          <div class="text-[10px] font-bold text-ink-muted uppercase tracking-wider">PASAR KAMPUS</div>
          <h2 class="font-serif text-2xl text-ink font-normal mt-0.5">
            {{ activeBoostCheckout ? 'Pembayaran Boost Listing' : 'Pasang Iklan Barang' }}
          </h2>
        </div>

        <!-- Scrollable Body -->
        <div class="p-5 sm:px-7 sm:py-5 overflow-y-auto flex-1">
        <!-- TAMPILAN PEMBAYARAN BOOST JIKA SEDANG CHECKOUT -->
        <div v-if="activeBoostCheckout" class="space-y-4 text-xs">
          <!-- Kartu Status Pembayaran / Transaksi -->
          <div class="bg-surface border border-border rounded-sm p-4 space-y-3">
            <div class="flex items-center justify-between gap-2 pb-3 border-b border-border/70">
              <div class="flex items-center gap-2 font-bold text-ink">
                <CheckCircle2 v-if="activeBoostCheckout.status === 'settlement'" class="w-4 h-4 text-emerald-700 shrink-0" />
                <X v-else-if="activeBoostCheckout.status === 'expire' || activeBoostCheckout.status === 'cancel'" class="w-4 h-4 text-red-700 shrink-0" />
                <Loader2 v-else class="w-4 h-4 text-amber-600 animate-spin shrink-0" />
                <span>Status Transaksi</span>
              </div>
              <span
                class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase"
                :class="
                  activeBoostCheckout.status === 'settlement'
                    ? 'bg-emerald-100 text-emerald-800'
                    : activeBoostCheckout.status === 'expire' || activeBoostCheckout.status === 'cancel'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-amber-100 text-amber-900'
                "
              >
                {{
                  activeBoostCheckout.status === 'settlement'
                    ? '✓ Lunas'
                    : activeBoostCheckout.status === 'expire'
                    ? 'Kedaluwarsa'
                    : activeBoostCheckout.status === 'cancel'
                    ? 'Dibatalkan'
                    : 'Menunggu Pembayaran'
                }}
              </span>
            </div>

            <div class="space-y-2 text-[11px]">
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Order ID</span>
                <span class="font-mono font-semibold text-ink text-right break-all">{{ activeBoostCheckout.orderId }}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Layanan</span>
                <span class="font-semibold text-primary flex items-center gap-1 text-right">
                  <Sparkles class="w-3.5 h-3.5 shrink-0" />
                  <span>Boost Listing ({{ activeBoostCheckout.durationDays }} Hari / {{ activeBoostCheckout.durationDays * 24 }} Jam)</span>
                </span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Total Pembayaran</span>
                <span class="font-bold text-ink text-sm">
                  {{ formatRupiah(activeBoostCheckout.grossAmount) }}
                </span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Status</span>
                <span
                  class="font-semibold"
                  :class="
                    activeBoostCheckout.status === 'settlement'
                      ? 'text-emerald-700'
                      : activeBoostCheckout.status === 'expire' || activeBoostCheckout.status === 'cancel'
                      ? 'text-red-700'
                      : 'text-amber-800'
                  "
                >
                  {{
                    activeBoostCheckout.status === 'settlement'
                      ? 'Lunas (Settlement)'
                      : activeBoostCheckout.status === 'expire'
                      ? 'Kedaluwarsa'
                      : activeBoostCheckout.status === 'cancel'
                      ? 'Dibatalkan'
                      : 'Menunggu Pembayaran QRIS'
                  }}
                </span>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div v-if="activeBoostCheckout.status !== 'settlement'" class="space-y-2.5 pt-1">
            <template v-if="activeBoostCheckout.status === 'pending'">
              <button
                type="button"
                @click="triggerBoostSnapPay()"
                :disabled="isOpeningBoostQris"
                class="w-full py-2.5 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Loader2 v-if="isOpeningBoostQris" class="w-3.5 h-3.5 animate-spin" />
                <QrCode v-else class="w-3.5 h-3.5" />
                <span>{{ isOpeningBoostQris ? 'Menghubungkan Midtrans...' : 'Buka Pop-up QRIS Midtrans' }}</span>
              </button>
              <p class="text-[10px] text-ink-muted text-center">
                Jika pop-up Midtrans sempat tertutup (tombol X), klik tombol di atas untuk membukanya kembali.
              </p>
            </template>

            <div class="pt-2 border-t border-border space-y-1.5">
              <div class="text-[10px] text-ink-muted text-center">
                {{
                  activeBoostCheckout.status === 'pending'
                    ? 'Batal bayar Boost Listing?'
                    : 'Pembayaran QRIS berakhir. Pasang sebagai iklan biasa atau hapus draf?'
                }}
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  @click="handleKeepAsNormalListing"
                  class="py-1.5 px-2 bg-surface border border-border hover:bg-surface-muted text-ink text-[11px] font-semibold rounded-xs transition-colors text-center cursor-pointer"
                >
                  Tetap Pasang Biasa
                </button>
                <button
                  type="button"
                  @click="handleCancelAndDeleteListing"
                  class="py-1.5 px-2 bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 text-[11px] font-semibold rounded-xs transition-colors text-center flex items-center justify-center gap-1 cursor-pointer"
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
              @click="closeCreateModal(false)"
              class="w-full py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xs transition-colors cursor-pointer"
            >
              Selesai & Lihat Katalog
            </button>
          </div>
        </div>

        <form v-else @submit.prevent="handleCreateProduct" class="space-y-3.5 text-xs">
          <SuspendedNoticeBanner v-if="authStore.isSuspended" compact />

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
                <option value="bekas">Bekas</option>
                <option value="baru">Baru</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-ink mb-1">No WhatsApp Penjual *</label>
              <input
                v-model="formWa"
                @input="handleWaInput"
                type="tel"
                maxlength="20"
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

          <!-- WebP Image Upload & 1:1 Crop Section (SRS 1.3.3 & NFR-001) -->
          <div>
            <label class="block font-semibold text-ink mb-1.5">Foto Barang 1:1 (Opsional)</label>
            <div v-if="imagePreview" class="relative w-full max-w-[260px] mx-auto aspect-square bg-canvas border border-border rounded-sm overflow-hidden mb-2">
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
                ✓ 1:1 WebP • {{ imageCompressionInfo.compressedKb }} KB (Hemat {{ imageCompressionInfo.reduction }}%)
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
                  <ImageIcon class="w-5 h-5 text-ink-muted" />
                  <span class="font-semibold text-ink text-xs">
                    Pilih Foto dari Perangkat
                  </span>
                  <span class="text-[10px]">Bisa di-crop 1:1 kotak · otomatis dikonversi ke WebP &lt; 100 KB</span>
                </div>
              </label>
            </div>
          </div>

          <!-- Boost Listing Checkbox + Always-Visible Draggable Duration Slider (1 - 15 Hari) -->
          <div v-if="!authStore.isSuspended" class="p-3.5 bg-primary-soft border border-primary/25 rounded-sm space-y-3">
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

          <!-- Cloudflare Turnstile Verification Widget -->
          <TurnstileWidget v-model="turnstileToken" />

          <div class="flex items-center gap-3 pt-2">
            <button
              type="submit"
              :disabled="isSubmitting || !isFormValid"
              class="bg-primary hover:bg-primary-hover text-white font-semibold px-5 py-2.5 rounded-sm transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5"
            >
              <Loader2 v-if="isSubmitting || !turnstileToken" class="w-3.5 h-3.5 animate-spin" />
              <span>
                {{
                  isSubmitting
                    ? 'Memproses...'
                    : !turnstileToken
                    ? 'Menunggu Verifikasi Cloudflare...'
                    : isBoostedSelected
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

    <!-- MODAL CROP FOTO 1:1 -->
    <ImageCropperModal
      :open="isCropModalOpen"
      :file="rawImageFile"
      :output-size="800"
      :target-max-kb="100"
      @close="isCropModalOpen = false"
      @cropped="handleCropConfirm"
    />

    <!-- MODAL / BOTTOM-SHEET DETAIL BARANG MOBILE & TABLET (Ala Facebook Marketplace) -->
    <Teleport to="body">
      <div
        v-if="isMobileDetailOpen && selectedProduct"
        class="lg:hidden fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        @click.self="isMobileDetailOpen = false"
      >
        <div class="w-full sm:max-w-md max-h-[90vh] bg-surface border border-border rounded-t-md sm:rounded-sm overflow-y-auto p-5 shadow-2xl">
          <MarketplaceDetailPanel
            :product="selectedProduct"
            :formatted-price="formatRupiah(selectedProduct.price)"
            :is-boosted="isItemBoostActive(selectedProduct)"
            :boost-remaining="getItemBoostRemaining(selectedProduct)"
            :is-owner="isOwnProduct(selectedProduct)"
            :is-reported="reportedProductIds.has(selectedProduct.id)"
            :show-close="true"
            @close="isMobileDetailOpen = false"
            @mark-sold="handleMarkSold(selectedProduct)"
            @report="openReportListing(selectedProduct)"
            @image-error="selectedProduct.image = ''"
          />
        </div>
      </div>
    </Teleport>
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
