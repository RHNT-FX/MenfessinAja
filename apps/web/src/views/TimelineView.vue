<script setup lang="ts">
import AppSidebar from '@/components/layout/AppSidebar.vue';
import ReportPostModal from '@/components/common/ReportPostModal.vue';
import TurnstileWidget from '@/components/common/TurnstileWidget.vue';
import { useAuthStore } from '@/stores/auth';
import { apiFetch } from '@/utils/api';
import { compressImageToWebp } from '@/utils/imageCompressor';
import { MENFESS_TOPICS, findTopicByAny, getPostTopicKey, normalizeTopicKey } from '@/utils/topics';
import {
  computeBoostExpiresAt,
  formatRemainingBoostTime,
  isPostBoostActive,
  SUPERCHAT_PRICE,
  type Comment
} from '@menfessin-aja/shared';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Flag,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  QrCode,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
  Zap
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

interface FeedPost {
  id: string;
  user_id: string;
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

const aiPreview = ref<AiPreviewData | null>(null);
const isCheckingAi = ref(false);
let debounceTimer: any = null;
let latestAiCheckSeq = 0;

watch(teksKonten, (newVal) => {
  if (debounceTimer) clearTimeout(debounceTimer);
  if (!newVal || newVal.trim().length < 4) {
    latestAiCheckSeq++;
    aiPreview.value = null;
    isCheckingAi.value = false;
    return;
  }
  debounceTimer = setTimeout(() => {
    checkAiModeration();
  }, 480);
});

async function checkAiModeration() {
  const snapshotText = teksKonten.value;
  if (!snapshotText.trim()) return;
  const seq = ++latestAiCheckSeq;
  isCheckingAi.value = true;
  try {
    const res = await apiFetch('/api/posts/preview-moderation', {
      method: 'POST',
      body: JSON.stringify({ teks_konten: snapshotText })
    });
    if (seq !== latestAiCheckSeq) return;
    if (res.success && res.data) {
      const d = res.data;
      const score = typeof d.aiScore === 'number' ? d.aiScore : (typeof d.ai_score === 'number' ? d.ai_score : 0.05);
      aiPreview.value = {
        originalText: d.originalText || snapshotText,
        sanitizedText: d.sanitizedText || d.sanitized_content || snapshotText,
        nimMaskedCount: d.nimMaskedCount || 0,
        phoneMaskedCount: d.phoneMaskedCount || 0,
        aiScore: score,
        isSafe: typeof d.isSafe === 'boolean' ? d.isSafe : (score < 0.70),
        status: d.status || (score >= 0.70 ? 'flagged' : 'approved'),
        flags: d.flags || [],
        reason: d.reason || '',
        engine: d.engine,
        model: d.model
      };
    }
  } catch (err) {
    console.error('Gagal evaluasi AI:', err);
  } finally {
    if (seq === latestAiCheckSeq) {
      isCheckingAi.value = false;
    }
  }
}

function applyPreset(type: 'safe' | 'doxxing' | 'innuendo' | 'toxic') {
  if (type === 'safe') {
    teksKonten.value = 'Semangat teman-teman yang besok ada presentasi tugas akhir di lab! Semoga semua kelompok dapat nilai A.';
    kategori.value = 'Akademik';
  } else if (type === 'doxxing') {
    teksKonten.value = 'Ada dompet tertinggal di kantin barat. Pemiliknya tolong hubungi nomor 081234567890 atau langsung cari mahasiswa NIM 11241059 di perpustakaan.';
    kategori.value = 'Info kampus';
  } else if (type === 'innuendo') {
    teksKonten.value = 'Pisangnya pak budi mantap dan besar sekali ya kemarin sore pas dilihat...';
    kategori.value = 'Curhat';
  } else if (type === 'toxic') {
    teksKonten.value = 'Dasar bajingan tolol, awas aja kalo ketemu di parkiran bakal kuhajar kamu!';
    kategori.value = 'Curhat';
  }
}

// Midtrans Snap QRIS Checkout & Payment State (Sprint 4)
interface CheckoutState {
  orderId: string;
  token: string;
  redirectUrl: string;
  grossAmount: number;
  status: 'pending' | 'settlement' | 'expire';
  postId: string;
}

const activeCheckout = ref<CheckoutState | null>(null);
const pendingCreatedPost = ref<FeedPost | null>(null);
const isPaying = ref(false);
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
      if (res.success && res.data?.transaction?.status_pembayaran === 'settlement') {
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
        setTimeout(() => {
          closeCreateModal(false);
        }, 1500);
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
        script.src = 'https://app.midtrans.com/snap/snap.js';
        script.setAttribute('data-client-key', 'Mid-client-liqJ1AQJ0QVsffcR');
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
    }

    if ((window as any).snap && token) {
      (window as any).snap.pay(token, {
        onSuccess: () => {
          if (activeCheckout.value) activeCheckout.value.status = 'settlement';
          if (pendingCreatedPost.value) {
            const publishedPill = pendingCreatedPost.value.extra_meta?.category_pill || kategori.value;
            posts.value.unshift(buildActivatedSuperchatPost(pendingCreatedPost.value));
            pendingCreatedPost.value = null;
            ensurePublishedPostVisible(publishedPill);
          } else {
            const idx = posts.value.findIndex((p) => p.id === activeCheckout.value?.postId);
            if (idx !== -1) {
              posts.value[idx] = buildActivatedSuperchatPost(posts.value[idx]);
            }
          }
          stopStatusPolling();
          composeResult.value = {
            success: true,
            flagged: false,
            message: '✓ Pembayaran Berhasil! Menfess Anda telah disematkan di posisi teratas.'
          };
          setTimeout(() => {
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

async function handleSimulatePayment() {
  if (!activeCheckout.value) return;
  isPaying.value = true;
  try {
    const res = await apiFetch(`/api/transactions/${activeCheckout.value.orderId}/simulate`, {
      method: 'POST'
    });
    if (res.success) {
      activeCheckout.value.status = 'settlement';
      if (pendingCreatedPost.value) {
        const publishedPill = pendingCreatedPost.value.extra_meta?.category_pill || kategori.value;
        posts.value.unshift(
          buildActivatedSuperchatPost(pendingCreatedPost.value, res.data?.boostExpiresAt)
        );
        pendingCreatedPost.value = null;
        ensurePublishedPostVisible(publishedPill);
      } else {
        const idx = posts.value.findIndex((p) => p.id === activeCheckout.value?.postId);
        if (idx !== -1) {
          posts.value[idx] = buildActivatedSuperchatPost(posts.value[idx], res.data?.boostExpiresAt);
        }
      }
      stopStatusPolling();
      composeResult.value = {
        success: true,
        flagged: false,
        message: '✓ Simulasi Pembayaran Sukses! Menfess Anda kini disematkan di posisi teratas.'
      };
      setTimeout(() => {
        closeCreateModal(false);
      }, 1500);
    }
  } catch (err: any) {
    alert(err.message || 'Gagal simulasi pembayaran');
  } finally {
    isPaying.value = false;
  }
}

async function handleKeepAsNormalPost() {
  stopStatusPolling();
  const wasId = activeCheckout.value?.postId;
  if (wasId) {
    try {
      await apiFetch(`/api/posts/${wasId}/publish-regular`, { method: 'POST' });
    } catch (e) {
      console.warn('Gagal mengubah ke reguler:', e);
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
  const willDelete = typeof shouldDeleteUnpaid === 'boolean' ? shouldDeleteUnpaid : true;
  if (willDelete && activeCheckout.value && activeCheckout.value.status !== 'settlement' && activeCheckout.value.postId) {
    const unpayId = activeCheckout.value.postId;
    apiFetch(`/api/posts/${unpayId}`, { method: 'DELETE' }).catch(() => {});
  }
  isCreateOpen.value = false;
  activeCheckout.value = null;
  pendingCreatedPost.value = null;
  teksKonten.value = '';
  isSuperchatSelected.value = false;
  turnstileToken.value = '';
  removeImage();
  composeResult.value = null;
}

// WebP image compression state (SRS 1.3.3 & NFR-001)
const imagePreview = ref('');
const imageCompressionInfo = ref<{ originalKb: number; compressedKb: number; reduction: number } | null>(null);
const isCompressing = ref(false);
const fileInputRef = ref<HTMLInputElement | null>(null);

function triggerFileInput() {
  fileInputRef.value?.click();
}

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
  if (fileInputRef.value) {
    fileInputRef.value.value = '';
  }
}

// Comments modal / drawer state
const isCommentsOpen = ref(false);
const activeCommentPost = ref<FeedPost | null>(null);
const postComments = ref<Comment[]>([]);
const isLoadingComments = ref(false);
const newCommentText = ref('');
const isSubmittingComment = ref(false);

onMounted(() => {
  loadPosts();
  expiryTimer = setInterval(() => {
    nowMs.value = Date.now();
  }, 60000);
});

onUnmounted(() => {
  stopStatusPolling();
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
  kategori.value = activeTopicObj.value.categoryValue || 'Curhat';
  isCreateOpen.value = true;
  composeResult.value = null;
  aiPreview.value = null;
  activeCheckout.value = null;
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
  if (!teksKonten.value.trim() || isSubmitting.value || Boolean(activeCheckout.value)) return;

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

  try {
    const res = await apiFetch('/api/posts/menfess', {
      method: 'POST',
      body: JSON.stringify({
        teks_konten: teksKonten.value,
        media_url: imagePreview.value || undefined,
        category_pill: kategori.value,
        is_superchat: isSuperchatSelected.value
      })
    });

    if (res.flagged) {
      composeResult.value = {
        success: true,
        flagged: true,
        message: 'Konten Anda memerlukan peninjauan oleh tim moderasi dan telah masuk antrean admin.'
      };
      setTimeout(() => {
        closeCreateModal(false);
      }, 2000);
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

      composeResult.value = {
        success: true,
        flagged: false,
        message: 'Menfess berhasil dikirim dan ditayangkan!'
      };

      setTimeout(() => {
        closeCreateModal(false);
      }, 1500);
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
      } catch (checkoutErr: any) {
        console.warn('Gagal checkout superchat:', checkoutErr);
        composeResult.value = {
          success: false,
          flagged: false,
          message: checkoutErr.message || 'Gagal memproses transaksi Superchat'
        };
      }
    }
  } catch (err: any) {
    composeResult.value = {
      success: false,
      message: err.message || 'Gagal mengirim menfess'
    };
  } finally {
    isSubmitting.value = false;
  }
}

// Comments handler
async function openComments(post: FeedPost) {
  activeCommentPost.value = post;
  isCommentsOpen.value = true;
  postComments.value = [];
  newCommentText.value = '';
  isLoadingComments.value = true;

  try {
    const res = await apiFetch(`/api/posts/${post.id}/comments`);
    if (res.success && res.data) {
      postComments.value = Array.isArray(res.data) ? res.data : (res.data?.comments || []);
    }
  } catch (err) {
    console.error('Gagal memuat komentar:', err);
  } finally {
    isLoadingComments.value = false;
  }
}

async function submitComment() {
  if (!newCommentText.value.trim() || !activeCommentPost.value || isSubmittingComment.value) return;

  if (!authStore.isAuthenticated) {
    router.push('/login');
    return;
  }

  isSubmittingComment.value = true;
  const commentPayload = newCommentText.value;
  try {
    const res = await apiFetch(`/api/posts/${activeCommentPost.value.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({
        isi_komentar: commentPayload
      })
    });

    if (res.success && res.data) {
      const commentItem = (res.data as any).comment || res.data;
      postComments.value.push({
        id: commentItem.id || 'c-' + Date.now(),
        post_id: activeCommentPost.value.id,
        user_id: authStore.user?.id || '00000000-0000-0000-0000-000000000002',
        isi_komentar: commentItem.isi_komentar || commentItem.konten || commentPayload,
        created_at: commentItem.created_at || new Date().toISOString()
      });
      activeCommentPost.value.comments_count = (activeCommentPost.value.comments_count || 0) + 1;
      newCommentText.value = '';
    }
  } catch (err: any) {
    alert(err.message || 'Gagal mengirim komentar');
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
</script>

<template>
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Left Sidebar (Sesuai Figma) -->
    <AppSidebar
      :active-topic="selectedTopic"
      :topic-counts="topicCounts"
      @open-create="handleOpenCreate"
      @filter-topic="handleFilterTopic"
    />

    <!-- Main Feed Area (Sesuai Figma 01_Menfess_feed_Desktop.png) -->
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

      <!-- Quick Compose Box (Sesuai Figma) -->
      <div class="bg-surface border border-border p-4 mb-6 rounded-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shadow-xs">
        <span class="text-xs text-ink-muted">Ada yang mau diceritain hari ini?</span>
        <button
          @click="handleOpenCreate"
          class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-4 py-2 rounded-sm transition-all flex items-center justify-center gap-1.5"
        >
          <span>Tulis Menfess</span>
          <ArrowUpRight class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Mobile / Tablet Topic Chips -->
      <div class="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-2 mb-3 text-xs">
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

          <!-- Post Content (Serif Typography Lora Sesuai Figma) -->
          <p class="font-serif text-base sm:text-[17px] text-ink leading-relaxed my-3 whitespace-pre-line">
            {{ post.teks_konten }}
          </p>

          <!-- Post Media / Image (WebP) -->
          <div v-if="post.media_url" class="my-3 rounded-sm overflow-hidden border border-border max-h-96">
            <img :src="post.media_url" alt="Media menfess" class="w-full h-auto max-h-96 object-cover" />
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

    <!-- COMPOSE MODAL (Sesuai Figma 05_New_Menfess_Superchat_Desktop.png) -->
    <div
      v-if="isCreateOpen"
      class="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div class="bg-canvas border border-border w-full max-w-4xl p-6 sm:p-8 rounded-sm shadow-2xl relative my-8">
        <!-- Close Button -->
        <button
          @click="closeCreateModal(true)"
          class="absolute top-5 right-5 text-ink-muted hover:text-ink p-1 transition-colors cursor-pointer"
          title="Tutup & Batalkan"
        >
          <X class="w-5 h-5" />
        </button>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <!-- Left Column: Form Tulis Menfess -->
          <div class="lg:col-span-7 space-y-4">
            <div>
              <div class="text-[11px] font-bold text-ink-muted tracking-wider uppercase">
                CERITA BARU / ANGGOTA
              </div>
              <h2 class="font-serif text-2xl sm:text-3xl text-ink font-normal mt-1">
                Menfessin aja.
              </h2>
            </div>

            <!-- Info Box Doxxing (Sesuai Figma) -->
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
                <span class="text-ink-muted text-[11px]">{{ teksKonten.length }} / 1.000 karakter</span>
              </div>
              <textarea
                v-model="teksKonten"
                rows="5"
                placeholder="Tulis ceritamu di sini..."
                class="w-full p-3 bg-surface border border-border text-xs font-serif rounded-sm focus:outline-none focus:border-ink leading-relaxed"
              ></textarea>
              <p class="text-[10px] text-ink-muted mt-1">
                Wajib diisi. Format NIM dan nomor telepon seluler akan otomatis disamarkan demi privasi.
              </p>

              <!-- Quick Demo Preset Buttons for Live Presentation -->
              <div class="flex flex-wrap items-center gap-1.5 mt-2">
                <span class="text-[10px] text-ink-muted font-semibold">Uji Demo Cepat:</span>
                <button
                  type="button"
                  @click="applyPreset('safe')"
                  class="px-2 py-0.5 bg-surface border border-border hover:border-emerald-600 text-[10px] rounded-xs text-ink transition-colors flex items-center gap-1 cursor-pointer"
                  title="Isi contoh menfess wajar yang lolos otomatis"
                >
                  <span class="text-emerald-700 font-bold">✓</span>
                  <span>Cerita Wajar</span>
                </button>
                <button
                  type="button"
                  @click="applyPreset('doxxing')"
                  class="px-2 py-0.5 bg-surface border border-border hover:border-primary text-[10px] rounded-xs text-ink transition-colors flex items-center gap-1 cursor-pointer"
                  title="Isi contoh teks yang memuat NIM dan Nomor HP"
                >
                  <span class="text-primary font-bold">🔒</span>
                  <span>Doxxing NIM & HP</span>
                </button>
                <button
                  type="button"
                  @click="applyPreset('innuendo')"
                  class="px-2 py-0.5 bg-surface border border-border hover:border-amber-600 text-[10px] rounded-xs text-ink transition-colors flex items-center gap-1 cursor-pointer"
                  title="Isi contoh kalimat rancu / innuendo bermakna ganda"
                >
                  <span class="text-amber-700 font-bold">🧐</span>
                  <span>Innuendo Rancu</span>
                </button>
                <button
                  type="button"
                  @click="applyPreset('toxic')"
                  class="px-2 py-0.5 bg-surface border border-border hover:border-red-600 text-[10px] rounded-xs text-ink transition-colors flex items-center gap-1 cursor-pointer"
                  title="Isi contoh ujaran kebencian / makian kasar"
                >
                  <span class="text-red-700 font-bold">⚠️</span>
                  <span>Ujaran Kasar (Flagged)</span>
                </button>
              </div>

              <!-- Live AI NLP & Privacy Moderation Inspector -->
              <div
                v-if="aiPreview || isCheckingAi"
                class="mt-2.5 p-3 rounded-sm border transition-all text-xs"
                :class="aiPreview?.isSafe ? 'bg-emerald-50/50 border-emerald-300' : 'bg-amber-50/70 border-amber-300'"
              >
                <div class="flex items-center justify-between font-semibold mb-1.5">
                  <div class="flex items-center gap-1.5">
                    <Wand2 class="w-3.5 h-3.5" :class="aiPreview?.isSafe ? 'text-emerald-700' : 'text-amber-700'" />
                    <span class="text-[11px] font-bold text-ink">
                      Inspeksi AI Kontekstual{{ aiPreview?.engine === 'juan_router' ? ' · Juan Router' : '' }}
                    </span>
                    <Loader2 v-if="isCheckingAi" class="w-3 h-3 animate-spin text-primary ml-1" />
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
                  <div v-if="aiPreview.nimMaskedCount > 0 || aiPreview.phoneMaskedCount > 0" class="pt-1 text-emerald-800 font-medium flex items-center gap-1">
                    <CheckCircle2 class="w-3.5 h-3.5 shrink-0 text-emerald-700" />
                    <span>Data pribadi tersanitasi: {{ aiPreview.nimMaskedCount }} NIM & {{ aiPreview.phoneMaskedCount }} No. HP disamarkan.</span>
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

              <!-- Preview Image jika sudah dipilih -->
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

              <!-- Button Tambah Foto -->
              <div v-else class="flex items-center gap-3">
                <button
                  type="button"
                  @click="triggerFileInput"
                  :disabled="isCompressing"
                  class="inline-flex items-center gap-1.5 px-3 py-2 bg-surface border border-border text-xs font-semibold text-ink hover:bg-surface-muted rounded-sm transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Loader2 v-if="isCompressing" class="w-3.5 h-3.5 animate-spin text-primary" />
                  <ImageIcon v-else class="w-3.5 h-3.5" />
                  <span>{{ isCompressing ? 'Mengompresi ke WebP...' : 'Tambahkan foto' }}</span>
                </button>
                <span class="text-[10px] text-ink-muted">
                  Opsional · Otomatis dikonversi ke WebP ≤100 KB
                </span>
              </div>
            </div>

            <!-- Toggle Superchat Option -->
            <label
              class="p-3.5 bg-primary-soft border border-primary/30 rounded-sm cursor-pointer hover:border-primary transition-all flex items-start gap-3 select-none"
              :class="{ 'opacity-60 cursor-not-allowed': Boolean(activeCheckout) }"
            >
              <input
                type="checkbox"
                v-model="isSuperchatSelected"
                :disabled="Boolean(activeCheckout)"
                class="accent-primary mt-1 w-4 h-4 cursor-pointer disabled:cursor-not-allowed"
              />
              <div class="text-xs flex-1">
                <div class="font-bold text-primary flex items-center justify-between">
                  <span class="flex items-center gap-1.5">
                    <Sparkles class="w-3.5 h-3.5" />
                    Pakai Superchat / Pinned Post (+Rp5.000)
                  </span>
                  <span
                    v-if="activeCheckout?.status === 'settlement'"
                    class="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded-xs font-bold"
                  >
                    ✓ LUNAS
                  </span>
                  <span
                    v-else-if="isSuperchatSelected"
                    class="text-[10px] bg-primary text-white px-2 py-0.5 rounded-xs font-bold"
                  >
                    Dipilih (+Rp5.000)
                  </span>
                </div>
                <div class="text-ink-muted text-[11px] mt-0.5 leading-normal">
                  Disematkan di urutan teratas feed selama 24 jam, lalu otomatis kembali menjadi menfess biasa. Pembayaran QRIS Midtrans diproses saat tombol Kirim ditekan.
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
                :disabled="!teksKonten.trim() || isSubmitting || !turnstileToken || Boolean(activeCheckout)"
                class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold px-5 py-2.5 rounded-sm transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <Loader2 v-if="isSubmitting || (!turnstileToken && teksKonten.trim())" class="w-3.5 h-3.5 animate-spin" />
                <span>
                  {{
                    isSubmitting
                      ? 'Mengevaluasi AI...'
                      : activeCheckout
                      ? 'Menunggu Pembayaran Superchat...'
                      : !turnstileToken && teksKonten.trim()
                      ? 'Menunggu Cloudflare...'
                      : isSuperchatSelected
                      ? 'Kirim Menfess & Bayar Superchat'
                      : 'Kirim Menfess'
                  }}
                </span>
              </button>
              <button
                @click="closeCreateModal(true)"
                class="bg-surface border border-border text-ink hover:bg-surface-muted text-xs font-semibold px-4 py-2.5 rounded-sm transition-colors cursor-pointer"
              >
                Batal
              </button>
            </div>
          </div>

          <!-- Right Column: QRIS Panel (Sesuai Figma 05 & Midtrans Snap) -->
          <div class="lg:col-span-5 bg-surface border border-border p-5 rounded-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span
                  class="px-2 py-0.5 text-[10px] font-bold uppercase rounded-xs"
                  :class="[
                    activeCheckout?.status === 'settlement'
                      ? 'bg-emerald-100 text-emerald-800'
                      : activeCheckout
                      ? 'bg-amber-100 text-amber-900'
                      : isSuperchatSelected
                      ? 'bg-primary-soft text-primary font-bold'
                      : 'bg-canvas text-ink-muted border border-border'
                  ]"
                >
                  {{
                    activeCheckout?.status === 'settlement'
                      ? '✓ Lunas (Settlement)'
                      : activeCheckout
                      ? 'Menunggu Pembayaran'
                      : isSuperchatSelected
                      ? 'Superchat Dipilih'
                      : 'Menfess Standar'
                  }}
                </span>
                <span v-if="activeCheckout" class="font-mono text-[9px] text-ink-muted truncate max-w-[140px]">
                  {{ activeCheckout.orderId }}
                </span>
              </div>

              <h3 class="font-serif text-xl text-ink font-normal mb-1">
                {{ isSuperchatSelected || activeCheckout ? 'Sematkan ceritamu.' : 'Linimasa kampus.' }}
              </h3>
              <p class="text-[11px] text-ink-muted leading-relaxed mb-4">
                {{
                  isSuperchatSelected || activeCheckout
                    ? 'Superchat / Pinned Post. Tampil di urutan teratas linimasa selama 24 jam.'
                    : 'Kiriman reguler tampil di feed linimasa secara anonim dan bebas biaya.'
                }}
              </p>

              <div class="flex items-baseline justify-between border-t border-border pt-3 mb-4">
                <span class="text-xs text-ink-muted">Total Pembayaran</span>
                <span class="text-xl font-bold text-ink">
                  Rp{{ (activeCheckout?.grossAmount || (isSuperchatSelected ? 5000 : 0)).toLocaleString('id-ID') }}
                </span>
              </div>

              <!-- QRIS Display Box -->
              <div class="bg-canvas border border-dashed border-border p-4 rounded-sm text-center">
                <div class="text-[11px] font-semibold text-ink-muted mb-2">
                  {{ activeCheckout ? 'QRIS Dinamis · Midtrans Snap' : 'Pratinjau QRIS Midtrans' }}
                </div>
                <div class="w-36 h-36 mx-auto bg-surface border border-border flex flex-col items-center justify-center p-2 rounded-xs shadow-xs relative">
                  <QrCode class="w-24 h-24" :class="isSuperchatSelected || activeCheckout ? 'text-ink' : 'text-ink-muted/40'" />
                  <span class="text-[9px] font-bold text-ink tracking-widest mt-1">QRIS STANDAR</span>
                  <div
                    v-if="activeCheckout?.status === 'settlement'"
                    class="absolute inset-0 bg-emerald-700/95 text-white flex flex-col items-center justify-center p-2 rounded-xs"
                  >
                    <CheckCircle2 class="w-8 h-8 mb-1" />
                    <span class="text-[10px] font-bold">LUNAS</span>
                  </div>
                </div>

                <div class="text-[10px] text-ink-muted mt-2.5">
                  <template v-if="activeCheckout?.status === 'settlement'">
                    Pembayaran berhasil diverifikasi via Webhook Midtrans.
                  </template>
                  <template v-else-if="activeCheckout">
                    Pindai dengan GoPay, OVO, Dana, BCA, atau Livin Mandiri.
                  </template>
                  <template v-else-if="isSuperchatSelected">
                    QRIS akan aktif saat Anda menekan tombol "Kirim Menfess".
                  </template>
                  <template v-else>
                    Centang "Pakai Superchat" jika ingin disematkan di teratas.
                  </template>
                </div>
              </div>

              <!-- Action Buttons when activeCheckout exists -->
              <div v-if="activeCheckout && activeCheckout.status === 'pending'" class="mt-3 space-y-2">
                <!-- Tombol Buka Pop-up QRIS Midtrans Langsung -->
                <button
                  type="button"
                  @click="triggerSnapPay()"
                  :disabled="isOpeningQris"
                  class="w-full py-2.5 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                >
                  <Loader2 v-if="isOpeningQris" class="w-3.5 h-3.5 animate-spin" />
                  <QrCode v-else class="w-3.5 h-3.5" />
                  <span>{{ isOpeningQris ? 'Menghubungkan Midtrans...' : '📱 Buka Pop-up QRIS Midtrans' }}</span>
                </button>

                <!-- Tombol Simulasi Bayar Offline / Live Presentation -->
                <button
                  type="button"
                  @click="handleSimulatePayment"
                  :disabled="isPaying"
                  class="w-full py-2 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white font-bold text-xs rounded-sm transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
                  title="Simulasikan pembayaran QRIS sukses untuk pengujian instan"
                >
                  <Loader2 v-if="isPaying" class="w-3.5 h-3.5 animate-spin" />
                  <Zap v-else class="w-3.5 h-3.5" />
                  <span>{{ isPaying ? 'Memproses Webhook...' : '⚡ Simulasikan Bayar Lunas (Demo)' }}</span>
                </button>

                <!-- Cancel / Keep as regular post options -->
                <div class="pt-2 border-t border-border space-y-1.5">
                  <div class="text-[10px] text-ink-muted text-center">Batal bayar atau tutup pop-up?</div>
                  <div class="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      @click="handleKeepAsNormalPost"
                      class="py-1.5 px-2 bg-surface border border-border hover:bg-surface-muted text-ink text-[10px] font-semibold rounded-xs transition-colors text-center"
                      title="Tetap terbitkan sebagai menfess biasa tanpa disematkan"
                    >
                      Tetap Kirim Biasa
                    </button>
                    <button
                      type="button"
                      @click="handleCancelAndDeletePost"
                      class="py-1.5 px-2 bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 text-[10px] font-semibold rounded-xs transition-colors text-center flex items-center justify-center gap-1"
                      title="Batalkan dan hapus kiriman ini dari linimasa"
                    >
                      <Trash2 class="w-3 h-3" />
                      <span>Hapus Kiriman</span>
                    </button>
                  </div>
                </div>
              </div>

              <div
                v-else-if="activeCheckout?.status === 'settlement'"
                class="mt-3 p-2.5 bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-semibold rounded-xs flex flex-col gap-2"
              >
                <div class="flex items-center gap-1.5">
                  <CheckCircle2 class="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Superchat aktif! Postingan disematkan di posisi teratas.</span>
                </div>
                <button
                  type="button"
                  @click="closeCreateModal"
                  class="w-full py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xs transition-colors"
                >
                  Selesai & Lihat Linimasa
                </button>
              </div>
            </div>

            <div class="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs">
              <span
                class="px-2 py-0.5 font-semibold text-[10px] rounded-xs"
                :class="activeCheckout?.status === 'settlement' ? 'bg-emerald-100 text-emerald-800' : 'bg-surface text-ink-muted border border-border'"
              >
                {{ activeCheckout?.status === 'settlement' ? 'Settlement' : isSuperchatSelected ? 'Siap Checkout' : 'Reguler' }}
              </span>
              <span class="text-[11px] text-ink-muted font-mono">
                {{ isSuperchatSelected ? '24 Jam Pinned' : 'Feed Standar' }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- COMMENTS DRAWER / MODAL -->
    <div
      v-if="isCommentsOpen && activeCommentPost"
      class="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
    >
      <div class="bg-canvas border border-border w-full max-w-lg p-6 rounded-sm shadow-2xl relative my-8 flex flex-col max-h-[85vh]">
        <!-- Close Button -->
        <button
          @click="isCommentsOpen = false"
          class="absolute top-4 right-4 text-ink-muted hover:text-ink p-1 transition-colors"
        >
          <X class="w-5 h-5" />
        </button>

        <div class="mb-4 pr-6">
          <div class="text-[10px] font-bold text-primary uppercase tracking-wider mb-1">
            DISKUSI & KOMENTAR
          </div>
          <p class="font-serif text-sm text-ink line-clamp-2">
            “{{ activeCommentPost.teks_konten }}”
          </p>
        </div>

        <!-- Comments List Area -->
        <div class="flex-1 overflow-y-auto border-t border-b border-border py-4 space-y-3 min-h-[160px]">
          <div v-if="isLoadingComments" class="text-center py-6 text-xs text-ink-muted flex flex-col items-center gap-1.5">
            <Loader2 class="w-4 h-4 animate-spin text-primary" />
            <span>Memuat komentar...</span>
          </div>

          <div v-else-if="postComments.length === 0" class="text-center py-6 text-xs text-ink-muted">
            Belum ada komentar. Berikan tanggapan pertamamu!
          </div>

          <div
            v-else
            v-for="comment in postComments"
            :key="comment.id"
            class="p-3 bg-surface border border-border rounded-sm text-xs"
          >
            <div class="flex items-center justify-between text-[10px] text-ink-muted mb-1">
              <span class="font-semibold text-ink">Anonim</span>
              <span>{{ formatRelativeTime(comment.created_at) }}</span>
            </div>
            <p class="text-ink leading-relaxed">
              {{ comment.isi_komentar }}
            </p>
          </div>
        </div>

        <!-- Add Comment Input -->
        <div class="pt-4 flex items-center gap-2">
          <input
            v-model="newCommentText"
            @keyup.enter="submitComment"
            type="text"
            placeholder="Tulis balasan anonim..."
            class="flex-1 p-2 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink"
            :disabled="isSubmittingComment"
          />
          <button
            @click="submitComment"
            :disabled="!newCommentText.trim() || isSubmittingComment"
            class="bg-primary hover:bg-primary-hover active:scale-[0.99] text-white p-2 rounded-sm transition-all disabled:opacity-50"
            title="Kirim"
          >
            <Loader2 v-if="isSubmittingComment" class="w-4 h-4 animate-spin" />
            <Send v-else class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL LAPORKAN MENFESS -->
    <ReportPostModal
      :open="isReportModalOpen"
      :post-id="reportingPost?.id || ''"
      :post-snippet="reportingPost?.teks_konten || ''"
      category-label="Menfess"
      @close="isReportModalOpen = false"
      @reported="handlePostReported"
    />
  </div>
</template>
