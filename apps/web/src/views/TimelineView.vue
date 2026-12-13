<script setup lang="ts">
// =====================================================================
// HALAMAN LINIMASA MENFESS (TimelineView.vue)
// - Menampilkan daftar menfess dinamis dari backend (GET /api/posts?kategori=menfess).
// - Layout responsif: Sidebar kiri (AppSidebar) + Feed utama (flex-1 min-w-0).
// - Interaktivitas: tulis menfess (modal scrollable max-h-[90vh]), filter topik via URL query,
//   urutkan Terbaru/Populer, upvote/downvote, komentar modal, & laporkan postingan.
// - Gaya visual: border kartu 1px (#CDCAC1), radius rounded-sm (2px), aksen #284DB0.
// =====================================================================
import AppSidebar from '@/components/layout/AppSidebar.vue';
import ImageCropperModal from '@/components/common/ImageCropperModal.vue';
import MenfessCommentsModal, {
  type CommentModalPost,
  type ModalCommentItem
} from '@/components/menfess/MenfessCommentsModal.vue';
import MenfessComposerBar from '@/components/menfess/MenfessComposerBar.vue';
import ReportPostModal from '@/components/common/ReportPostModal.vue';
import SuspendedNoticeBanner from '@/components/common/SuspendedNoticeBanner.vue';
import TurnstileWidget from '@/components/common/TurnstileWidget.vue';
import YouTubePreviewCard from '@/components/common/YouTubePreviewCard.vue';
import { useAuthStore } from '@/stores/auth';
import { apiFetch } from '@/utils/api';
import type { CompressionResult } from '@/utils/imageCompressor';
import { MENFESS_TOPICS, findTopicByAny, getPostTopicKey, normalizeTopicKey } from '@/utils/topics';
import { stripYouTubeLinkFromText } from '@/utils/youtube';
import {
  computeBoostExpiresAt,
  formatRemainingBoostTime,
  isPostBoostActive,
  SUPERCHAT_PRICE
} from '@menfessin-aja/shared';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crop,
  Flag,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  QrCode,
  Sparkles,
  Trash2,
  Wand2,
  X
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

interface FeedPost {
  id: string;
  user_id?: string;
  is_owner?: boolean;
  kategori: string;
  teks_konten: string;
  media_url?: string | null;
  ai_score: number;
  status: string;
  is_boosted: boolean;
  upvotes_count: number;
  comments_count: number;
  user_vote?: 'up' | 'down' | null;
  extra_meta?: {
    category_pill?: string;
    is_superchat?: boolean;
    boost_duration_days?: number;
    boosted_at?: string | null;
    boost_expires_at?: string | null;
    [key: string]: unknown;
  };
  created_at: string;
}

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

// Feed state
const posts = ref<FeedPost[]>([]);
const isLoading = ref(false);
const errorMsg = ref('');
const activeTab = ref<'terbaru' | 'populer'>('terbaru');
const selectedTopic = ref('Semua cerita');
const nowMs = ref(Date.now());
let expiryTimer: ReturnType<typeof setInterval> | null = null;

function isSuperchatActive(post: FeedPost): boolean {
  return isPostBoostActive(post, nowMs.value);
}

function getSuperchatRemainingLabel(post: FeedPost): string {
  return formatRemainingBoostTime(post, nowMs.value);
}

function buildActivatedSuperchatPost(post: FeedPost, boostExpiresAt?: string | null): FeedPost {
  const nowIso = new Date().toISOString();
  return {
    ...post,
    is_boosted: true,
    extra_meta: {
      ...(post.extra_meta || {}),
      is_superchat: true,
      boost_duration_days: 1,
      boosted_at: nowIso,
      boost_expires_at: boostExpiresAt || computeBoostExpiresAt(1)
    }
  };
}

// Compose modal state
const isCreateOpen = ref(false);
const kategori = ref('Curhat');
const teksKonten = ref('');
const MIN_MENFESS_CHARS = 5;
const MAX_MENFESS_CHARS = 1000;
const trimmedTextLength = computed(() => teksKonten.value.trim().length);
const isTextTooShort = computed(
  () => trimmedTextLength.value > 0 && trimmedTextLength.value < MIN_MENFESS_CHARS
);
const isTextTooLong = computed(() => teksKonten.value.length > MAX_MENFESS_CHARS);
const isTextValid = computed(
  () => trimmedTextLength.value >= MIN_MENFESS_CHARS && !isTextTooLong.value
);
const isSuperchatSelected = ref(false);
const isSubmitting = ref(false);
const composeResult = ref<{ success: boolean; flagged?: boolean; message: string } | null>(null);
const turnstileToken = ref('');

// Live AI & Privacy Moderation Inspector
interface AiPreviewData {
  originalText?: string;
  sanitizedText: string;
  nimMaskedCount: number;
  phoneMaskedCount: number;
  aiScore: number;
  isSafe: boolean;
  status: 'approved' | 'flagged';
  flags: string[];
  reason?: string;
  engine?: string;
  model?: string;
}

// Hasil evaluasi AI hanya diisi SETELAH tombol Kirim ditekan (hemat token, tanpa evaluasi saat mengetik)
const aiPreview = ref<AiPreviewData | null>(null);
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;

function clearAutoCloseTimer() {
  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }
}

watch(teksKonten, () => {
  // Teks berubah setelah ditolak/error -> sembunyikan hasil evaluasi & peringatan lama
  aiPreview.value = null;
  if (composeResult.value?.flagged || composeResult.value?.success === false) {
    composeResult.value = null;
  }
});

function buildAiResultFromPost(res: any, fallbackText: string): AiPreviewData {
  const post = res?.data?.post || res?.data || res;
  const meta = post?.extra_meta || {};
  const mod = res?.moderation || {};
  const san = res?.sanitization || {};
  const score =
    typeof mod.aiScore === 'number'
      ? mod.aiScore
      : typeof post?.ai_score === 'number'
      ? post.ai_score
      : 0.05;
  const isSafe =
    typeof mod.isSafe === 'boolean'
      ? mod.isSafe
      : post?.status !== 'flagged' && score < 0.70;
  return {
    originalText: fallbackText,
    sanitizedText: post?.teks_konten || fallbackText,
    nimMaskedCount: Number(san.nimMaskedCount || 0),
    phoneMaskedCount: Number(san.phoneMaskedCount || 0),
    aiScore: score,
    isSafe,
    status: isSafe ? 'approved' : 'flagged',
    flags: Array.isArray(mod.flags)
      ? mod.flags
      : Array.isArray(meta.moderation_flags)
      ? meta.moderation_flags
      : [],
    reason: mod.reason || meta.moderation_reason || '',
    engine: mod.engine || meta.moderation_engine
  };
}

// Midtrans Snap QRIS Checkout & Payment State (Sprint 4)
interface CheckoutState {
  orderId: string;
  token: string;
  redirectUrl: string;
  grossAmount: number;
  status: 'pending' | 'settlement' | 'expire' | 'cancel';
  postId: string;
}

const activeCheckout = ref<CheckoutState | null>(null);
const pendingCreatedPost = ref<FeedPost | null>(null);
const isOpeningQris = ref(false);
let pollInterval: ReturnType<typeof setInterval> | null = null;

function stopStatusPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

function startStatusPolling(orderId: string, postId: string) {
  stopStatusPolling();
  pollInterval = setInterval(async () => {
    try {
      const res = await apiFetch(`/api/transactions/${orderId}/status`);
      const txnStatus = res.data?.transaction?.status_pembayaran;
      if (res.success && txnStatus === 'settlement') {
        if (activeCheckout.value) {
          activeCheckout.value.status = 'settlement';
        }
        if (pendingCreatedPost.value) {
          const publishedPill = pendingCreatedPost.value.extra_meta?.category_pill || kategori.value;
          posts.value.unshift(
            buildActivatedSuperchatPost(pendingCreatedPost.value, res.data?.boostExpiresAt)
          );
          pendingCreatedPost.value = null;
          ensurePublishedPostVisible(publishedPill);
        } else {
          const idx = posts.value.findIndex((p) => p.id === postId);
          if (idx !== -1) {
            posts.value[idx] = buildActivatedSuperchatPost(posts.value[idx], res.data?.boostExpiresAt);
          }
        }
        stopStatusPolling();
        composeResult.value = {
          success: true,
          flagged: false,
          message: '✓ Pembayaran Berhasil! Menfess Anda telah diterbitkan dan disematkan di posisi teratas.'
        };
        clearAutoCloseTimer();
        autoCloseTimer = setTimeout(() => {
          closeCreateModal(false);
        }, 1500);
      } else if (res.success && (txnStatus === 'expire' || txnStatus === 'cancel')) {
        if (activeCheckout.value) {
          activeCheckout.value.status = txnStatus;
        }
        stopStatusPolling();
        composeResult.value = {
          success: false,
          flagged: false,
          message:
            txnStatus === 'expire'
              ? 'Sesi QRIS Superchat telah kedaluwarsa. Kamu bisa menerbitkannya sebagai Menfess biasa atau membatalkan draf.'
              : 'Pembayaran QRIS Superchat dibatalkan. Kamu bisa menerbitkannya sebagai Menfess biasa atau membatalkan draf.'
        };
      }
    } catch {
      // Abaikan error polling berkala
    }
  }, 2500);
}

async function triggerSnapPay(tokenToUse?: string) {
  const token = tokenToUse || activeCheckout.value?.token;
  if (!token || typeof window === 'undefined') return;

  isOpeningQris.value = true;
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
          let expiresAtFromServer: string | undefined;
          if (activeCheckout.value?.orderId) {
            const statusRes = await apiFetch(`/api/transactions/${activeCheckout.value.orderId}/status`).catch(() => null);
            settled = statusRes?.data?.transaction?.status_pembayaran === 'settlement';
            expiresAtFromServer = statusRes?.data?.boostExpiresAt;
          }
          if (!settled) {
            composeResult.value = {
              success: false,
              flagged: false,
              message: 'Pembayaran diterima, sedang menunggu konfirmasi settlement dari Midtrans...'
            };
            return;
          }
          if (activeCheckout.value) activeCheckout.value.status = 'settlement';
          if (pendingCreatedPost.value) {
            const publishedPill = pendingCreatedPost.value.extra_meta?.category_pill || kategori.value;
            posts.value.unshift(buildActivatedSuperchatPost(pendingCreatedPost.value, expiresAtFromServer));
            pendingCreatedPost.value = null;
            ensurePublishedPostVisible(publishedPill);
          } else {
            const idx = posts.value.findIndex((p) => p.id === activeCheckout.value?.postId);
            if (idx !== -1) {
              posts.value[idx] = buildActivatedSuperchatPost(posts.value[idx], expiresAtFromServer);
            }
          }
          stopStatusPolling();
          composeResult.value = {
            success: true,
            flagged: false,
            message: '✓ Pembayaran Berhasil! Menfess Anda telah disematkan di posisi teratas.'
          };
          clearAutoCloseTimer();
          autoCloseTimer = setTimeout(() => {
            closeCreateModal(false);
          }, 1500);
        },
        onPending: () => {
          if (activeCheckout.value) activeCheckout.value.status = 'pending';
          composeResult.value = {
            success: false,
            flagged: false,
            message: 'Menunggu pembayaran diselesaikan via aplikasi perbankan/e-wallet Anda.'
          };
        },
        onError: (err: any) => {
          console.warn('[Midtrans] Error payment:', err);
          composeResult.value = {
            success: false,
            flagged: false,
            message: 'Terjadi kendala pada sesi Midtrans. Silakan coba kembali.'
          };
        },
        onClose: () => {
          console.log('[Midtrans] Pop-up ditutup oleh pengguna');
          composeResult.value = {
            success: false,
            flagged: false,
            message: 'Pembayaran pop-up belum diselesaikan. Silakan lanjutkan bayar, terbitkan biasa, atau batalkan draf.'
          };
        }
      });
    }
  } catch (err: any) {
    console.warn('[Midtrans] Gagal membuka Snap:', err);
  } finally {
    isOpeningQris.value = false;
  }
}

async function handleKeepAsNormalPost() {
  stopStatusPolling();
  const wasId = activeCheckout.value?.postId;
  if (wasId) {
    try {
      const res = await apiFetch(`/api/posts/${wasId}/publish-regular`, { method: 'POST' });
      if (!res?.success) {
        alert(res?.error || 'Gagal menerbitkan menfess sebagai kiriman biasa.');
        return;
      }
      if (res.data?.status === 'flagged') {
        pendingCreatedPost.value = null;
        closeCreateModal(false);
        alert('Kiriman Anda disimpan dan masuk antrean moderasi Admin sebelum tayang.');
        return;
      }
    } catch (e: any) {
      alert(e?.message || 'Gagal menerbitkan menfess sebagai kiriman biasa.');
      return;
    }
  }
  if (pendingCreatedPost.value) {
    const publishedPill = pendingCreatedPost.value.extra_meta?.category_pill || kategori.value;
    posts.value.unshift({
      ...pendingCreatedPost.value,
      is_boosted: false
    });
    pendingCreatedPost.value = null;
    ensurePublishedPostVisible(publishedPill);
  }
  closeCreateModal(false);
  alert('Kiriman Anda berhasil diterbitkan sebagai Menfess biasa (tanpa disematkan).');
}

async function handleCancelAndDeletePost() {
  const postId = activeCheckout.value?.postId;
  stopStatusPolling();
  if (postId) {
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
      posts.value = posts.value.filter((p) => p.id !== postId);
    } catch (e) {
      console.warn('Gagal menghapus postingan:', e);
    }
  }
  pendingCreatedPost.value = null;
  closeCreateModal(false);
  alert('Kiriman Menfess Anda telah dibatalkan dan dihapus.');
}

function closeCreateModal(shouldDeleteUnpaid: boolean | unknown = true) {
  stopStatusPolling();
  clearAutoCloseTimer();
  const willDelete = typeof shouldDeleteUnpaid === 'boolean' ? shouldDeleteUnpaid : true;
  if (willDelete && activeCheckout.value && activeCheckout.value.status !== 'settlement' && activeCheckout.value.postId) {
    const unpayId = activeCheckout.value.postId;
    apiFetch(`/api/posts/${unpayId}`, { method: 'DELETE' }).catch(() => {});
  }
  isCreateOpen.value = false;
  activeCheckout.value = null;
  pendingCreatedPost.value = null;
  aiPreview.value = null;
  teksKonten.value = '';
  isSuperchatSelected.value = false;
  turnstileToken.value = '';
  removeImage();
  composeResult.value = null;
}

// WebP image compression & 1:1 cropper state (SRS 1.3.3 & NFR-001)
const imagePreview = ref('');
const imageCompressionInfo = ref<{ originalKb: number; compressedKb: number; reduction: number } | null>(null);
const rawImageFile = ref<File | null>(null);
const isCropModalOpen = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

function triggerFileInput() {
  fileInputRef.value?.click();
}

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
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

// Comments modal / drawer state
const isCommentsOpen = ref(false);
const activeCommentPost = ref<FeedPost | null>(null);
const postComments = ref<ModalCommentItem[]>([]);
const isLoadingComments = ref(false);
const commentSubmitError = ref('');
const isSubmittingComment = ref(false);

const activeCommentModalPost = computed<CommentModalPost | null>(() => {
  const post = activeCommentPost.value;
  if (!post) return null;
  return {
    id: post.id,
    user_id: post.user_id,
    teks_konten: post.teks_konten,
    media_url: post.media_url,
    created_at: post.created_at,
    upvotes_count: post.upvotes_count,
    comments_count: post.comments_count,
    topicLabel: getPostTopicKey(post.extra_meta?.category_pill),
    isSuperchat: isSuperchatActive(post),
    superchatRemaining: getSuperchatRemainingLabel(post)
  };
});

onMounted(() => {
  loadPosts();
  expiryTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 60000);
});

onUnmounted(() => {
  stopStatusPolling();
  clearAutoCloseTimer();
  if (expiryTimer) {
    clearInterval(expiryTimer);
    expiryTimer = null;
  }
});

async function loadPosts() {
  isLoading.value = true;
  errorMsg.value = '';
  try {
    const res = await apiFetch('/api/posts', {
      params: { kategori: 'menfess', limit: 50 }
    });
    if (res.success && res.data?.items) {
      posts.value = res.data.items;
      const nextReported = new Set<string>();
      for (const item of res.data.items) {
        if (item.has_reported) nextReported.add(item.id);
      }
      reportedPostIds.value = nextReported;
    }
  } catch (err: any) {
    errorMsg.value = err.message || 'Gagal memuat postingan linimasa';
  } finally {
    isLoading.value = false;
  }
}

// Sinkronisasi topik aktif dengan URL query (?topic=...)
watch(
  () => route.query.topic,
  (q) => {
    const raw = Array.isArray(q) ? q[0] : q;
    selectedTopic.value = findTopicByAny(raw).sidebarLabel;
  },
  { immediate: true }
);

// Buka modal tulis menfess otomatis bila diarahkan dari sidebar halaman lain (?compose=1)
watch(
  () => route.query.compose,
  (composeFlag) => {
    if (composeFlag === '1') {
      const nextQuery: Record<string, any> = { ...route.query };
      delete nextQuery.compose;
      router.replace({ path: '/', query: nextQuery });
      handleOpenCreate();
    }
  },
  { immediate: true }
);

const activeTopicObj = computed(() => findTopicByAny(selectedTopic.value));

const topicCounts = computed<Record<string, number>>(() => {
  const counts: Record<string, number> = { '': posts.value.length };
  for (const t of MENFESS_TOPICS) {
    if (t.slug) counts[t.slug] = 0;
  }
  for (const p of posts.value) {
    const key = getPostTopicKey(p.extra_meta?.category_pill);
    const matched = findTopicByAny(key);
    if (matched.slug) {
      counts[matched.slug] = (counts[matched.slug] || 0) + 1;
    }
  }
  return counts;
});

// Filtered and sorted posts
const displayedPosts = computed(() => {
  let list = [...posts.value];

  // Topic filter
  const filterKey = normalizeTopicKey(activeTopicObj.value.slug);
  if (filterKey) {
    list = list.filter((p) => getPostTopicKey(p.extra_meta?.category_pill) === filterKey);
  }

  // Tab sort (Superchat hanya disematkan selama masih aktif <= 24 jam)
  if (activeTab.value === 'populer') {
    list.sort((a, b) => {
      const aActive = isSuperchatActive(a);
      const bActive = isSuperchatActive(b);
      if (aActive && !bActive) return -1;
      if (!aActive && bActive) return 1;
      return (b.upvotes_count || 0) - (a.upvotes_count || 0);
    });
  } else {
    list.sort((a, b) => {
      const aActive = isSuperchatActive(a);
      const bActive = isSuperchatActive(b);
      if (aActive && !bActive) return -1;
      if (!aActive && bActive) return 1;
      const timeB = b?.created_at ? new Date(b.created_at).getTime() : 0;
      const timeA = a?.created_at ? new Date(a.created_at).getTime() : 0;
      return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
    });
  }

  return list;
});

function handleFilterTopic(topic: string) {
  const matched = findTopicByAny(topic);
  selectedTopic.value = matched.sidebarLabel;
  const nextQuery: Record<string, any> = { ...route.query };
  if (matched.slug) {
    nextQuery.topic = matched.slug;
  } else {
    delete nextQuery.topic;
  }
  router.replace({ path: '/', query: nextQuery });
}

function ensurePublishedPostVisible(categoryPill?: string | null) {
  if (
    activeTopicObj.value.slug &&
    getPostTopicKey(categoryPill) !== normalizeTopicKey(activeTopicObj.value.slug)
  ) {
    handleFilterTopic('Semua cerita');
  }
}

function handleOpenCreate() {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  clearAutoCloseTimer();
  kategori.value = activeTopicObj.value.categoryValue || 'Curhat';
  isCreateOpen.value = true;
  composeResult.value = null;
  aiPreview.value = null;
  activeCheckout.value = null;
  if (authStore.isSuspended) {
    isSuperchatSelected.value = false;
  }
  removeImage();
}

async function handleVote(post: FeedPost, direction: 'up' | 'down') {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }

  // Optimistic UI toggle
  const prevVote = post.user_vote;
  const prevCount = post.upvotes_count || 0;

  if (post.user_vote === direction) {
    post.user_vote = null;
    if (direction === 'up') post.upvotes_count = Math.max(0, post.upvotes_count - 1);
  } else {
    if (direction === 'up') {
      post.upvotes_count += (post.user_vote === 'down' ? 2 : 1);
    } else {
      post.upvotes_count = Math.max(0, post.upvotes_count - (post.user_vote === 'up' ? 2 : 1));
    }
    post.user_vote = direction;
  }

  try {
    const res = await apiFetch(`/api/posts/${post.id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ type: direction })
    });
    if (res.success && res.data) {
      post.upvotes_count = res.data.upvotes_count ?? res.data.upvotes ?? post.upvotes_count;
      post.user_vote = res.data.user_vote;
    }
  } catch (err: any) {
    // Revert optimistic on error
    post.user_vote = prevVote;
    post.upvotes_count = prevCount;
    console.error('Vote gagal:', err);
  }
}

async function handleSubmitPost() {
  if (!isTextValid.value || isSubmitting.value || Boolean(activeCheckout.value)) return;

  if (!turnstileToken.value) {
    composeResult.value = {
      success: false,
      flagged: false,
      message: 'Silakan tunggu verifikasi Cloudflare Turnstile selesai sebelum mengirim.'
    };
    return;
  }

  isSubmitting.value = true;
  composeResult.value = null;
  aiPreview.value = null;

  try {
    // AI dievaluasi 1x saja di server saat tombol Kirim ditekan
    const submittedText = teksKonten.value;
    const superchatChoice = authStore.isSuspended ? false : isSuperchatSelected.value;
    const res = await apiFetch('/api/posts/menfess', {
      method: 'POST',
      body: JSON.stringify({
        teks_konten: submittedText,
        media_url: imagePreview.value || undefined,
        category_pill: kategori.value,
        is_superchat: superchatChoice,
        turnstile_token: turnstileToken.value
      })
    });

    if (res.flagged) {
      clearAutoCloseTimer();
      if (res.suspended_review) {
        authStore.fetchCurrentUser();
      }
      aiPreview.value = buildAiResultFromPost(res, submittedText);
      composeResult.value = {
        success: true,
        flagged: true,
        message: res.suspended_review
          ? res.message ||
            'Akun Anda sedang dalam Mode Pantau (Flag) oleh Admin. Kiriman disimpan dan menunggu tinjauan Admin sebelum tayang.'
          : 'Konten Anda terdeteksi melanggar pedoman dan masuk antrean tinjauan admin. Anda dapat memperbaiki kalimat di atas lalu kirim ulang, atau tutup jendela ini.'
      };
      return;
    }

    const postObj = (res.data as any).post || res.data;

    // Jika TIDAK memilih Superchat (Menfess reguler bebas biaya)
    if (!isSuperchatSelected.value) {
      if (postObj && postObj.id) {
        posts.value.unshift({
          ...postObj,
          comments_count: postObj.comments_count || 0
        });
        ensurePublishedPostVisible(postObj.extra_meta?.category_pill || kategori.value);
      }

      const hasSanitized =
        (res.sanitization?.nimMaskedCount || 0) > 0 ||
        (res.sanitization?.phoneMaskedCount || 0) > 0;
      if (hasSanitized) {
        aiPreview.value = buildAiResultFromPost(res, submittedText);
      }

      composeResult.value = {
        success: true,
        flagged: false,
        message: 'Menfess berhasil dikirim dan ditayangkan!'
      };

      clearAutoCloseTimer();
      autoCloseTimer = setTimeout(() => {
        closeCreateModal(false);
      }, hasSanitized ? 2000 : 1500);
      return;
    }

    // Jika MEMILIH Superchat (Berbayar Rp5.000)
    // Postingan berstatus 'pending_payment' dan BELUM ditayangkan ke linimasa
    if (postObj && postObj.id) {
      pendingCreatedPost.value = {
        ...postObj,
        comments_count: postObj.comments_count || 0
      };

      try {
        const checkoutRes = await apiFetch('/api/transactions/checkout', {
          method: 'POST',
          body: JSON.stringify({
            post_id: postObj.id,
            feature_type: 'superchat',
            gross_amount: SUPERCHAT_PRICE,
            duration_days: 1
          })
        });

        if (checkoutRes.success && checkoutRes.data) {
          activeCheckout.value = {
            orderId: checkoutRes.data.orderId,
            token: checkoutRes.data.token,
            redirectUrl: checkoutRes.data.redirectUrl,
            grossAmount: checkoutRes.data.grossAmount,
            status: 'pending',
            postId: postObj.id
          };

          // Mulai polling verifikasi webhook otomatis
          startStatusPolling(checkoutRes.data.orderId, postObj.id);

          composeResult.value = {
            success: true,
            flagged: false,
            message: 'Draf menfess dibuat! Silakan selesaikan pembayaran QRIS untuk menyematkan ke urutan teratas.'
          };

          // Munculkan pop-up Snap secara halus
          await triggerSnapPay(checkoutRes.data.token);
          return;
        }
        await apiFetch(`/api/posts/${postObj.id}`, { method: 'DELETE' }).catch(() => {});
        pendingCreatedPost.value = null;
        composeResult.value = {
          success: false,
          flagged: false,
          message: checkoutRes?.error || 'Gagal menyiapkan pembayaran QRIS Superchat. Silakan coba kirim ulang.'
        };
      } catch (checkoutErr: any) {
        console.warn('Gagal checkout superchat:', checkoutErr);
        await apiFetch(`/api/posts/${postObj.id}`, { method: 'DELETE' }).catch(() => {});
        pendingCreatedPost.value = null;
        composeResult.value = {
          success: false,
          flagged: false,
          message: checkoutErr.message || 'Gagal memproses transaksi Superchat. Draf dibatalkan, silakan coba lagi.'
        };
      }
    }
  } catch (err: any) {
    composeResult.value = {
      success: false,
      message: err.message || 'Gagal mengirim menfess'
    };
  } finally {
    turnstileToken.value = '';
    isSubmitting.value = false;
  }
}

// Comments handler
let commentsRequestSeq = 0;

async function openComments(post: FeedPost) {
  const reqSeq = ++commentsRequestSeq;
  activeCommentPost.value = post;
  isCommentsOpen.value = true;
  postComments.value = [];
  commentSubmitError.value = '';
  isLoadingComments.value = true;

  try {
    const res = await apiFetch(`/api/posts/${post.id}/comments`);
    if (reqSeq !== commentsRequestSeq || !isCommentsOpen.value || activeCommentPost.value?.id !== post.id) {
      return;
    }
    if (res.success && res.data) {
      postComments.value = Array.isArray(res.data) ? res.data : (res.data?.comments || []);
    }
  } catch (err) {
    if (reqSeq === commentsRequestSeq) {
      console.error('Gagal memuat komentar:', err);
    }
  } finally {
    if (reqSeq === commentsRequestSeq) {
      isLoadingComments.value = false;
    }
  }
}

async function submitComment(payload: { isi_komentar: string; parent_id: string | null }) {
  const cleanText = payload.isi_komentar.trim();
  const targetPost = activeCommentPost.value;
  if (!cleanText || !targetPost || isSubmittingComment.value) return;

  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }

  isSubmittingComment.value = true;
  commentSubmitError.value = '';
  try {
    const res = await apiFetch(`/api/posts/${targetPost.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        isi_komentar: cleanText,
        parent_id: payload.parent_id
      })
    });

    if (res.success && res.data) {
      const commentItem = (res.data as any).comment || res.data;
      targetPost.comments_count = (targetPost.comments_count || 0) + 1;
      if (activeCommentPost.value?.id === targetPost.id && isCommentsOpen.value) {
        postComments.value.push({
          id: commentItem.id || 'c-' + Date.now(),
          post_id: targetPost.id,
          user_id: commentItem.user_id,
          author_key: commentItem.author_key,
          is_op: commentItem.is_op,
          is_self: commentItem.is_self ?? true,
          parent_id: commentItem.parent_id ?? payload.parent_id ?? null,
          isi_komentar: commentItem.isi_komentar || commentItem.konten || cleanText,
          created_at: commentItem.created_at || new Date().toISOString()
        });
      }
    }
  } catch (err: any) {
    if (activeCommentPost.value?.id === targetPost.id && isCommentsOpen.value) {
      commentSubmitError.value = err.message || 'Gagal mengirim komentar';
    }
  } finally {
    isSubmittingComment.value = false;
  }
}

function formatRelativeTime(dateStr?: string): string {
  if (!dateStr) return 'Baru saja';
  const diff = Date.now() - new Date(dateStr).getTime();
  if (isNaN(diff)) return 'Baru saja';
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'Baru saja';
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

// Report Menfess Modal State
const isReportModalOpen = ref(false);
const reportingPost = ref<FeedPost | null>(null);
const reportedPostIds = ref<Set<string>>(new Set());

function openReportModal(post: FeedPost) {
  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }
  reportingPost.value = post;
  isReportModalOpen.value = true;
}

function handlePostReported(postId: string) {
  const next = new Set(reportedPostIds.value);
  next.add(postId);
  reportedPostIds.value = next;
}

// Reset state vote & laporan lokal saat logout, atau muat ulang saat ganti akun
watch(
  () => authStore.user?.id,
  (newId, oldId) => {
    if (!newId) {
      posts.value = posts.value.map((p) => ({
        ...p,
        user_vote: null,
        is_owner: false
      }));
      reportedPostIds.value = new Set();
    } else if (newId !== oldId) {
      loadPosts();
    }
  }
);
</script>

<template>
  <!-- Wrapper halaman Linimasa: flex-col di mobile/tablet, flex-row dengan Sidebar di desktop (lg >= 1024px) -->
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Sidebar Kiri: menu navigasi & filter topik (hanya tampil di desktop lg:flex) -->
    <AppSidebar
      :active-topic="selectedTopic"
      :topic-counts="topicCounts"
      @open-create="handleOpenCreate"
      @filter-topic="handleFilterTopic"
    />

    <!-- Area Konten Feed Utama: flex-1 mengisi sisa lebar layar, min-w-0 mencegah overflow horizontal -->
    <div class="flex-1 min-w-0 w-full">
      <!-- Header Section -->
      <div class="mb-6">
        <div class="text-[11px] font-semibold text-ink-muted tracking-wider uppercase mb-1">
          MENFESS / LINIMASA KAMPUS
        </div>
        <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight">
          Yang lagi lewat.
        </h1>
        <p class="text-xs sm:text-sm text-ink-muted mt-1.5">
          Cerita kecil, pertanyaan besar, dan hal-hal di sela kelas.
        </p>
      </div>

      <!-- Banner Mode Pantau jika akun berstatus Flag (suspended) -->
      <SuspendedNoticeBanner v-if="authStore.isSuspended" class="mb-4" />

      <!-- Komponen Pemicu Tulis Menfess (terpisah di components/menfess/MenfessComposerBar.vue) -->
      <MenfessComposerBar @open-create="handleOpenCreate" />

      <!-- Chip Filter Topik: tampil di mobile/tablet, serta tetap tampil di desktop khusus Admin -->
      <div
        class="items-center gap-1.5 overflow-x-auto pb-2 mb-3 text-xs"
        :class="authStore.isAdmin ? 'flex' : 'flex lg:hidden'"
      >
        <button
          v-for="t in MENFESS_TOPICS"
          :key="t.sidebarLabel"
          type="button"
          @click="handleFilterTopic(t.sidebarLabel)"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap transition-colors border cursor-pointer"
          :class="
            activeTopicObj.slug === t.slug
              ? 'bg-primary-soft border-primary/30 text-primary font-bold'
              : 'bg-surface border-border text-ink-muted hover:text-ink font-medium'
          "
        >
          {{ t.sidebarLabel }}
        </button>
      </div>

      <!-- Feed Sorting Tabs (Sesuai Figma) -->
      <div class="flex items-center gap-6 border-b border-border pb-2.5 mb-6 text-xs font-semibold">
        <button
          @click="activeTab = 'terbaru'"
          class="pb-1 transition-colors relative cursor-pointer"
          :class="activeTab === 'terbaru' ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
        >
          Terbaru
        </button>
        <button
          @click="activeTab = 'populer'"
          class="pb-1 transition-colors relative cursor-pointer"
          :class="activeTab === 'populer' ? 'text-ink border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
        >
          Populer
        </button>
      </div>

      <!-- Active Topic Indicator Banner -->
      <div
        v-if="activeTopicObj.slug"
        class="flex items-center justify-between gap-3 px-3.5 py-2.5 mb-4 bg-primary-soft border border-primary/20 rounded-sm text-xs"
      >
        <div class="text-ink">
          Menampilkan topik
          <span class="font-bold text-primary">{{ activeTopicObj.sidebarLabel }}</span>
          <span class="text-ink-muted"> · {{ displayedPosts.length }} cerita</span>
        </div>
        <button
          type="button"
          @click="handleFilterTopic('Semua cerita')"
          class="text-[11px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
        >
          Tampilkan semua ×
        </button>
      </div>

      <!-- Loading State -->
      <div v-if="isLoading" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
        <Loader2 class="w-5 h-5 animate-spin text-primary" />
        <span>Memuat cerita terbaru...</span>
      </div>

      <!-- Error State -->
      <div v-else-if="errorMsg" class="p-4 bg-red-50 border border-red-200 text-red-700 text-xs rounded-sm mb-4">
        {{ errorMsg }}
      </div>

      <!-- Empty State -->
      <div v-else-if="displayedPosts.length === 0" class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-3">
        <p>
          <template v-if="activeTopicObj.slug">
            Belum ada cerita di topik <span class="font-bold text-ink">{{ activeTopicObj.sidebarLabel }}</span>. Jadilah yang pertama menulis menfess di topik ini!
          </template>
          <template v-else>
            Belum ada cerita di topik ini. Jadilah yang pertama menulis menfess!
          </template>
        </p>
        <div v-if="activeTopicObj.slug" class="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            @click="handleFilterTopic('Semua cerita')"
            class="px-3.5 py-2 bg-canvas border border-border text-ink font-semibold rounded-sm hover:bg-surface-muted transition-colors cursor-pointer"
          >
            Lihat semua cerita
          </button>
          <button
            type="button"
            @click="handleOpenCreate"
            class="px-3.5 py-2 bg-primary hover:bg-primary-hover text-white font-semibold rounded-sm transition-colors cursor-pointer"
          >
            Tulis Menfess
          </button>
        </div>
      </div>

      <!-- Feed Items List -->
      <div v-else class="space-y-4">
        <article
          v-for="post in displayedPosts"
          :key="post.id"
          class="p-5 sm:p-6 transition-all rounded-sm border"
          :class="[
            isSuperchatActive(post)
              ? 'bg-primary-soft border-primary/20 border-t-2 border-t-primary'
              : 'bg-surface border-border hover:border-ink/30'
          ]"
        >
          <!-- Superchat Banner (Aktif 24 Jam, setelah itu otomatis jadi chat biasa) -->
          <div v-if="isSuperchatActive(post)" class="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-primary/10">
            <span class="text-[11px] font-bold tracking-wider text-primary flex items-center gap-1.5 uppercase">
              <Sparkles class="w-3.5 h-3.5" />
              SUPERCHAT / PINNED POST (24 JAM)
            </span>
            <span
              v-if="getSuperchatRemainingLabel(post)"
              class="text-[10px] font-semibold text-primary/80 flex items-center gap-1 shrink-0"
            >
              <Clock class="w-3 h-3" />
              <span>{{ getSuperchatRemainingLabel(post) }}</span>
            </span>
          </div>

          <!-- Metadata Post (Tag & Time) -->
          <div class="flex items-center justify-between text-xs mb-2">
            <button
              type="button"
              @click="handleFilterTopic(post.extra_meta?.category_pill || 'curhat')"
              class="font-bold text-primary hover:underline cursor-pointer"
            >
              #{{ getPostTopicKey(post.extra_meta?.category_pill) }}
            </button>
            <span class="text-ink-muted">Anonim · {{ formatRelativeTime(post.created_at) }}</span>
          </div>

          <!-- Post Content (Serif Typography Lora Sesuai Figma; URL YouTube disembunyikan saat card preview tampil) -->
          <p
            v-if="stripYouTubeLinkFromText(post.teks_konten)"
            class="font-serif text-base sm:text-[17px] text-ink leading-relaxed my-3 whitespace-pre-line"
          >
            {{ stripYouTubeLinkFromText(post.teks_konten) }}
          </p>

          <!-- Preview Thumbnail YouTube Adaptif (Landscape 16:9 / Portrait Shorts Ringkas) -->
          <YouTubePreviewCard :text="post.teks_konten" class="my-3" />

          <!-- Media / Foto Menfess kotak 1:1 proporsional agar tidak terlalu panjang di desktop -->
          <div v-if="post.media_url" class="my-3 w-full max-w-[360px] sm:max-w-[400px] aspect-square bg-surface-muted rounded-sm overflow-hidden border border-border">
            <img :src="post.media_url" alt="Media menfess" class="w-full h-full object-cover" />
          </div>

          <!-- Interaction Bar (Sesuai Figma) -->
          <div class="flex items-center justify-between pt-3 mt-2 border-t border-border/40 text-xs">
            <div class="flex items-center gap-3">
              <!-- Combined Up/Downvote Pill -->
              <div class="inline-flex items-center bg-surface border border-border rounded-sm overflow-hidden text-xs">
                <button
                  @click="handleVote(post, 'up')"
                  class="px-2.5 py-1 hover:bg-canvas transition-colors flex items-center gap-1 font-semibold"
                  :class="post.user_vote === 'up' ? 'text-primary bg-primary-soft' : 'text-ink'"
                  title="Upvote"
                >
                  <span class="font-bold">↑</span>
                  <span>{{ post.upvotes_count }}</span>
                </button>
                <span class="h-3 w-px bg-border"></span>
                <button
                  @click="handleVote(post, 'down')"
                  class="px-2 py-1 hover:bg-canvas transition-colors"
                  :class="post.user_vote === 'down' ? 'text-red-600 bg-red-50' : 'text-ink-muted hover:text-ink'"
                  title="Downvote"
                >
                  ↓
                </button>
              </div>

              <!-- Comment Button -->
              <button
                @click="openComments(post)"
                class="inline-flex items-center gap-1.5 px-2.5 py-1 text-ink-muted hover:text-ink transition-colors font-medium cursor-pointer"
              >
                <MessageSquare class="w-3.5 h-3.5" />
                <span>{{ post.comments_count }}</span>
              </button>
            </div>

            <!-- Report Link -->
            <button
              type="button"
              @click="openReportModal(post)"
              class="text-[11px] flex items-center gap-1 transition-colors cursor-pointer"
              :class="
                reportedPostIds.has(post.id)
                  ? 'text-emerald-700 font-semibold'
                  : 'text-ink-muted hover:text-red-700'
              "
            >
              <Flag class="w-3 h-3" />
              <span>{{ reportedPostIds.has(post.id) ? 'Dilaporkan' : 'Laporkan' }}</span>
            </button>
          </div>
        </article>
      </div>

      <!-- Load More Button (Sesuai Figma) -->
      <div v-if="displayedPosts.length > 0" class="mt-8 text-center">
        <button
          @click="loadPosts"
          class="px-6 py-2.5 bg-surface border border-border text-xs font-semibold text-ink hover:bg-surface-muted transition-colors rounded-sm shadow-xs inline-flex items-center gap-1.5"
        >
          <span>Segarkan cerita</span>
          <span>↻</span>
        </button>
      </div>
    </div>

    <!-- Modal Tulis Menfess & Pembayaran Superchat: dibatasi tinggi maksimal 90vh dengan scroll vertikal internal (overflow-y-auto) -->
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

          <div class="text-[10px] font-bold text-ink-muted tracking-wider uppercase">
            CERITA BARU / ANGGOTA
          </div>
          <h2 class="font-serif text-2xl sm:text-3xl text-ink font-normal mt-0.5">
            {{ activeCheckout ? 'Pembayaran Superchat' : 'Menfessin aja.' }}
          </h2>
        </div>

        <!-- Scrollable Modal Body -->
        <div class="p-5 sm:px-7 sm:py-5 overflow-y-auto flex-1">
        <!-- TAMPILAN PEMBAYARAN SUPERCHAT JIKA SEDANG CHECKOUT -->
        <div v-if="activeCheckout" class="space-y-4 text-xs">
          <!-- Kartu Status Pembayaran / Transaksi -->
          <div class="bg-surface border border-border rounded-sm p-4 space-y-3">
            <div class="flex items-center justify-between gap-2 pb-3 border-b border-border/70">
              <div class="flex items-center gap-2 font-bold text-ink">
                <CheckCircle2 v-if="activeCheckout.status === 'settlement'" class="w-4 h-4 text-emerald-700 shrink-0" />
                <Loader2 v-else-if="activeCheckout.status === 'pending'" class="w-4 h-4 text-amber-600 animate-spin shrink-0" />
                <AlertTriangle v-else class="w-4 h-4 text-red-600 shrink-0" />
                <span>Status Transaksi</span>
              </div>
              <span
                class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase"
                :class="
                  activeCheckout.status === 'settlement'
                    ? 'bg-emerald-100 text-emerald-800'
                    : activeCheckout.status === 'expire' || activeCheckout.status === 'cancel'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-amber-100 text-amber-900'
                "
              >
                {{
                  activeCheckout.status === 'settlement'
                    ? '✓ Lunas'
                    : activeCheckout.status === 'expire'
                    ? 'Kedaluwarsa'
                    : activeCheckout.status === 'cancel'
                    ? 'Dibatalkan'
                    : 'Menunggu Pembayaran'
                }}
              </span>
            </div>

            <div class="space-y-2 text-[11px]">
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Order ID</span>
                <span class="font-mono font-semibold text-ink text-right break-all">{{ activeCheckout.orderId }}</span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Layanan</span>
                <span class="font-semibold text-primary flex items-center gap-1">
                  <Sparkles class="w-3.5 h-3.5" />
                  <span>Superchat / Pinned Post (24 Jam)</span>
                </span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Total Pembayaran</span>
                <span class="font-bold text-ink text-sm">
                  Rp{{ activeCheckout.grossAmount.toLocaleString('id-ID') }}
                </span>
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-ink-muted">Status</span>
                <span
                  class="font-semibold"
                  :class="
                    activeCheckout.status === 'settlement'
                      ? 'text-emerald-700'
                      : activeCheckout.status === 'expire' || activeCheckout.status === 'cancel'
                      ? 'text-red-700'
                      : 'text-amber-800'
                  "
                >
                  {{
                    activeCheckout.status === 'settlement'
                      ? 'Lunas (Settlement)'
                      : activeCheckout.status === 'expire'
                      ? 'Kedaluwarsa'
                      : activeCheckout.status === 'cancel'
                      ? 'Dibatalkan'
                      : 'Menunggu Pembayaran QRIS'
                  }}
                </span>
              </div>
            </div>
          </div>

          <div
            v-if="composeResult && activeCheckout.status !== 'settlement'"
            class="p-3 rounded-sm text-[11px] font-medium bg-amber-50 border border-amber-200 text-amber-900"
          >
            {{ composeResult.message }}
          </div>

          <!-- Action Buttons when activeCheckout is pending / expired / cancelled -->
          <div v-if="activeCheckout.status !== 'settlement'" class="space-y-2.5 pt-1">
            <template v-if="activeCheckout.status === 'pending'">
              <button
                type="button"
                @click="triggerSnapPay()"
                :disabled="isOpeningQris"
                class="w-full py-2.5 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Loader2 v-if="isOpeningQris" class="w-3.5 h-3.5 animate-spin" />
                <QrCode v-else class="w-3.5 h-3.5" />
                <span>{{ isOpeningQris ? 'Menghubungkan Midtrans...' : 'Buka Pop-up QRIS Midtrans' }}</span>
              </button>
              <p class="text-[10px] text-ink-muted text-center">
                Jika pop-up Midtrans sempat tertutup (tombol X), klik tombol di atas untuk membukanya kembali.
              </p>
            </template>

            <div class="pt-2 border-t border-border space-y-1.5">
              <div class="text-[10px] text-ink-muted text-center">
                {{
                  activeCheckout.status === 'pending'
                    ? 'Batal bayar Superchat?'
                    : 'Ingin menayangkan Menfess ini sebagai kiriman biasa atau menghapus draf?'
                }}
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  @click="handleKeepAsNormalPost"
                  class="py-1.5 px-2 bg-surface border border-border hover:bg-surface-muted text-ink text-[11px] font-semibold rounded-xs transition-colors text-center cursor-pointer"
                >
                  Tetap Kirim Biasa
                </button>
                <button
                  type="button"
                  @click="handleCancelAndDeletePost"
                  class="py-1.5 px-2 bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 text-[11px] font-semibold rounded-xs transition-colors text-center flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Trash2 class="w-3 h-3" />
                  <span>Hapus Kiriman</span>
                </button>
              </div>
            </div>
          </div>

          <div
            v-else-if="activeCheckout.status === 'settlement'"
            class="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-xs flex flex-col gap-2"
          >
            <div class="flex items-center gap-1.5">
              <CheckCircle2 class="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Superchat aktif! Postingan Anda disematkan di urutan teratas linimasa.</span>
            </div>
            <button
              type="button"
              @click="closeCreateModal(false)"
              class="w-full py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xs transition-colors cursor-pointer"
            >
              Selesai & Lihat Linimasa
            </button>
          </div>
        </div>

        <!-- FORM TULIS MENFESS -->
        <div v-else class="space-y-4">
          <SuspendedNoticeBanner v-if="authStore.isSuspended" compact />

          <!-- Info Box Doxxing -->
          <div class="border-l-4 border-primary bg-primary-soft p-3.5 text-xs text-ink leading-relaxed">
            <span class="font-bold text-primary block mb-0.5">Identitasmu tidak ikut tampil.</span>
            Jangan cantumkan nama asli, nomor HP, atau NIM siapa pun. Sistem otomatis menyamarkan data pribadi dan memoderasi ujaran kebencian.
          </div>

          <!-- Kategori Selector -->
          <div>
            <label class="block text-xs font-semibold text-ink mb-1">Kategori *</label>
            <select
              v-model="kategori"
              class="w-full p-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink font-medium"
            >
              <option>Curhat</option>
              <option>Info kampus</option>
              <option>Akademik</option>
              <option>Tanya</option>
              <option>Apresiasi</option>
            </select>
          </div>

          <!-- Cerita Input -->
          <div>
            <div class="flex items-center justify-between text-xs mb-1">
              <label class="font-semibold text-ink">Ceritamu *</label>
              <span
                class="text-[11px]"
                :class="
                  isTextTooShort || isTextTooLong
                    ? 'text-red-600 font-semibold'
                    : isTextValid
                    ? 'text-emerald-700 font-semibold'
                    : 'text-ink-muted'
                "
              >
                {{ teksKonten.length }} / 1.000 karakter
              </span>
            </div>
            <textarea
              v-model="teksKonten"
              rows="5"
              placeholder="Tulis ceritamu di sini (minimal 5 karakter)..."
              class="w-full p-3 bg-surface border text-xs font-serif rounded-sm focus:outline-none leading-relaxed transition-colors"
              :class="isTextTooShort || isTextTooLong ? 'border-red-400 focus:border-red-500' : 'border-border focus:border-ink'"
            ></textarea>
            <p v-if="isTextTooShort" class="text-[11px] text-red-600 font-medium mt-1">
              Menfess minimal 5 karakter (kurang {{ MIN_MENFESS_CHARS - trimmedTextLength }} karakter lagi).
            </p>
            <p v-else-if="isTextTooLong" class="text-[11px] text-red-600 font-medium mt-1">
              Maksimal 1.000 karakter.
            </p>
            <p v-else class="text-[10px] text-ink-muted mt-1">
              Wajib diisi (minimal 5 karakter). Format NIM dan nomor telepon seluler akan otomatis disesuaikan demi privasi.
            </p>

            <!-- Live Preview Thumbnail YouTube saat Menulis -->
            <YouTubePreviewCard :text="teksKonten" compact class="mt-2.5" />

            <!-- Live AI NLP & Privacy Moderation Inspector -->
            <div
              v-if="aiPreview"
              class="mt-2.5 p-3 rounded-sm border transition-all text-xs"
              :class="aiPreview?.isSafe ? 'bg-emerald-50/50 border-emerald-300' : 'bg-amber-50/70 border-amber-300'"
            >
              <div class="flex items-center justify-between font-semibold mb-1.5">
                <div class="flex items-center gap-1.5">
                  <Wand2 class="w-3.5 h-3.5" :class="aiPreview?.isSafe ? 'text-emerald-700' : 'text-amber-700'" />
                  <span class="text-[11px] font-bold text-ink">
                    Inspeksi AI Kontekstual
                  </span>
                </div>
                <span
                  v-if="aiPreview"
                  class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase tracking-wider"
                  :class="aiPreview.isSafe ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'"
                >
                  {{ aiPreview.isSafe ? 'Lolos Otomatis' : 'Tertahan (Flagged)' }}
                </span>
              </div>

              <div v-if="aiPreview" class="space-y-1.5 text-[11px]">
                <div class="flex items-center justify-between text-ink">
                  <span>Skor Risiko AI:</span>
                  <span class="font-mono font-bold" :class="(aiPreview.aiScore ?? 0) >= 0.70 ? 'text-red-700' : 'text-emerald-700'">
                    {{ (aiPreview.aiScore ?? 0).toFixed(2) }} / 1.00 {{ (aiPreview.aiScore ?? 0) >= 0.70 ? '(≥ 0.70 Ditahan Admin)' : '(< 0.70 Aman)' }}
                  </span>
                </div>

                <!-- Progress Bar Skala Skor AI -->
                <div class="w-full bg-border/60 h-1.5 rounded-full overflow-hidden">
                  <div
                    class="h-full transition-all duration-300 rounded-full"
                    :class="(aiPreview.aiScore ?? 0) >= 0.70 ? 'bg-red-600' : 'bg-emerald-600'"
                    :style="{ width: `${Math.min(100, Math.max(5, (aiPreview.aiScore ?? 0) * 100))}%` }"
                  ></div>
                </div>

                <!-- Flag Badges jika terdeteksi pelanggaran -->
                <div v-if="aiPreview.flags && aiPreview.flags.length > 0" class="flex flex-wrap gap-1 pt-0.5">
                  <span
                    v-for="fl in aiPreview.flags"
                    :key="fl"
                    class="px-1.5 py-0.5 bg-red-100 text-red-800 border border-red-200 rounded-xs text-[10px] font-bold uppercase"
                  >
                    {{ fl.replace(/_/g, ' ') }}
                  </span>
                </div>

                <!-- Sanitasi Preview Info -->
                <div v-if="aiPreview.nimMaskedCount > 0 || aiPreview.phoneMaskedCount > 0" class="pt-1 space-y-1">
                  <div
                    class="font-medium flex items-center gap-1"
                    :class="aiPreview.isSafe ? 'text-emerald-800' : 'text-red-800'"
                  >
                    <CheckCircle2 class="w-3.5 h-3.5 shrink-0" :class="aiPreview.isSafe ? 'text-emerald-700' : 'text-red-700'" />
                    <span>
                      {{
                        aiPreview.isSafe
                          ? `Sensor Parsial (Konteks Baik): ${aiPreview.nimMaskedCount} NIM & ${aiPreview.phoneMaskedCount} No. HP disamarkan sebagian.`
                          : `Sensor Penuh (Konteks Negatif): ${aiPreview.nimMaskedCount} NIM & ${aiPreview.phoneMaskedCount} No. HP disensor penuh.`
                      }}
                    </span>
                  </div>
                  <div class="p-2 bg-surface/80 border border-border/80 rounded-xs text-[11px] font-serif text-ink">
                    <span class="font-sans text-[10px] font-bold uppercase text-ink-muted block mb-0.5">Pratinjau Hasil Sanitasi:</span>
                    “{{ aiPreview.sanitizedText }}”
                  </div>
                </div>

                <!-- Reason / Flag Info -->
                <div
                  v-if="aiPreview.reason"
                  class="font-medium leading-snug"
                  :class="aiPreview.isSafe ? 'text-emerald-800' : 'text-amber-950'"
                >
                  {{ aiPreview.reason }}
                </div>
              </div>
            </div>
          </div>

          <!-- Tambahkan Foto Section (SRS 1.3.3 & NFR-001: WebP ≤100 KB) -->
          <div>
            <input
              ref="fileInputRef"
              type="file"
              accept="image/*"
              class="hidden"
              @change="handleFileSelect"
            />

            <!-- Preview Image 1:1 jika sudah dipilih + tombol Crop ulang -->
            <div v-if="imagePreview" class="relative w-full max-w-[240px] mx-auto aspect-square bg-canvas border border-border rounded-sm overflow-hidden mb-2">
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

            <!-- Button Tambah Foto -->
            <div v-else class="flex flex-wrap items-center gap-3">
              <button
                type="button"
                @click="triggerFileInput"
                class="inline-flex items-center gap-1.5 px-3 py-2 bg-surface border border-border text-xs font-semibold text-ink hover:bg-surface-muted rounded-sm transition-colors cursor-pointer"
              >
                <ImageIcon class="w-3.5 h-3.5" />
                <span>Tambahkan foto</span>
              </button>
              <span class="text-[10px] text-ink-muted">
                Opsional · Bisa di-crop 1:1 · otomatis WebP ≤100 KB
              </span>
            </div>
          </div>

          <!-- Toggle Superchat Option -->
          <label
            class="p-3.5 bg-primary-soft border border-primary/25 rounded-sm transition-all flex items-start gap-2.5 select-none"
            :class="authStore.isSuspended ? 'opacity-60 cursor-not-allowed pointer-events-none' : 'cursor-pointer hover:border-primary'"
          >
            <input
              type="checkbox"
              v-model="isSuperchatSelected"
              :disabled="authStore.isSuspended"
              class="accent-primary mt-0.5 w-4 h-4 cursor-pointer"
            />
            <div class="text-xs flex-1">
              <div class="font-bold text-primary flex items-center justify-between gap-2">
                <span class="flex items-center gap-1.5">
                  <Sparkles class="w-3.5 h-3.5" />
                  Pakai Superchat / Pinned Post
                </span>
                <span
                  class="text-[10px] font-bold px-2 py-0.5 rounded-xs"
                  :class="isSuperchatSelected && !authStore.isSuspended ? 'bg-primary text-white' : 'bg-surface text-primary border border-primary/20'"
                >
                  {{
                    authStore.isSuspended
                      ? 'Dinonaktifkan'
                      : isSuperchatSelected
                      ? 'Aktif · 24 Jam (Rp5.000)'
                      : '+Rp5.000 · 24 Jam'
                  }}
                </span>
              </div>
              <div class="text-ink-muted text-[11px] mt-0.5 leading-normal">
                {{
                  authStore.isSuspended
                    ? 'Superchat tidak tersedia sementara selama akun dalam Mode Pantau.'
                    : 'Disematkan di urutan teratas linimasa selama 24 jam, lalu otomatis kembali menjadi menfess biasa.'
                }}
              </div>
            </div>
          </label>

          <!-- Cloudflare Turnstile Verification Widget -->
          <TurnstileWidget v-model="turnstileToken" />

          <!-- Status Alert Box -->
          <div
            v-if="composeResult"
            class="p-3 rounded-sm text-xs font-semibold flex items-center gap-2"
            :class="[
              composeResult.flagged
                ? 'bg-amber-50 border border-amber-200 text-amber-900'
                : composeResult.success
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                : 'bg-red-50 border border-red-200 text-red-800'
            ]"
          >
            <AlertTriangle v-if="composeResult.flagged" class="w-4 h-4 text-amber-700 shrink-0" />
            <CheckCircle2 v-else-if="composeResult.success" class="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{{ composeResult.message }}</span>
          </div>

          <!-- Buttons -->
          <div class="flex items-center gap-3 pt-2">
            <button
              @click="handleSubmitPost"
              :disabled="!isTextValid || isSubmitting || !turnstileToken || Boolean(composeResult?.success && !composeResult?.flagged)"
              class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-5 py-2.5 rounded-sm transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
            >
              <Loader2 v-if="isSubmitting || (!turnstileToken && isTextValid)" class="w-3.5 h-3.5 animate-spin" />
              <span>
                {{
                  isSubmitting
                    ? 'Mengevaluasi AI & Mengirim...'
                    : !turnstileToken && isTextValid
                    ? 'Menunggu Cloudflare...'
                    : isSuperchatSelected
                    ? 'Kirim & Bayar Superchat (Rp5.000)'
                    : 'Kirim Menfess'
                }}
              </span>
            </button>
            <button
              @click="closeCreateModal(true)"
              class="bg-surface border border-border text-ink hover:bg-surface-muted text-xs font-semibold px-4 py-2.5 rounded-sm transition-colors cursor-pointer"
            >
              {{ composeResult?.flagged ? 'Tutup' : 'Batal' }}
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>

    <!-- MODAL DISKUSI & KOMENTAR BERUTAS -->
    <MenfessCommentsModal
      :open="isCommentsOpen"
      :post="activeCommentModalPost"
      :comments="postComments"
      :is-loading="isLoadingComments"
      :is-submitting="isSubmittingComment"
      :submit-error="commentSubmitError"
      :is-authenticated="authStore.isAuthenticated"
      :is-suspended="authStore.isSuspended"
      :current-user-id="authStore.user?.id"
      @close="isCommentsOpen = false"
      @submit="submitComment"
      @login="router.push('/login')"
    />

    <!-- MODAL LAPORKAN MENFESS -->
    <ReportPostModal
      :open="isReportModalOpen"
      :post-id="reportingPost?.id || ''"
      :post-snippet="reportingPost?.teks_konten || ''"
      category-label="Menfess"
      @close="isReportModalOpen = false"
      @reported="handlePostReported"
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
