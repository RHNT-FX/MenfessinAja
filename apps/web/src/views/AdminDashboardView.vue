<script setup lang="ts">
// =====================================================================
// HALAMAN DASBOR MODERASI ADMIN (AdminDashboardView.vue)
// - Dilindungi oleh Route Guard khusus role 'admin' di router/index.ts.
// - Seluruh tabel antrean & transaksi dibangun memakai CSS Grid 12-kolom (tanpa tag <table>).
// - Panel detail tinjauan menggunakan sticky top-24 dan antrean/log audit diperbarui dinamis via API.
// =====================================================================
import AppSidebar, { type AdminSection } from '@/components/layout/AppSidebar.vue';
import { useAdminBadgesStore } from '@/stores/adminBadges';
import { apiFetch } from '@/utils/api';
import {
  formatRemainingBoostTime,
  isPostBoostActive,
  type ModerationLog,
  type Post,
  type Transaction,
  type User,
  type UserStatus
} from '@menfessin-aja/shared';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Flag,
  HelpCircle,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  UserX,
  X,
  Zap
} from 'lucide-vue-next';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

export interface AdminPost extends Post {
  author_email?: string;
  author_status?: UserStatus;
  comments_count?: number;
}

const route = useRoute();
const router = useRouter();
const adminBadges = useAdminBadgesStore();

function parseAdminSection(raw: unknown): AdminSection {
  if (raw === 'posts' || raw === 'queue' || raw === 'users' || raw === 'logs' || raw === 'transactions') {
    return raw;
  }
  return 'posts';
}

// Navigation & Tab state
const activeSection = ref<AdminSection>(
  parseAdminSection(Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab)
);
const activeQueueStatusTab = ref<'waiting' | 'approved' | 'rejected'>('waiting');
const activePostsCategoryFilter = ref<'semua' | 'menfess' | 'marketplace' | 'lost_found'>('semua');
const activeQueueCategoryFilter = ref<'semua' | 'menfess' | 'marketplace' | 'lost_found'>('semua');
const activeStatusFilter = ref<'semua' | 'waiting' | 'approved' | 'flagged' | 'rejected' | 'resolved' | 'deleted'>('semua');
const activeUserStatusFilter = ref<'semua' | 'active' | 'suspended' | 'banned'>('semua');
const activeLogDecisionFilter = ref<'semua' | 'approve' | 'flagged_ai' | 'reject'>('semua');
const activeTxnStatusFilter = ref<'semua' | 'settlement' | 'pending' | 'failed'>('semua');
const activeTxnFeatureFilter = ref<'semua' | 'superchat' | 'boost_listing'>('semua');
const searchQueries = ref<Record<AdminSection, string>>({
  posts: '',
  queue: '',
  users: '',
  logs: '',
  transactions: ''
});
const searchQuery = computed({
  get: () => searchQueries.value[activeSection.value] || '',
  set: (val: string) => {
    searchQueries.value[activeSection.value] = val;
  }
});
const serverTxnSummary = ref<{
  totalRevenue: number;
  settledCount: number;
  pendingCount: number;
  failedCount: number;
} | null>(null);

// State data riil dari backend
const allPosts = ref<AdminPost[]>([]);
const totalPosts = ref(0);
const flaggedPosts = ref<AdminPost[]>([]); // Kategori Waiting (ditahan AI / laporan warga)
const approvedQueuePosts = ref<AdminPost[]>([]); // Kategori ACC
const rejectedQueuePosts = ref<AdminPost[]>([]); // Kategori Rejected
const usersList = ref<User[]>([]);
const totalUsers = ref(0);
const auditLogs = ref<(ModerationLog & { admin_email?: string; post_snippet?: string })[]>([]);
const transactions = ref<Transaction[]>([]);
const totalTransactions = ref(0);
const syncingOrderId = ref<string | null>(null);
const selectedPost = ref<AdminPost | null>(null);

// Loading & Processing states
const isLoadingPosts = ref(false);
const isLoadingQueue = ref(false);
const isLoadingUsers = ref(false);
const isLoadingLogs = ref(false);
const isLoadingTransactions = ref(false);
const isProcessing = ref(false);
const actionFeedback = ref<{ type: 'success' | 'danger' | 'info'; message: string } | null>(null);

const decisionNote = ref('');

function selectSection(section: AdminSection) {
  activeSection.value = section;
  const targetTab = section === 'posts' ? undefined : section;
  const currentTab = Array.isArray(route.query.tab) ? route.query.tab[0] : route.query.tab;
  if (currentTab !== targetTab) {
    router.replace({ path: '/admin', query: targetTab ? { tab: targetTab } : {} });
  }
}

watch(
  () => route.query.tab,
  (rawTab) => {
    const next = parseAdminSection(Array.isArray(rawTab) ? rawTab[0] : rawTab);
    if (activeSection.value !== next) {
      activeSection.value = next;
    }
  }
);

onMounted(() => {
  loadAllPosts();
  loadFlaggedQueue();
  loadUsers();
  loadAuditLogs();
  loadTransactions();
});

// Watcher untuk tab navigation
watch(activeSection, (newSection) => {
  if (newSection === 'posts') {
    loadAllPosts();
  } else if (newSection === 'queue') {
    loadFlaggedQueue();
  } else if (newSection === 'users') {
    loadUsers();
  } else if (newSection === 'logs') {
    loadAuditLogs();
  } else if (newSection === 'transactions') {
    loadTransactions();
  }
});

// Watcher debounce pencarian server untuk tab Pengguna + clear saat pindah tab
let usersSearchDebounce: ReturnType<typeof setTimeout> | null = null;
let usersRequestSeq = 0;
let postsRequestSeq = 0;
let queueRequestSeq = 0;
const pendingJumpPostId = ref<string | null>(null);

function clearUsersSearchDebounce() {
  if (usersSearchDebounce) {
    clearTimeout(usersSearchDebounce);
    usersSearchDebounce = null;
  }
}

watch(activeSection, () => {
  clearUsersSearchDebounce();
});

watch(
  () => searchQueries.value.users,
  () => {
    if (activeSection.value !== 'users') return;
    clearUsersSearchDebounce();
    usersSearchDebounce = setTimeout(() => {
      loadUsers();
    }, 300);
  }
);

onUnmounted(() => {
  clearUsersSearchDebounce();
});

// Watcher untuk filter postingan
watch([activePostsCategoryFilter, activeStatusFilter], () => {
  if (activeSection.value === 'posts') {
    loadAllPosts();
  }
});

// Watcher untuk filter pengguna
watch(activeUserStatusFilter, () => {
  if (activeSection.value === 'users') {
    loadUsers();
  }
});

function showFeedback(type: 'success' | 'danger' | 'info', message: string) {
  actionFeedback.value = { type, message };
  setTimeout(() => {
    actionFeedback.value = null;
  }, 4500);
}

// =====================================================================
// 1. DATA FETCHERS
// =====================================================================

async function loadAllPosts() {
  const reqSeq = ++postsRequestSeq;
  isLoadingPosts.value = true;
  try {
    const params = new URLSearchParams();
    if (activePostsCategoryFilter.value !== 'semua') {
      params.append('kategori', activePostsCategoryFilter.value);
    } else {
      params.append('kategori', 'all');
    }

    if (activeStatusFilter.value !== 'semua') {
      params.append('status', activeStatusFilter.value);
    } else {
      params.append('status', 'all');
    }

    params.append('limit', '100');

    const res = await apiFetch(`/api/admin/posts?${params.toString()}`);
    if (reqSeq !== postsRequestSeq) return;
    if (res.success && res.data) {
      allPosts.value = res.data.posts || [];
      totalPosts.value = res.data.total || allPosts.value.length;
      if (
        activePostsCategoryFilter.value === 'semua' &&
        activeStatusFilter.value === 'semua'
      ) {
        adminBadges.setCounts({ posts: totalPosts.value });
      }
    }
  } catch (err: any) {
    if (reqSeq === postsRequestSeq) {
      showFeedback('danger', err.message || 'Gagal memuat kiriman komunitas');
    }
  } finally {
    if (reqSeq === postsRequestSeq) {
      isLoadingPosts.value = false;
    }
  }
}

async function loadUsers() {
  clearUsersSearchDebounce();
  const reqSeq = ++usersRequestSeq;
  const userSearchTerm = searchQueries.value.users.trim();
  isLoadingUsers.value = true;
  try {
    const params = new URLSearchParams();
    if (activeUserStatusFilter.value !== 'semua') {
      params.append('status', activeUserStatusFilter.value);
    } else {
      params.append('status', 'all');
    }

    if (userSearchTerm) {
      params.append('search', userSearchTerm);
    }
    params.append('limit', '100');

    const res = await apiFetch(`/api/admin/users?${params.toString()}`);
    if (reqSeq !== usersRequestSeq) return;
    if (res.success && res.data) {
      usersList.value = res.data.users || [];
      totalUsers.value = res.data.total || usersList.value.length;
      if (activeUserStatusFilter.value === 'semua' && !userSearchTerm) {
        adminBadges.setCounts({ users: totalUsers.value });
      }
    }
  } catch (err: any) {
    if (reqSeq === usersRequestSeq) {
      showFeedback('danger', err.message || 'Gagal memuat daftar pengguna');
    }
  } finally {
    if (reqSeq === usersRequestSeq) {
      isLoadingUsers.value = false;
    }
  }
}

async function loadFlaggedQueue() {
  const reqSeq = ++queueRequestSeq;
  isLoadingQueue.value = true;
  try {
    const res = await apiFetch('/api/admin/posts/queue');
    if (reqSeq !== queueRequestSeq) return;
    if (res.success && res.data) {
      if (Array.isArray(res.data)) {
        flaggedPosts.value = res.data;
        approvedQueuePosts.value = [];
        rejectedQueuePosts.value = [];
      } else {
        flaggedPosts.value = Array.isArray(res.data.waiting) ? res.data.waiting : [];
        approvedQueuePosts.value = Array.isArray(res.data.approved) ? res.data.approved : [];
        rejectedQueuePosts.value = Array.isArray(res.data.rejected) ? res.data.rejected : [];
      }

      adminBadges.setCounts({ flagged: flaggedPosts.value.length });

      const activeList = currentQueueBucket.value;
      const targetId = pendingJumpPostId.value || selectedPost.value?.id;
      pendingJumpPostId.value = null;
      if (activeList.length > 0) {
        const preserved = targetId
          ? activeList.find((p) => p.id === targetId)
          : null;
        selectPost(preserved || activeList[0]);
      } else {
        selectedPost.value = null;
        decisionNote.value = '';
      }
    }
  } catch (err: any) {
    if (reqSeq === queueRequestSeq) {
      showFeedback('danger', err.message || 'Gagal memuat antrean moderasi');
    }
  } finally {
    if (reqSeq === queueRequestSeq) {
      isLoadingQueue.value = false;
    }
  }
}

async function loadAuditLogs() {
  isLoadingLogs.value = true;
  try {
    const res = await apiFetch('/api/admin/logs');
    if (res.success && Array.isArray(res.data)) {
      auditLogs.value = res.data;
    }
  } catch (err) {
    console.error('Gagal memuat log audit:', err);
  } finally {
    isLoadingLogs.value = false;
  }
}

async function loadTransactions() {
  isLoadingTransactions.value = true;
  try {
    const res = await apiFetch('/api/transactions?limit=100');
    if (res.success && res.data) {
      const items = Array.isArray(res.data.items)
        ? res.data.items
        : Array.isArray(res.data.transactions)
        ? res.data.transactions
        : Array.isArray(res.data)
        ? res.data
        : [];
      transactions.value = items;
      totalTransactions.value = Number(res.data.total ?? items.length);
      serverTxnSummary.value = res.data.summary || null;
      adminBadges.setCounts({ transactions: totalTransactions.value });
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memuat riwayat transaksi QRIS');
  } finally {
    isLoadingTransactions.value = false;
  }
}

async function handleSyncTransaction(orderId: string) {
  if (!orderId || syncingOrderId.value) return;
  syncingOrderId.value = orderId;
  try {
    const res = await apiFetch(`/api/transactions/${encodeURIComponent(orderId)}/status`);
    await loadTransactions();
    const latestStatus = res.data?.transaction?.status_pembayaran;
    if (latestStatus === 'settlement') {
      showFeedback('success', `✓ Transaksi ${orderId} terverifikasi LUNAS dan fitur boost telah aktif.`);
    } else if (latestStatus === 'expire' || latestStatus === 'cancel') {
      showFeedback('info', `Status transaksi ${orderId}: ${latestStatus.toUpperCase()}.`);
    } else {
      showFeedback('info', `Transaksi ${orderId} masih menunggu penyelesaian pembayaran dari pengguna.`);
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal menyinkronkan status transaksi');
  } finally {
    syncingOrderId.value = null;
  }
}

async function handleApproveTransactionManual(orderId: string) {
  if (!orderId || syncingOrderId.value) return;
  if (!confirm(`Tandai transaksi ${orderId} sebagai LUNAS dan aktifkan Superchat/Boost sekarang?`)) {
    return;
  }
  syncingOrderId.value = orderId;
  try {
    const res = await apiFetch(`/api/transactions/${encodeURIComponent(orderId)}/simulate`, {
      method: 'POST'
    });
    if (res.success) {
      await loadTransactions();
      showFeedback('success', `✓ Transaksi ${orderId} disetujui lunas & fitur boost diaktifkan.`);
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memverifikasi transaksi secara manual');
  } finally {
    syncingOrderId.value = null;
  }
}

function selectPost(post: AdminPost) {
  selectedPost.value = post;
  decisionNote.value = (post.extra_meta?.moderation_flags as string[])?.length
    ? `Terdeteksi indikasi: ${(post.extra_meta?.moderation_flags as string[]).join(', ')}`
    : 'Konten perlu ditinjau ulang';
}

function isPostWaitingReview(post: AdminPost): boolean {
  if (post.status === 'flagged') return true;
  if (!['approved', 'resolved', 'sold'].includes(post.status)) return false;
  const meta = post.extra_meta || {};
  return (
    meta.pending_report_review === true ||
    (meta.pending_report_review !== false && Number(meta.reports_count || 0) > 0)
  );
}

function openPostInQueue(post: AdminPost) {
  searchQueries.value.queue = '';
  pendingJumpPostId.value = post.id;
  if (post.status === 'rejected') {
    activeQueueStatusTab.value = 'rejected';
  } else if (isPostWaitingReview(post)) {
    activeQueueStatusTab.value = 'waiting';
  } else {
    activeQueueStatusTab.value = 'approved';
  }
  activeQueueCategoryFilter.value = 'semua';
  selectPost(post);
  selectSection('queue');
}

// =====================================================================
// 2. AKSI ADMIN (HAPUS POST, FLAG AKUN, BAN AKUN, UNBAN AKUN)
// =====================================================================

// Hapus postingan permanen (hanya diizinkan untuk kiriman publik yang tayang / selesai)
async function handleDeletePost(post: AdminPost) {
  if (isProcessing.value) return;

  if (!['approved', 'resolved', 'sold'].includes(post.status)) {
    showFeedback('info', 'Hanya kiriman yang sudah di-ACC/tayang yang dapat dihapus.');
    return;
  }

  const alasan = window.prompt(
    `Apakah Anda yakin ingin menghapus postingan ini dari linimasa publik dan memindahkannya ke kategori Terhapus?\nID: ${post.id}\n\nMasukkan alasan penghapusan:`,
    'Pelanggaran pedoman komunitas'
  );
  if (alasan === null) return; // User cancel

  isProcessing.value = true;
  try {
    const res = await apiFetch(`/api/admin/posts/${post.id}`, {
      method: 'DELETE',
      body: JSON.stringify({ alasan: alasan || 'Dihapus oleh Administrator' })
    });

    if (res.success) {
      showFeedback('danger', `✓ Postingan [${post.id.slice(0, 8)}] berhasil dihapus dari linimasa dan dipindahkan ke kategori Terhapus.`);
      allPosts.value = allPosts.value.filter((p) => p.id !== post.id);
      flaggedPosts.value = flaggedPosts.value.filter((p) => p.id !== post.id);
      approvedQueuePosts.value = approvedQueuePosts.value.filter((p) => p.id !== post.id);
      rejectedQueuePosts.value = rejectedQueuePosts.value.filter((p) => p.id !== post.id);
      totalPosts.value = Math.max(0, totalPosts.value - 1);
      const nextGlobalPostsCount =
        activePostsCategoryFilter.value === 'semua' && activeStatusFilter.value === 'semua'
          ? totalPosts.value
          : Math.max(0, adminBadges.posts - 1);
      adminBadges.setCounts({
        posts: nextGlobalPostsCount,
        flagged: flaggedPosts.value.length
      });
      if (selectedPost.value?.id === post.id) {
        selectedPost.value = filteredFlaggedPosts.value[0] || null;
      }
      loadAuditLogs();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal menghapus postingan');
  } finally {
    isProcessing.value = false;
  }
}

function syncUserStatusLocally(userId: string, nextStatus: UserStatus) {
  allPosts.value.forEach((p) => {
    if (p.user_id === userId) p.author_status = nextStatus;
  });
  flaggedPosts.value.forEach((p) => {
    if (p.user_id === userId) p.author_status = nextStatus;
  });
  approvedQueuePosts.value.forEach((p) => {
    if (p.user_id === userId) p.author_status = nextStatus;
  });
  rejectedQueuePosts.value.forEach((p) => {
    if (p.user_id === userId) p.author_status = nextStatus;
  });
  if (selectedPost.value?.user_id === userId) {
    selectedPost.value.author_status = nextStatus;
  }
  usersList.value.forEach((u) => {
    if (u.id === userId) u.status = nextStatus;
  });
  if (activeUserStatusFilter.value !== 'semua' && nextStatus !== activeUserStatusFilter.value) {
    const prevLen = usersList.value.length;
    usersList.value = usersList.value.filter((u) => u.id !== userId);
    if (usersList.value.length < prevLen) {
      totalUsers.value = Math.max(0, totalUsers.value - 1);
    }
  }
}

// Beri flag / tanda peringatan (suspend) ke akun
async function handleFlagUser(userId: string, userEmail?: string) {
  if (isProcessing.value) return;

  const alasan = window.prompt(
    `Beri peringatan (Flag / Suspend) akun:\n${userEmail || userId}\n\nMasukkan alasan:`,
    'Aktivitas / konten mencurigakan'
  );
  if (alasan === null) return;

  isProcessing.value = true;
  try {
    const res = await apiFetch('/api/admin/users/flag', {
      method: 'POST',
      body: JSON.stringify({
        user_id: userId,
        alasan: alasan || 'Peringatan moderasi / konten mencurigakan'
      })
    });

    if (res.success) {
      showFeedback('info', `⚠ Akun ${userEmail || userId} berhasil diberi flag (status: suspended).`);
      syncUserStatusLocally(userId, 'suspended');
      loadAuditLogs();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memberi flag pada pengguna');
  } finally {
    isProcessing.value = false;
  }
}

// Blokir akun pengguna (Ban)
async function handleBanUser(userId: string, userEmail?: string) {
  if (isProcessing.value) return;

  const alasan = window.prompt(
    `BLOKIR TOTAL (BAN) akun:\n${userEmail || userId}\n\nAkun yang diblokir tidak akan bisa login lagi ke sistem.\nMasukkan alasan pemblokiran:`,
    'Pelanggaran berat pedoman komunitas kampus'
  );
  if (alasan === null) return;

  isProcessing.value = true;
  try {
    const res = await apiFetch('/api/admin/users/ban', {
      method: 'POST',
      body: JSON.stringify({
        user_id: userId,
        alasan: alasan || 'Pelanggaran berat pedoman komunitas kampus'
      })
    });

    if (res.success) {
      showFeedback('danger', `✕ Akun ${userEmail || userId} berhasil diblokir secara permanen.`);
      syncUserStatusLocally(userId, 'banned');
      loadAuditLogs();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memblokir pengguna');
  } finally {
    isProcessing.value = false;
  }
}

// Buka blokir / pulihkan akun pengguna (Unban)
async function handleUnbanUser(userId: string, userEmail?: string) {
  if (isProcessing.value) return;

  const confirmUnban = window.confirm(
    `Pulihkan status akun ${userEmail || userId} menjadi aktif kembali?`
  );
  if (!confirmUnban) return;

  isProcessing.value = true;
  try {
    const res = await apiFetch('/api/admin/users/unban', {
      method: 'POST',
      body: JSON.stringify({ user_id: userId })
    });

    if (res.success) {
      showFeedback('success', `✓ Status akun ${userEmail || userId} berhasil dipulihkan menjadi aktif.`);
      syncUserStatusLocally(userId, 'active');
      loadAuditLogs();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memulihkan akun pengguna');
  } finally {
    isProcessing.value = false;
  }
}

// Eksekusi Moderasi Antrean (Approve / Reject)
async function handleModerate(keputusan: 'approve' | 'reject') {
  if (!selectedPost.value || isProcessing.value) return;

  isProcessing.value = true;
  const targetSnapshot = selectedPost.value;
  const currentId = targetSnapshot.id;
  const noteText =
    decisionNote.value ||
    (keputusan === 'approve' ? 'Disetujui admin' : 'Ditolak karena melanggar pedoman');

  try {
    const res = await apiFetch('/api/admin/posts/moderate', {
      method: 'POST',
      body: JSON.stringify({
        post_id: currentId,
        keputusan,
        alasan: noteText
      })
    });

    if (res.success) {
      showFeedback(
        keputusan === 'approve' ? 'success' : 'danger',
        keputusan === 'approve'
          ? `✓ Kiriman ${currentId.slice(0, 8)} di-ACC, hilang dari Waiting, dan pindah ke daftar ACC.`
          : `✕ Kiriman ${currentId.slice(0, 8)} ditolak, hilang dari Waiting, dan pindah ke daftar Rejected.`
      );

      const preservedApproveStatus =
        targetSnapshot.status === 'resolved' || targetSnapshot.status === 'sold'
          ? targetSnapshot.status
          : 'approved';

      const updatedPost: AdminPost = {
        ...targetSnapshot,
        ...(res.data?.post || {}),
        status:
          res.data?.post?.status || (keputusan === 'approve' ? preservedApproveStatus : 'rejected'),
        is_boosted:
          keputusan === 'reject'
            ? false
            : Boolean(res.data?.post?.is_boosted ?? targetSnapshot.is_boosted),
        extra_meta: {
          ...(targetSnapshot.extra_meta || {}),
          ...(res.data?.post?.extra_meta || {}),
          pending_report_review: false,
          moderation_decision: keputusan,
          moderation_reason: noteText,
          moderated_at: res.data?.post?.extra_meta?.moderated_at || new Date().toISOString()
        }
      };

      // Hapus seketika dari daftar Waiting agar tidak menumpuk
      flaggedPosts.value = flaggedPosts.value.filter((p) => p.id !== currentId);
      adminBadges.setCounts({ flagged: flaggedPosts.value.length });

      // Pindahkan ke daftar ACC atau Rejected tanpa duplikasi
      approvedQueuePosts.value = approvedQueuePosts.value.filter((p) => p.id !== currentId);
      rejectedQueuePosts.value = rejectedQueuePosts.value.filter((p) => p.id !== currentId);
      if (keputusan === 'approve') {
        approvedQueuePosts.value.unshift(updatedPost);
      } else {
        rejectedQueuePosts.value.unshift(updatedPost);
      }

      selectedPost.value = filteredFlaggedPosts.value[0] || null;
      if (selectedPost.value) {
        selectPost(selectedPost.value);
      } else {
        decisionNote.value = '';
      }

      // Segarkan audit log & daftar semua kiriman
      loadAuditLogs();
      loadAllPosts();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal mengeksekusi moderasi');
  } finally {
    isProcessing.value = false;
  }
}

// Daftar aktif berdasarkan kategori status di Antrean Moderasi (Waiting / ACC / Rejected)
const currentQueueBucket = computed<AdminPost[]>(() => {
  if (activeQueueStatusTab.value === 'approved') return approvedQueuePosts.value;
  if (activeQueueStatusTab.value === 'rejected') return rejectedQueuePosts.value;
  return flaggedPosts.value;
});

// Hitung jumlah antrean per jenis konten pada status tab yang sedang dipilih
const queueCounts = computed(() => {
  let menfess = 0;
  let marketplace = 0;
  let lost_found = 0;
  for (const p of currentQueueBucket.value) {
    if (p.kategori === 'marketplace') marketplace++;
    else if (p.kategori === 'lost_found') lost_found++;
    else menfess++;
  }
  return {
    all: currentQueueBucket.value.length,
    menfess,
    marketplace,
    lost_found,
  };
});

// Filter daftar kiriman di tab Semua Kiriman (dukung judul, ID, email, kategori, & teks)
const filteredAllPosts = computed(() => {
  const q = searchQueries.value.posts.trim().toLowerCase();
  if (!q) return allPosts.value;
  return allPosts.value.filter((p) => {
    const hay = [
      p.id,
      p.kategori,
      p.teks_konten,
      p.author_email,
      String(p.extra_meta?.judul || '')
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
});

// Filter antrean lokal berdasarkan status bucket (Waiting/ACC/Rejected), kategori konten, & pencarian
const filteredFlaggedPosts = computed(() => {
  const q = searchQueries.value.queue.trim().toLowerCase();
  return currentQueueBucket.value.filter((p) => {
    const matchCategory =
      activeQueueCategoryFilter.value === 'semua' || p.kategori === activeQueueCategoryFilter.value;
    const matchSearch =
      !q ||
      p.teks_konten.toLowerCase().includes(q) ||
      String(p.extra_meta?.judul || '').toLowerCase().includes(q) ||
      p.id.toLowerCase().includes(q);
    return matchCategory && matchSearch;
  });
});

watch(filteredFlaggedPosts, (list) => {
  if (list.length === 0) {
    selectedPost.value = null;
    return;
  }
  if (!selectedPost.value || !list.some((p) => p.id === selectedPost.value?.id)) {
    selectPost(list[0]);
  }
});

const filteredAuditLogs = computed(() => {
  const q = searchQueries.value.logs.trim().toLowerCase();
  return auditLogs.value.filter((log) => {
    if (activeLogDecisionFilter.value !== 'semua' && log.keputusan !== activeLogDecisionFilter.value) {
      return false;
    }

    if (q) {
      const statusText =
        log.keputusan === 'approve'
          ? 'disetujui acc approve'
          : log.keputusan === 'flagged_ai'
          ? 'ditahan ai flagged'
          : 'ditolak sanksi reject ban flag';
      const hay = [
        log.id,
        log.post_id,
        log.post_snippet,
        log.admin_email,
        log.alasan,
        log.keputusan,
        statusText
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
});

// Statistik & filter riwayat transaksi QRIS
const txnStats = computed(() => {
  if (serverTxnSummary.value) {
    return serverTxnSummary.value;
  }

  let totalRevenue = 0;
  let settledCount = 0;
  let pendingCount = 0;
  let failedCount = 0;

  for (const t of transactions.value) {
    const amount = Number(t.gross_amount || 0);
    if (t.status_pembayaran === 'settlement') {
      settledCount++;
      totalRevenue += amount;
    } else if (t.status_pembayaran === 'pending') {
      pendingCount++;
    } else {
      failedCount++;
    }
  }

  return { totalRevenue, settledCount, pendingCount, failedCount };
});

function getTxnFeatureType(txn: Transaction): 'superchat' | 'boost_listing' {
  if (
    txn.feature_type === 'boost_listing' ||
    txn.post_kategori === 'marketplace' ||
    String(txn.midtrans_order_id || '').toUpperCase().includes('BOOST')
  ) {
    return 'boost_listing';
  }
  return 'superchat';
}

const filteredTransactions = computed(() => {
  const q = searchQueries.value.transactions.trim().toLowerCase();
  return transactions.value.filter((txn) => {
    if (activeTxnStatusFilter.value === 'settlement' && txn.status_pembayaran !== 'settlement') {
      return false;
    }
    if (activeTxnStatusFilter.value === 'pending' && txn.status_pembayaran !== 'pending') {
      return false;
    }
    if (
      activeTxnStatusFilter.value === 'failed' &&
      txn.status_pembayaran !== 'expire' &&
      txn.status_pembayaran !== 'cancel'
    ) {
      return false;
    }

    const fType = getTxnFeatureType(txn);
    if (activeTxnFeatureFilter.value !== 'semua' && fType !== activeTxnFeatureFilter.value) {
      return false;
    }

    if (q) {
      const hay = [
        txn.midtrans_order_id,
        txn.post_id,
        txn.user_email,
        txn.post_snippet,
        txn.payment_type
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
});

function formatRupiah(amount: number) {
  return 'Rp' + Number(amount || 0).toLocaleString('id-ID');
}

function formatTime(isoStr: string) {
  if (!isoStr) return '-';
  const date = new Date(isoStr);
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' +
    date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
}
</script>

<template>
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Sidebar Kiri Terpadu (identik di seluruh halaman khusus role Admin) -->
    <AppSidebar
      :active-admin-section="activeSection"
      @select-admin-section="selectSection"
    />

    <!-- Main Content Area -->
    <div class="flex-1 min-w-0 w-full space-y-6">
      <!-- Header Section -->
      <div class="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div class="text-[11px] font-semibold text-ink-muted tracking-wider uppercase mb-1">
            DASBOR MODERASI / ADMINISTRATOR
          </div>
          <div class="flex flex-wrap items-baseline gap-3">
            <h1 class="font-serif text-3xl sm:text-4xl text-ink font-normal leading-tight">
              {{
                activeSection === 'posts'
                  ? 'Pantau semua kiriman.'
                  : activeSection === 'queue'
                  ? 'Antrean moderasi AI.'
                  : activeSection === 'users'
                  ? 'Kelola pengguna.'
                  : activeSection === 'logs'
                  ? 'Riwayat log audit.'
                  : 'Transaksi QRIS Midtrans.'
              }}
            </h1>

            <span
              v-if="activeSection === 'queue'"
              class="px-2.5 py-0.5 text-xs font-bold rounded-xs"
              :class="flaggedPosts.length > 0 ? 'bg-badge-superchatBg text-badge-superchatText' : 'bg-emerald-100 text-emerald-800'"
            >
              {{ flaggedPosts.length }} perlu tinjauan
            </span>
            <span
              v-else-if="activeSection === 'posts'"
              class="px-2.5 py-0.5 text-xs font-bold rounded-xs bg-primary-soft text-primary"
            >
              {{ totalPosts }} kiriman termonitor
            </span>
            <span
              v-else-if="activeSection === 'users'"
              class="px-2.5 py-0.5 text-xs font-bold rounded-xs bg-slate-100 text-slate-800"
            >
              {{ totalUsers }} pengguna terdaftar
            </span>
            <span
              v-else-if="activeSection === 'transactions'"
              class="px-2.5 py-0.5 text-xs font-bold rounded-xs bg-emerald-100 text-emerald-800"
            >
              {{ formatRupiah(txnStats.totalRevenue) }} pendapatan lunas
            </span>
          </div>
          <p class="text-xs sm:text-sm text-ink-muted mt-1.5">
            {{
              activeSection === 'posts'
                ? 'Pantau kiriman Menfess, Marketplace, dan Lost & Found biasa. Hapus kiriman atau beri tindakan ke akun pembuat.'
                : activeSection === 'queue'
                ? 'Tinjau konten yang ditahan oleh sistem AI. Utamakan konteks, keamanan, dan jejak keputusan yang jelas.'
                : activeSection === 'users'
                ? 'Daftar seluruh akun pengguna. Berikan flag (suspend), blokir (ban), atau pulihkan akun mahasiswa.'
                : activeSection === 'logs'
                ? 'Catatan permanen setiap tindakan persetujuan, penolakan, penghapusan, dan sanksi pengguna.'
                : 'Catatan pembayaran verifikasi QRIS Midtrans untuk Superchat dan Boost Listing.'
            }}
          </p>
        </div>

        <button
          @click="
            activeSection === 'posts'
              ? loadAllPosts()
              : activeSection === 'queue'
              ? loadFlaggedQueue()
              : activeSection === 'users'
              ? loadUsers()
              : activeSection === 'logs'
              ? loadAuditLogs()
              : loadTransactions()
          "
          class="bg-surface border border-border hover:bg-surface-muted text-ink text-xs font-semibold px-3 py-2 rounded-sm transition-all flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
        >
          <RefreshCw
            class="w-3.5 h-3.5"
            :class="{
              'animate-spin':
                isLoadingPosts || isLoadingQueue || isLoadingUsers || isLoadingLogs || isLoadingTransactions
            }"
          />
          <span>Segarkan Data</span>
        </button>
      </div>

      <!-- Action Feedback Banner -->
      <div
        v-if="actionFeedback"
        class="p-3.5 rounded-sm text-xs font-semibold flex items-center gap-2 shadow-xs transition-all"
        :class="[
          actionFeedback.type === 'success' ? 'bg-emerald-50 border border-emerald-300 text-emerald-800' : '',
          actionFeedback.type === 'danger' ? 'bg-red-50 border border-red-300 text-red-800' : '',
          actionFeedback.type === 'info' ? 'bg-amber-50 border border-amber-300 text-amber-800' : ''
        ]"
      >
        <CheckCircle2 v-if="actionFeedback.type === 'success'" class="w-4 h-4 shrink-0" />
        <AlertTriangle v-else class="w-4 h-4 shrink-0" />
        <span>{{ actionFeedback.message }}</span>
      </div>

      <!-- Top Search Bar (shared across views) -->
      <div class="relative w-full">
        <Search class="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          v-model="searchQuery"
          @keyup.enter="activeSection === 'users' ? loadUsers() : null"
          type="text"
          :placeholder="
            activeSection === 'users'
              ? 'Cari email pengguna... (tekan Enter)'
              : activeSection === 'logs'
              ? 'Cari log audit: ID, admin, cuplikan kiriman, catatan, atau status...'
              : activeSection === 'transactions'
              ? 'Cari Order ID Midtrans, email pembayar, atau judul kiriman...'
              : 'Cari kata kunci, judul, ID kiriman, atau penulis...'
          "
          class="w-full pl-10 pr-9 py-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink placeholder:text-ink-muted transition-colors"
        />
        <button
          v-if="searchQuery"
          type="button"
          @click="
            searchQuery = '';
            if (activeSection === 'users') loadUsers();
          "
          title="Bersihkan pencarian"
          class="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink p-1 rounded-xs transition-colors cursor-pointer"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Mobile navigation pills -->
      <div class="flex lg:hidden items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          @click="selectSection('posts')"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'posts' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Semua Kiriman ({{ totalPosts }})
        </button>
        <button
          @click="selectSection('queue')"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'queue' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Antrean ({{ flaggedPosts.length }})
        </button>
        <button
          @click="selectSection('users')"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'users' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Pengguna
        </button>
        <button
          @click="selectSection('logs')"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'logs' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Log Audit
        </button>
        <button
          @click="selectSection('transactions')"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'transactions' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Transaksi
        </button>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 1: SEMUA KIRIMAN (FEED MONITOR) -->
      <!-- ================================================================= -->
      <div v-if="activeSection === 'posts'" class="space-y-4">
        <!-- Filter Controls -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
          <!-- Kategori Tabs -->
          <div class="flex items-center gap-4 text-xs font-medium overflow-x-auto">
            <button
              @click="activePostsCategoryFilter = 'semua'"
              class="pb-1 transition-colors whitespace-nowrap"
              :class="activePostsCategoryFilter === 'semua' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              Semua Kategori
            </button>
            <button
              @click="activePostsCategoryFilter = 'menfess'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activePostsCategoryFilter === 'menfess' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <MessageSquare class="w-3.5 h-3.5" />
              <span>Menfess</span>
            </button>
            <button
              @click="activePostsCategoryFilter = 'marketplace'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activePostsCategoryFilter === 'marketplace' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <ShoppingBag class="w-3.5 h-3.5" />
              <span>Marketplace</span>
            </button>
            <button
              @click="activePostsCategoryFilter = 'lost_found'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activePostsCategoryFilter === 'lost_found' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <HelpCircle class="w-3.5 h-3.5" />
              <span>Lost & Found</span>
            </button>
          </div>

          <!-- Status Filter Pills -->
          <div class="flex items-center gap-1.5 text-[11px] overflow-x-auto">
            <span class="text-ink-muted font-semibold mr-1">Status:</span>
            <button
              v-for="st in ['semua', 'waiting', 'approved', 'flagged', 'rejected', 'resolved', 'deleted']"
              :key="st"
              @click="activeStatusFilter = st as any"
              class="px-2 py-0.5 rounded-xs capitalize font-medium transition-colors border"
              :class="
                activeStatusFilter === st
                  ? 'bg-ink text-white border-ink font-bold'
                  : 'bg-surface text-ink-muted border-border hover:text-ink'
              "
            >
              {{ st === 'semua' ? 'Semua' : st === 'waiting' ? 'Waiting' : st === 'deleted' ? 'Terhapus' : st }}
            </button>
          </div>
        </div>

        <!-- Loading State -->
        <div v-if="isLoadingPosts" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat seluruh kiriman komunitas...</span>
        </div>

        <!-- Empty State -->
        <div
          v-else-if="filteredAllPosts.length === 0"
          class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-2"
        >
          <CheckCircle2 class="w-8 h-8 text-emerald-600 mx-auto" />
          <h3 class="font-bold text-ink text-sm">Tidak ada kiriman ditemukan</h3>
          <p>Coba sesuaikan kata kunci pencarian atau ubah filter kategori dan status.</p>
        </div>

        <!-- Posts List -->
        <div v-else class="space-y-3">
          <div
            v-for="post in filteredAllPosts"
            :key="post.id"
            class="bg-surface border border-border rounded-sm p-4 text-xs transition-shadow hover:shadow-xs space-y-3"
          >
            <!-- Card Header: Badges & Author Meta -->
            <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
              <div class="flex flex-wrap items-center gap-2">
                <!-- Category Badge -->
                <span
                  class="px-2 py-0.5 font-bold uppercase text-[10px] rounded-xs"
                  :class="[
                    post.kategori === 'menfess' ? 'bg-blue-100 text-blue-900' : '',
                    post.kategori === 'marketplace' ? 'bg-emerald-100 text-emerald-900' : '',
                    post.kategori === 'lost_found' ? 'bg-amber-100 text-amber-900' : ''
                  ]"
                >
                  {{ post.kategori === 'lost_found' ? 'Lost & Found' : post.kategori }}
                </span>

                <!-- Status Badge -->
                <span
                  class="px-2 py-0.5 font-bold uppercase text-[10px] rounded-xs"
                  :class="[
                    post.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : '',
                    post.status === 'flagged' ? 'bg-amber-100 text-amber-800' : '',
                    post.status === 'rejected' ? 'bg-red-100 text-red-800' : '',
                    post.status === 'resolved' || post.status === 'sold' ? 'bg-slate-200 text-slate-700' : '',
                    post.status === 'deleted' ? 'bg-zinc-200 text-zinc-700 border border-zinc-300' : ''
                  ]"
                >
                  {{ post.status === 'deleted' ? 'Terhapus' : post.status }}
                </span>

                <!-- Waiting Review Badge -->
                <span
                  v-if="isPostWaitingReview(post)"
                  class="px-2 py-0.5 bg-amber-50 text-amber-900 border border-amber-300 font-bold uppercase text-[10px] rounded-xs"
                >
                  Waiting
                </span>

                <!-- Boosted / Superchat Badge -->
                <span
                  v-if="isPostBoostActive(post)"
                  class="px-2 py-0.5 bg-badge-superchatBg text-badge-superchatText font-bold text-[10px] rounded-xs"
                >
                  ★ {{ post.kategori === 'marketplace' ? 'Boosted' : 'Superchat' }} · {{ formatRemainingBoostTime(post) }}
                </span>

                <!-- User Reports Count Badge -->
                <span
                  v-if="Number(post.extra_meta?.reports_count || 0) > 0"
                  class="px-2 py-0.5 bg-red-100 text-red-800 border border-red-200 font-bold text-[10px] rounded-xs"
                >
                  ⚑ {{ post.extra_meta?.reports_count }} Laporan Warga
                </span>

                <!-- AI Score Badge -->
                <span
                  v-if="post.ai_score > 0"
                  class="px-1.5 py-0.5 bg-slate-100 text-slate-700 font-mono text-[10px] rounded-xs"
                >
                  AI: {{ Math.round(post.ai_score * 100) }}%
                </span>
              </div>

              <!-- Author & Time -->
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                <span class="font-mono">{{ formatTime(post.created_at) }}</span>
                <span class="hidden sm:inline text-border">|</span>
                <div class="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span class="font-medium text-ink break-all">{{ post.author_email || 'student@menfessinaja.ac.id' }}</span>
                  <span
                    class="px-1.5 py-0.2 rounded-xs text-[10px] font-bold uppercase"
                    :class="[
                      post.author_status === 'suspended'
                        ? 'bg-amber-100 text-amber-900 border border-amber-300'
                        : post.author_status === 'banned'
                        ? 'bg-red-100 text-red-900 border border-red-300'
                        : 'bg-emerald-50 text-emerald-700'
                    ]"
                  >
                    {{
                      post.author_status === 'suspended'
                        ? 'Flagged'
                        : post.author_status === 'banned'
                        ? 'Banned'
                        : 'Aktif'
                    }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Card Content Body -->
            <div class="space-y-2">
              <h4 v-if="post.extra_meta?.judul" class="font-bold text-ink text-sm">
                {{ post.extra_meta.judul }}
              </h4>
              <p class="font-serif text-sm text-ink leading-relaxed whitespace-pre-line">
                {{ post.teks_konten }}
              </p>

              <!-- Media Preview jika ada -->
              <div v-if="post.media_url" class="pt-1">
                <a
                  :href="post.media_url"
                  target="_blank"
                  class="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-medium"
                >
                  <ExternalLink class="w-3.5 h-3.5" />
                  <span>Lihat lampiran media</span>
                </a>
              </div>

              <!-- Extra Meta Info (Marketplace / Lost & Found) -->
              <div
                v-if="post.extra_meta && (post.extra_meta.harga || post.extra_meta.lokasi || post.extra_meta.whatsapp)"
                class="p-2.5 bg-canvas/60 border border-border rounded-xs grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]"
              >
                <!-- Marketplace Meta -->
                <div v-if="post.extra_meta.harga">
                  <span class="text-ink-muted block text-[10px]">Harga:</span>
                  <strong class="text-emerald-700">Rp{{ Number(post.extra_meta.harga).toLocaleString('id-ID') }}</strong>
                </div>
                <div v-if="post.extra_meta.whatsapp">
                  <span class="text-ink-muted block text-[10px]">WhatsApp:</span>
                  <span class="font-mono text-ink">{{ post.extra_meta.whatsapp }}</span>
                </div>
                <div v-if="post.extra_meta.kondisi">
                  <span class="text-ink-muted block text-[10px]">Kondisi:</span>
                  <span class="capitalize text-ink">{{ post.extra_meta.kondisi }}</span>
                </div>

                <!-- Lost & Found Meta -->
                <div v-if="post.extra_meta.lokasi">
                  <span class="text-ink-muted block text-[10px]">Lokasi Terakhir:</span>
                  <span class="font-medium text-ink">{{ post.extra_meta.lokasi }}</span>
                </div>
                <div v-if="post.extra_meta.tipe_laporan">
                  <span class="text-ink-muted block text-[10px]">Tipe Laporan:</span>
                  <span class="capitalize font-bold text-ink">{{ post.extra_meta.tipe_laporan }}</span>
                </div>
                <div v-if="post.extra_meta.tanggal_kejadian">
                  <span class="text-ink-muted block text-[10px]">Tanggal Kejadian:</span>
                  <span class="text-ink">{{ post.extra_meta.tanggal_kejadian }}</span>
                </div>
              </div>

              <!-- Info Penghapusan (khusus status Terhapus) -->
              <div
                v-if="post.status === 'deleted'"
                class="p-2.5 bg-zinc-100 border border-zinc-300 rounded-xs text-[11px] text-zinc-800 space-y-1"
              >
                <div class="font-bold">
                  {{ post.extra_meta?.deleted_by === 'owner' ? 'Dihapus oleh Pemilik' : 'Dihapus oleh Admin' }}
                  <span v-if="post.extra_meta?.deleted_by_email" class="font-normal text-zinc-600">
                    ({{ post.extra_meta.deleted_by_email }})
                  </span>
                </div>
                <div v-if="post.extra_meta?.deleted_reason" class="text-zinc-700">
                  Alasan: {{ post.extra_meta.deleted_reason }}
                </div>
                <div v-if="post.extra_meta?.deleted_at" class="text-zinc-500 font-mono text-[10px]">
                  Waktu hapus: {{ formatTime(String(post.extra_meta.deleted_at)) }}
                </div>
              </div>
            </div>

            <!-- Card Actions Bar -->
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <span class="font-mono text-[10px] text-ink-muted">ID: {{ post.id }}</span>

              <div class="flex flex-wrap items-center gap-2">
                <!-- Quick Jump ke Antrean Moderasi jika status flagged atau punya laporan warga tertunda -->
                <button
                  v-if="isPostWaitingReview(post)"
                  @click="openPostInQueue(post)"
                  class="px-2.5 py-1.5 bg-primary hover:bg-primary-hover text-white rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors"
                  title="Tinjau dan ACC/Tolak kiriman ini di Antrean Moderasi"
                >
                  <ShieldAlert class="w-3.5 h-3.5" />
                  <span>Tinjau / ACC</span>
                </button>

                <!-- Action 1: Hapus Kiriman (khusus kiriman publik yang tayang / selesai) -->
                <button
                  v-if="['approved', 'resolved', 'sold'].includes(post.status)"
                  @click="handleDeletePost(post)"
                  :disabled="isProcessing"
                  class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Hapus postingan ACC ini dan pindahkan ke kategori Terhapus"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                  <span>Hapus Kiriman</span>
                </button>

                <!-- Action 2: Beri Flag Akun (jika belum banned) -->
                <button
                  v-if="post.author_status !== 'suspended' && post.author_status !== 'banned'"
                  @click="handleFlagUser(post.user_id, post.author_email)"
                  :disabled="isProcessing"
                  class="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Beri tanda peringatan (suspend) ke akun pemilik kiriman"
                >
                  <Flag class="w-3.5 h-3.5" />
                  <span>Beri Flag Akun</span>
                </button>

                <!-- Action 3: Blokir Akun (Ban) -->
                <button
                  v-if="post.author_status !== 'banned'"
                  @click="handleBanUser(post.user_id, post.author_email)"
                  :disabled="isProcessing"
                  class="px-2.5 py-1.5 bg-badge-lostBg hover:bg-red-100 text-badge-lostText border border-badge-lostText/30 rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Blokir total akun pemilik kiriman"
                >
                  <UserX class="w-3.5 h-3.5" />
                  <span>Blokir Akun</span>
                </button>

                <!-- Action 4: Pulihkan Akun (Unban/Unsuspend) jika sedang disanksi -->
                <button
                  v-if="post.author_status === 'suspended' || post.author_status === 'banned'"
                  @click="handleUnbanUser(post.user_id, post.author_email)"
                  :disabled="isProcessing"
                  class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Pulihkan status akun pengguna menjadi aktif"
                >
                  <UserCheck class="w-3.5 h-3.5" />
                  <span>Pulihkan Akun</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 2: ANTREAN MODERASI (WAITING / ACC / REJECTED) -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'queue'" class="space-y-4">
        <!-- Kategori Status Moderasi: Waiting, ACC, & Rejected -->
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            @click="activeQueueStatusTab = 'waiting'"
            class="px-3.5 py-2 rounded-sm font-semibold border transition-all inline-flex items-center gap-2 cursor-pointer"
            :class="
              activeQueueStatusTab === 'waiting'
                ? 'bg-amber-50 border-amber-400 text-amber-950 font-bold shadow-2xs'
                : 'bg-surface border-border text-ink-muted hover:text-ink hover:bg-surface-muted'
            "
          >
            <span>Waiting</span>
            <span
              class="px-1.5 py-0.2 text-[10px] font-bold rounded-xs"
              :class="
                flaggedPosts.length > 0
                  ? 'bg-amber-200 text-amber-950'
                  : 'bg-surface-muted text-ink-muted'
              "
            >
              {{ flaggedPosts.length }}
            </span>
          </button>

          <button
            type="button"
            @click="activeQueueStatusTab = 'approved'"
            class="px-3.5 py-2 rounded-sm font-semibold border transition-all inline-flex items-center gap-2 cursor-pointer"
            :class="
              activeQueueStatusTab === 'approved'
                ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold shadow-2xs'
                : 'bg-surface border-border text-ink-muted hover:text-ink hover:bg-surface-muted'
            "
          >
            <span>ACC</span>
            <span class="px-1.5 py-0.2 bg-emerald-100 text-emerald-800 text-[10px] font-bold rounded-xs">
              {{ approvedQueuePosts.length }}
            </span>
          </button>

          <button
            type="button"
            @click="activeQueueStatusTab = 'rejected'"
            class="px-3.5 py-2 rounded-sm font-semibold border transition-all inline-flex items-center gap-2 cursor-pointer"
            :class="
              activeQueueStatusTab === 'rejected'
                ? 'bg-red-50 border-red-400 text-red-900 font-bold shadow-2xs'
                : 'bg-surface border-border text-ink-muted hover:text-ink hover:bg-surface-muted'
            "
          >
            <span>Rejected</span>
            <span class="px-1.5 py-0.2 bg-red-100 text-red-800 text-[10px] font-bold rounded-xs">
              {{ rejectedQueuePosts.length }}
            </span>
          </button>
        </div>

        <!-- Filter Tabs Jenis Konten pada Kategori Terpilih -->
        <div class="flex items-center gap-4 sm:gap-6 border-b border-border pb-2.5 text-xs font-medium overflow-x-auto whitespace-nowrap">
          <button
            @click="activeQueueCategoryFilter = 'semua'"
            class="pb-1 transition-colors shrink-0"
            :class="activeQueueCategoryFilter === 'semua' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Semua ({{ queueCounts.all }})
          </button>
          <button
            @click="activeQueueCategoryFilter = 'menfess'"
            class="pb-1 transition-colors shrink-0"
            :class="activeQueueCategoryFilter === 'menfess' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Menfess ({{ queueCounts.menfess }})
          </button>
          <button
            @click="activeQueueCategoryFilter = 'marketplace'"
            class="pb-1 transition-colors shrink-0"
            :class="activeQueueCategoryFilter === 'marketplace' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Marketplace ({{ queueCounts.marketplace }})
          </button>
          <button
            @click="activeQueueCategoryFilter = 'lost_found'"
            class="pb-1 transition-colors shrink-0"
            :class="activeQueueCategoryFilter === 'lost_found' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Lost &amp; Found ({{ queueCounts.lost_found }})
          </button>
        </div>

        <!-- Loading State -->
        <div v-if="isLoadingQueue" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat data antrean moderasi...</span>
        </div>

        <!-- Empty State Antrean -->
        <div
          v-else-if="filteredFlaggedPosts.length === 0"
          class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-2"
        >
          <CheckCircle2 class="w-8 h-8 text-emerald-600 mx-auto" />
          <h3 class="font-bold text-ink text-sm">
            {{
              activeQueueStatusTab === 'waiting'
                ? 'Semua Antrean Waiting Bersih!'
                : activeQueueStatusTab === 'approved'
                ? 'Belum ada kiriman yang di-ACC'
                : 'Belum ada kiriman yang ditolak'
            }}
          </h3>
          <p>
            {{
              activeQueueStatusTab === 'waiting'
                ? 'Tidak ada konten yang menunggu tinjauan saat ini.'
                : activeQueueStatusTab === 'approved'
                ? 'Kiriman yang disetujui (ACC) dari antrean moderasi akan tampil di sini dan dapat dihapus bila diperlukan.'
                : 'Kiriman yang ditolak dari antrean moderasi akan tercatat sebagai arsip di sini.'
            }}
          </p>
        </div>

        <!-- Table & Review Workbench Layout -->
        <div v-else class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <!-- Left: Queue Table -->
          <div class="xl:col-span-7 space-y-4">
            <div class="flex items-center justify-between text-[11px] text-ink-muted font-medium">
              <span>
                {{
                  activeQueueStatusTab === 'waiting'
                    ? 'Waiting · Menunggu keputusan Admin ↓'
                    : activeQueueStatusTab === 'approved'
                    ? 'ACC · Sudah disetujui & tayang ↓'
                    : 'Rejected · Sudah ditolak (arsip audit) ↓'
                }}
              </span>
              <span>Evaluasi Moderasi AI NLP</span>
            </div>

            <!-- Table Container (Kartu tumpuk di mobile, Grid 12-kolom di sm >= 640px) -->
            <div class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
              <div class="hidden sm:grid sm:grid-cols-12 gap-2 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
                <div class="col-span-6">KIRIMAN</div>
                <div class="col-span-3">INDIKASI</div>
                <div class="col-span-2 text-right">SKOR AI</div>
                <div class="col-span-1 text-right">WIB</div>
              </div>

              <div class="divide-y divide-border">
                <div
                  v-for="item in filteredFlaggedPosts"
                  :key="item.id"
                  @click="selectPost(item)"
                  class="flex flex-col sm:grid sm:grid-cols-12 gap-1.5 sm:gap-2 p-3.5 hover:bg-canvas/50 transition-colors cursor-pointer sm:items-center"
                  :class="{ 'bg-primary-soft/50 font-medium': selectedPost?.id === item.id }"
                >
                  <div class="sm:col-span-6 min-w-0">
                    <div class="flex items-center justify-between gap-2 text-[10px] text-ink-muted leading-tight mb-0.5">
                      <span class="flex items-center gap-1.5">
                        <span>{{ item.id.slice(0, 8) }} / {{ item.kategori }}</span>
                        <span
                          class="px-1.5 py-0.2 rounded-xs font-bold uppercase text-[9px]"
                          :class="
                            activeQueueStatusTab === 'waiting'
                              ? 'bg-amber-100 text-amber-900'
                              : activeQueueStatusTab === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          "
                        >
                          {{
                            activeQueueStatusTab === 'waiting'
                              ? 'Waiting'
                              : activeQueueStatusTab === 'approved'
                              ? 'ACC'
                              : 'Rejected'
                          }}
                        </span>
                      </span>
                      <span class="sm:hidden font-mono">
                        {{ new Date(item.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) }} WIB
                      </span>
                    </div>
                    <div v-if="item.extra_meta?.judul" class="font-bold text-ink text-xs line-clamp-1">
                      {{ item.extra_meta.judul }}
                    </div>
                    <div
                      class="text-xs line-clamp-2 sm:line-clamp-1 break-words"
                      :class="item.extra_meta?.judul ? 'text-ink-muted text-[11px]' : 'font-bold text-ink'"
                    >
                      “{{ item.teks_konten }}”
                    </div>
                  </div>

                  <div class="sm:col-span-3 flex items-center justify-between sm:block gap-2 pt-1 sm:pt-0 border-t sm:border-t-0 border-border/50">
                    <span class="font-medium text-[11px] sm:text-xs text-badge-lostText truncate">
                      {{ (item.extra_meta?.moderation_flags as string[])?.join(', ') || 'Mencurigakan' }}
                    </span>
                    <span class="sm:hidden font-bold text-xs text-badge-lostText shrink-0">
                      AI {{ Math.round((item.ai_score || 0) * 100) }}%
                    </span>
                  </div>

                  <div class="hidden sm:block sm:col-span-2 text-right font-bold text-xs text-badge-lostText">
                    {{ Math.round((item.ai_score || 0) * 100) }}%
                  </div>

                  <div class="hidden sm:block sm:col-span-1 text-right text-[11px] text-ink-muted font-mono">
                    {{ new Date(item.created_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) }}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Right: Detail Review Box -->
          <div v-if="selectedPost" class="xl:col-span-5 bg-surface border border-border p-5 rounded-sm space-y-4 shadow-xs sticky top-24">
            <div class="flex items-center justify-between text-xs">
              <span class="font-mono font-bold text-ink">ID: {{ selectedPost.id.slice(0, 13) }}...</span>
              <span
                class="px-2 py-0.5 font-bold text-[10px] rounded-xs uppercase"
                :class="
                  activeQueueStatusTab === 'waiting'
                    ? 'bg-badge-superchatBg text-badge-superchatText'
                    : activeQueueStatusTab === 'approved'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-red-100 text-red-800'
                "
              >
                {{
                  activeQueueStatusTab === 'waiting'
                    ? `Waiting · Skor ${Math.round((selectedPost.ai_score || 0) * 100)}%`
                    : activeQueueStatusTab === 'approved'
                    ? `ACC · Skor ${Math.round((selectedPost.ai_score || 0) * 100)}%`
                    : `Rejected · Skor ${Math.round((selectedPost.ai_score || 0) * 100)}%`
                }}
              </span>
            </div>

            <h2 class="font-serif text-xl sm:text-2xl text-ink font-normal leading-snug">
              {{
                activeQueueStatusTab === 'waiting'
                  ? 'Tinjau konteks, bukan cuma skor.'
                  : activeQueueStatusTab === 'approved'
                  ? 'Kiriman sudah di-ACC Admin.'
                  : 'Kiriman ini telah ditolak.'
              }}
            </h2>

            <div class="text-[11px] text-ink-muted space-y-0.5 pb-2 border-b border-border">
              <div>Kategori: <strong>{{ selectedPost.kategori }}</strong> · {{ formatTime(selectedPost.created_at) }}</div>
              <div class="break-all">User ID internal: <code class="font-mono text-[10px]">{{ selectedPost.user_id }}</code></div>
            </div>

            <!-- Redacted / Flagged Text Box -->
            <div class="p-3.5 bg-badge-lostBg/60 border border-badge-lostText/20 rounded-xs space-y-1.5">
              <div class="text-[10px] font-bold text-badge-lostText tracking-wider uppercase flex items-center justify-between">
                <span>{{ selectedPost.extra_meta?.judul ? 'JUDUL & DESKRIPSI KIRIMAN' : 'ISI TEKS KONTEN' }}</span>
                <span>TERDETEKSI AI</span>
              </div>
              <div v-if="selectedPost.extra_meta?.judul" class="font-bold text-sm text-ink">
                {{ selectedPost.extra_meta.judul }}
              </div>
              <p class="font-serif text-xs text-ink leading-relaxed whitespace-pre-line">
                {{ selectedPost.teks_konten }}
              </p>

              <!-- Detail Metadata Marketplace / Lost & Found -->
              <div
                v-if="selectedPost.extra_meta && (selectedPost.extra_meta.harga || selectedPost.extra_meta.lokasi || selectedPost.extra_meta.whatsapp)"
                class="pt-2 mt-2 border-t border-badge-lostText/20 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink"
              >
                <span v-if="selectedPost.extra_meta.harga">
                  Harga: <strong class="text-emerald-700">Rp{{ Number(selectedPost.extra_meta.harga).toLocaleString('id-ID') }}</strong>
                </span>
                <span v-if="selectedPost.extra_meta.lokasi">
                  Lokasi: <strong>{{ selectedPost.extra_meta.lokasi }}</strong>
                </span>
                <span v-if="selectedPost.extra_meta.whatsapp">
                  WA: <code class="font-mono">{{ selectedPost.extra_meta.whatsapp }}</code>
                </span>
                <span v-if="selectedPost.extra_meta.tipe_laporan" class="capitalize">
                  Laporan: <strong>{{ selectedPost.extra_meta.tipe_laporan }}</strong>
                </span>
              </div>

              <!-- Preview Foto Jika Ada (Kotak 1:1 proporsional) -->
              <div v-if="selectedPost.media_url" class="pt-2 space-y-1.5">
                <img
                  :src="selectedPost.media_url"
                  alt="Lampiran media kiriman"
                  class="w-full max-w-[260px] aspect-square object-cover rounded-xs border border-border bg-surface"
                />
                <a
                  :href="selectedPost.media_url"
                  target="_blank"
                  class="inline-flex items-center gap-1 text-[10px] text-primary hover:underline font-medium"
                >
                  <ExternalLink class="w-3 h-3" />
                  <span>Buka gambar ukuran penuh</span>
                </a>
              </div>
            </div>

            <!-- Detection Points -->
            <div class="space-y-1.5 text-xs">
              <div class="font-bold text-badge-lostText text-[11px]">
                Indikasi Pelanggaran: {{ (selectedPost.extra_meta?.moderation_flags as string[])?.join(', ') || 'Toxic / Ujaran mencurigakan' }}
              </div>
              <div
                v-if="selectedPost.extra_meta?.moderation_reason"
                class="p-2.5 bg-amber-50 border border-amber-200 rounded-xs text-[11px] text-amber-950 leading-snug"
              >
                <strong>Analisis AI Moderator:</strong> {{ selectedPost.extra_meta.moderation_reason }}
              </div>

              <!-- Daftar Laporan Warga jika ada -->
              <div
                v-if="Array.isArray(selectedPost.extra_meta?.user_reports) && selectedPost.extra_meta.user_reports.length > 0"
                class="p-2.5 bg-red-50 border border-red-200 rounded-xs space-y-1.5"
              >
                <div class="text-[10px] font-bold uppercase tracking-wider text-red-800">
                  Laporan Warga ({{ selectedPost.extra_meta.user_reports.length }}x)
                </div>
                <div
                  v-for="(rep, rIdx) in selectedPost.extra_meta.user_reports"
                  :key="rIdx"
                  class="text-[11px] text-red-900 border-t border-red-200/60 pt-1 first:border-t-0 first:pt-0"
                >
                  <strong>{{ rep.reason_label }}</strong>
                  <span v-if="rep.detail"> — “{{ rep.detail }}”</span>
                </div>
              </div>
              <div class="text-[11px] text-ink grid grid-cols-2 gap-2 pt-1 border-t border-border">
                <div>
                  <span class="text-ink-muted block text-[10px]">Filter Regex:</span>
                  <span class="font-medium text-emerald-700">Tersanitasi</span>
                </div>
                <div>
                  <span class="text-ink-muted block text-[10px]">Probabilitas AI:</span>
                  <span class="font-bold text-badge-lostText">{{ Math.round((selectedPost.ai_score || 0) * 100) }}%</span>
                </div>
              </div>
            </div>

            <!-- Cabang A: Status WAITING (Input Catatan & Tombol ACC / Reject) -->
            <template v-if="activeQueueStatusTab === 'waiting'">
              <div>
                <label class="block text-xs font-semibold text-ink mb-1">Catatan keputusan / Alasan *</label>
                <textarea
                  v-model="decisionNote"
                  rows="2"
                  placeholder="Tuliskan alasan persetujuan atau penolakan..."
                  class="w-full p-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink leading-relaxed"
                ></textarea>
              </div>

              <div class="space-y-2 pt-1">
                <div class="flex items-center gap-2">
                  <button
                    @click="handleModerate('approve')"
                    :disabled="isProcessing"
                    class="flex-1 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-2.5 rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <Loader2 v-if="isProcessing" class="w-3.5 h-3.5 animate-spin" />
                    <span>Setujui (ACC)</span>
                  </button>
                  <button
                    @click="handleModerate('reject')"
                    :disabled="isProcessing"
                    class="flex-1 bg-badge-lostText hover:bg-red-800 active:scale-[0.99] text-white text-xs font-semibold py-2.5 rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <Loader2 v-if="isProcessing" class="w-3.5 h-3.5 animate-spin" />
                    <span>Tolak</span>
                  </button>
                </div>

                <!-- Sanksi Akun (tanpa tombol hapus karena status masih waiting) -->
                <div class="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    v-if="selectedPost.author_status !== 'suspended' && selectedPost.author_status !== 'banned'"
                    @click="handleFlagUser(selectedPost.user_id, selectedPost.author_email)"
                    :disabled="isProcessing"
                    class="flex-1 bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                    title="Beri Flag pada akun pengirim"
                  >
                    <Flag class="w-3.5 h-3.5" />
                    <span>Beri Flag Akun</span>
                  </button>
                  <button
                    v-if="selectedPost.author_status !== 'banned'"
                    @click="handleBanUser(selectedPost.user_id, selectedPost.author_email)"
                    :disabled="isProcessing"
                    class="flex-1 bg-surface border border-badge-lostText text-badge-lostText hover:bg-badge-lostBg text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                    title="Blokir Akun Pengirim"
                  >
                    <UserX class="w-3.5 h-3.5" />
                    <span>Blokir Akun</span>
                  </button>
                </div>
              </div>

              <p class="text-[10px] text-ink-muted leading-tight">
                Menyetujui (ACC) atau menolak akan langsung memindahkan kiriman keluar dari daftar Waiting serta mencatat jejak audit permanen.
              </p>
            </template>

            <!-- Cabang B: Status ACC (Tayang & Bisa Dihapus) -->
            <template v-else-if="activeQueueStatusTab === 'approved'">
              <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xs text-[11px] text-emerald-950 space-y-1">
                <div class="font-bold">Status: Sudah di-ACC &amp; tayang di linimasa</div>
                <div v-if="selectedPost.extra_meta?.moderated_at" class="text-emerald-800">
                  Diputuskan pada: {{ formatTime(String(selectedPost.extra_meta.moderated_at)) }}
                </div>
                <div v-if="selectedPost.extra_meta?.moderation_reason" class="text-emerald-900">
                  Catatan Admin: {{ selectedPost.extra_meta.moderation_reason }}
                </div>
              </div>

              <div class="space-y-2 pt-1">
                <button
                  v-if="['approved', 'resolved', 'sold'].includes(selectedPost.status)"
                  @click="handleDeletePost(selectedPost)"
                  :disabled="isProcessing"
                  class="w-full px-3 py-2 bg-red-600 text-white hover:bg-red-700 text-xs font-semibold rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Hapus kiriman ACC ini dan pindahkan ke kategori Terhapus"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                  <span>Hapus Kiriman</span>
                </button>

                <div class="flex flex-wrap items-center gap-2">
                  <button
                    v-if="selectedPost.author_status !== 'suspended' && selectedPost.author_status !== 'banned'"
                    @click="handleFlagUser(selectedPost.user_id, selectedPost.author_email)"
                    :disabled="isProcessing"
                    class="flex-1 bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <Flag class="w-3.5 h-3.5" />
                    <span>Beri Flag Akun</span>
                  </button>
                  <button
                    v-if="selectedPost.author_status !== 'banned'"
                    @click="handleBanUser(selectedPost.user_id, selectedPost.author_email)"
                    :disabled="isProcessing"
                    class="flex-1 bg-surface border border-badge-lostText text-badge-lostText hover:bg-badge-lostBg text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    <UserX class="w-3.5 h-3.5" />
                    <span>Blokir Akun</span>
                  </button>
                </div>
              </div>
            </template>

            <!-- Cabang C: Status REJECTED (Arsip Audit, Tanpa Tombol Hapus) -->
            <template v-else>
              <div class="p-3 bg-red-50 border border-red-200 rounded-xs text-[11px] text-red-950 space-y-1">
                <div class="font-bold">Status: Ditolak (Rejected) — Tidak tayang di linimasa</div>
                <div v-if="selectedPost.extra_meta?.moderated_at" class="text-red-800">
                  Ditolak pada: {{ formatTime(String(selectedPost.extra_meta.moderated_at)) }}
                </div>
                <div v-if="selectedPost.extra_meta?.moderation_reason" class="text-red-900">
                  Alasan Penolakan: {{ selectedPost.extra_meta.moderation_reason }}
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-1">
                <button
                  v-if="selectedPost.author_status !== 'suspended' && selectedPost.author_status !== 'banned'"
                  @click="handleFlagUser(selectedPost.user_id, selectedPost.author_email)"
                  :disabled="isProcessing"
                  class="flex-1 bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                >
                  <Flag class="w-3.5 h-3.5" />
                  <span>Beri Flag Akun</span>
                </button>
                <button
                  v-if="selectedPost.author_status !== 'banned'"
                  @click="handleBanUser(selectedPost.user_id, selectedPost.author_email)"
                  :disabled="isProcessing"
                  class="flex-1 bg-surface border border-badge-lostText text-badge-lostText hover:bg-badge-lostBg text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                >
                  <UserX class="w-3.5 h-3.5" />
                  <span>Blokir Akun</span>
                </button>
              </div>

              <p class="text-[10px] text-ink-muted leading-tight">
                Kiriman berstatus Rejected disimpan sebagai arsip audit moderasi; hanya kiriman yang sudah di-ACC yang dapat dihapus dari linimasa.
              </p>
            </template>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 3: KELOLA PENGGUNA (USER MANAGEMENT) -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'users'" class="space-y-4">
        <!-- Filter Status Pengguna -->
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="text-ink-muted font-semibold mr-1">Status Pengguna:</span>
            <button
              v-for="st in ['semua', 'active', 'suspended', 'banned']"
              :key="st"
              @click="activeUserStatusFilter = st as any"
              class="px-2.5 py-1 rounded-xs font-medium text-xs transition-colors border"
              :class="
                activeUserStatusFilter === st
                  ? 'bg-ink text-white border-ink font-bold'
                  : 'bg-surface text-ink-muted border-border hover:text-ink'
              "
            >
              {{
                st === 'semua'
                  ? 'Semua'
                  : st === 'active'
                  ? 'Aktif'
                  : st === 'suspended'
                  ? 'Ditangguhkan (Flagged)'
                  : 'Diblokir (Banned)'
              }}
            </button>
          </div>
        </div>

        <!-- Loading State -->
        <div v-if="isLoadingUsers" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat daftar akun pengguna...</span>
        </div>

        <!-- Empty State -->
        <div
          v-else-if="usersList.length === 0"
          class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-2"
        >
          <Users class="w-8 h-8 text-ink-muted mx-auto" />
          <h3 class="font-bold text-ink text-sm">Tidak ada pengguna ditemukan</h3>
          <p>Coba gunakan kata kunci pencarian email yang lain.</p>
        </div>

        <!-- Users Table (Kartu responsif di mobile, Grid 12-kolom di md >= 768px) -->
        <div v-else class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
          <div class="hidden md:grid md:grid-cols-12 gap-2 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
            <div class="col-span-4">EMAIL PENGGUNA</div>
            <div class="col-span-2">PERAN</div>
            <div class="col-span-2">STATUS</div>
            <div class="col-span-2">TERDAFTAR</div>
            <div class="col-span-2 text-right">TINDAKAN</div>
          </div>

          <div class="divide-y divide-border">
            <div
              v-for="user in usersList"
              :key="user.id"
              class="flex flex-col md:grid md:grid-cols-12 gap-2 md:gap-2 p-3.5 md:items-center hover:bg-canvas/40 transition-colors"
            >
              <!-- Email & ID -->
              <div class="md:col-span-4 min-w-0">
                <div class="font-bold text-ink text-xs flex flex-wrap items-center gap-1.5">
                  <span class="break-all">{{ user.email }}</span>
                  <span
                    v-if="user.role === 'admin'"
                    class="px-1.5 py-0.2 bg-primary-soft text-primary font-bold text-[9px] rounded-xs uppercase shrink-0"
                  >
                    Admin
                  </span>
                </div>
                <div class="text-[10px] font-mono text-ink-muted">ID: {{ user.id.slice(0, 13) }}...</div>
              </div>

              <!-- Role, Status & Terdaftar -->
              <div class="flex flex-wrap items-center gap-2 md:contents">
                <!-- Role -->
                <div class="md:col-span-2">
                  <span class="capitalize text-ink font-medium">{{ user.role }}</span>
                </div>

                <!-- Status -->
                <div class="md:col-span-2">
                  <span
                    class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase"
                    :class="[
                      user.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800'
                        : user.status === 'suspended'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-red-100 text-red-800'
                    ]"
                  >
                    {{
                      user.status === 'active'
                        ? '✓ Aktif'
                        : user.status === 'suspended'
                        ? '⚠ Flagged'
                        : '✕ Banned'
                    }}
                  </span>
                </div>

                <!-- Terdaftar -->
                <div class="md:col-span-2 text-[11px] text-ink-muted font-mono">
                  {{ formatTime(user.created_at) }}
                </div>
              </div>

              <!-- Actions -->
              <div class="md:col-span-2 flex flex-wrap items-center justify-start md:justify-end gap-1.5 pt-1 md:pt-0">
                <span v-if="user.role === 'admin'" class="text-[10px] text-ink-muted italic">
                  Akun Admin
                </span>

                <template v-else>
                  <!-- Flag button -->
                  <button
                    v-if="user.status !== 'suspended' && user.status !== 'banned'"
                    @click="handleFlagUser(user.id, user.email)"
                    :disabled="isProcessing"
                    class="p-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-sm transition-colors"
                    title="Beri Flag (Suspend) akun"
                  >
                    <Flag class="w-3.5 h-3.5" />
                  </button>

                  <!-- Ban button -->
                  <button
                    v-if="user.status !== 'banned'"
                    @click="handleBanUser(user.id, user.email)"
                    :disabled="isProcessing"
                    class="p-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-300 rounded-sm transition-colors"
                    title="Blokir akun (Ban)"
                  >
                    <UserX class="w-3.5 h-3.5" />
                  </button>

                  <!-- Unban / Pulihkan button -->
                  <button
                    v-if="user.status === 'suspended' || user.status === 'banned'"
                    @click="handleUnbanUser(user.id, user.email)"
                    :disabled="isProcessing"
                    class="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-300 rounded-sm font-semibold text-[11px] flex items-center gap-1 transition-colors"
                    title="Pulihkan status akun menjadi aktif"
                  >
                    <UserCheck class="w-3.5 h-3.5" />
                    <span>Aktifkan</span>
                  </button>
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 4: LOG AUDIT MODERASI -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'logs'" class="space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 class="font-serif text-xl text-ink font-normal">Riwayat Log Audit Moderasi</h3>
          <span class="text-xs text-ink-muted">
            {{
              searchQuery.trim() || activeLogDecisionFilter !== 'semua'
                ? `Menampilkan ${filteredAuditLogs.length} dari ${auditLogs.length} tindakan`
                : `${auditLogs.length} tindakan tercatat`
            }}
          </span>
        </div>

        <!-- Filter Keputusan Log Audit -->
        <div class="flex flex-wrap items-center gap-2 border-b border-border pb-3 text-xs">
          <span class="text-ink-muted font-semibold mr-1">Filter Keputusan:</span>
          <button
            type="button"
            @click="activeLogDecisionFilter = 'semua'"
            class="px-2.5 py-1 rounded-sm font-semibold transition-colors cursor-pointer"
            :class="activeLogDecisionFilter === 'semua' ? 'bg-ink text-canvas' : 'bg-surface border border-border text-ink-muted hover:text-ink'"
          >
            Semua
          </button>
          <button
            type="button"
            @click="activeLogDecisionFilter = 'approve'"
            class="px-2.5 py-1 rounded-sm font-semibold transition-colors cursor-pointer"
            :class="activeLogDecisionFilter === 'approve' ? 'bg-emerald-600 text-white' : 'bg-surface border border-border text-emerald-700 hover:bg-emerald-50'"
          >
            Disetujui
          </button>
          <button
            type="button"
            @click="activeLogDecisionFilter = 'flagged_ai'"
            class="px-2.5 py-1 rounded-sm font-semibold transition-colors cursor-pointer"
            :class="activeLogDecisionFilter === 'flagged_ai' ? 'bg-amber-600 text-white' : 'bg-surface border border-border text-amber-800 hover:bg-amber-50'"
          >
            Ditahan AI
          </button>
          <button
            type="button"
            @click="activeLogDecisionFilter = 'reject'"
            class="px-2.5 py-1 rounded-sm font-semibold transition-colors cursor-pointer"
            :class="activeLogDecisionFilter === 'reject' ? 'bg-red-600 text-white' : 'bg-surface border border-border text-red-700 hover:bg-red-50'"
          >
            Ditolak / Sanksi
          </button>
        </div>

        <div v-if="isLoadingLogs" class="p-12 text-center text-xs text-ink-muted flex items-center justify-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat riwayat log audit...</span>
        </div>

        <div v-else-if="filteredAuditLogs.length === 0" class="p-6 text-center text-xs text-ink-muted bg-surface border border-border rounded-sm">
          {{
            auditLogs.length > 0
              ? 'Tidak ada log audit yang cocok dengan pencarian atau filter yang dipilih.'
              : 'Belum ada riwayat tindakan moderasi.'
          }}
        </div>

        <div v-else class="bg-surface border border-border rounded-sm divide-y divide-border text-xs">
          <div
            v-for="log in filteredAuditLogs"
            :key="log.id"
            class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3"
          >
            <div class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
              <span class="font-mono text-ink-muted text-[11px] shrink-0">
                {{ formatTime(log.created_at) }}
              </span>
              <div class="min-w-0">
                <div class="font-semibold text-ink text-xs flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span
                    class="px-1.5 py-0.2 rounded-xs text-[10px] font-bold uppercase shrink-0"
                    :class="
                      log.keputusan === 'approve'
                        ? 'bg-emerald-100 text-emerald-800'
                        : log.keputusan === 'flagged_ai'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-red-100 text-red-800'
                    "
                  >
                    {{
                      log.keputusan === 'approve'
                        ? 'Disetujui'
                        : log.keputusan === 'flagged_ai'
                        ? 'Ditahan AI'
                        : 'Ditolak / Sanksi'
                    }}
                  </span>
                  <span class="break-words">{{ log.post_snippet ? `“${log.post_snippet}...”` : log.post_id || '-' }}</span>
                </div>
                <div class="text-[10px] text-ink-muted mt-0.5 break-words">
                  {{ log.keputusan === 'flagged_ai' ? 'Sistem:' : 'Admin:' }} <strong>{{ log.admin_email }}</strong> · Catatan: {{ log.alasan }}
                </div>
              </div>
            </div>
            <span class="text-[10px] font-mono text-ink-muted shrink-0">
              ID: {{ log.id.slice(0, 8) }}
            </span>
          </div>
        </div>

        <div class="p-3.5 bg-primary-soft rounded-xs text-xs text-ink leading-relaxed">
          <span class="font-bold text-primary block mb-0.5">Catatan Audit Permanen (SRS 2.5)</span>
          Log tindakan moderasi tersimpan secara permanen untuk integritas transparansi dan tidak dapat dihapus sepihak.
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 5: TRANSAKSI QRIS MIDTRANS -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'transactions'" class="space-y-4">
        <!-- Ringkasan Statistik Pembayaran QRIS -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-surface border border-border p-4 rounded-sm">
            <div class="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Total Pendapatan (Lunas)
            </div>
            <div class="text-lg sm:text-xl font-bold text-emerald-700 mt-1">
              {{ formatRupiah(txnStats.totalRevenue) }}
            </div>
            <div class="text-[10px] text-ink-muted mt-0.5">
              Akumulasi transaksi settlement
            </div>
          </div>

          <div class="bg-surface border border-border p-4 rounded-sm">
            <div class="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Transaksi Lunas
            </div>
            <div class="text-lg sm:text-xl font-bold text-ink mt-1">
              {{ txnStats.settledCount }}
            </div>
            <div class="text-[10px] text-emerald-700 font-medium mt-0.5">
              ✓ Boost / Superchat aktif
            </div>
          </div>

          <div class="bg-surface border border-border p-4 rounded-sm">
            <div class="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Menunggu Pembayaran
            </div>
            <div class="text-lg sm:text-xl font-bold text-amber-800 mt-1">
              {{ txnStats.pendingCount }}
            </div>
            <div class="text-[10px] text-ink-muted mt-0.5">
              Berstatus pending QRIS
            </div>
          </div>

          <div class="bg-surface border border-border p-4 rounded-sm">
            <div class="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
              Kedaluwarsa / Batal
            </div>
            <div class="text-lg sm:text-xl font-bold text-slate-700 mt-1">
              {{ txnStats.failedCount }}
            </div>
            <div class="text-[10px] text-ink-muted mt-0.5">
              Expire atau dibatalkan
            </div>
          </div>
        </div>

        <!-- Baris Filter Status & Tipe Fitur -->
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-surface border border-border p-3 rounded-sm text-xs">
          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              v-for="st in [
                { key: 'semua', label: `Semua (${txnStats.settledCount + txnStats.pendingCount + txnStats.failedCount})` },
                { key: 'settlement', label: `✓ Lunas (${txnStats.settledCount})` },
                { key: 'pending', label: `Pending (${txnStats.pendingCount})` },
                { key: 'failed', label: `Batal/Expire (${txnStats.failedCount})` }
              ]"
              :key="st.key"
              type="button"
              @click="activeTxnStatusFilter = st.key as any"
              class="px-2.5 py-1 rounded-xs font-semibold transition-colors cursor-pointer"
              :class="
                activeTxnStatusFilter === st.key
                  ? 'bg-primary text-white'
                  : 'bg-canvas text-ink hover:bg-surface-muted border border-border'
              "
            >
              {{ st.label }}
            </button>
          </div>

          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              v-for="ft in [
                { key: 'semua', label: 'Semua Fitur' },
                { key: 'superchat', label: 'Superchat Menfess' },
                { key: 'boost_listing', label: 'Boost Marketplace' }
              ]"
              :key="ft.key"
              type="button"
              @click="activeTxnFeatureFilter = ft.key as any"
              class="px-2.5 py-1 rounded-xs font-medium transition-colors cursor-pointer"
              :class="
                activeTxnFeatureFilter === ft.key
                  ? 'bg-ink text-white font-semibold'
                  : 'bg-canvas text-ink-muted hover:text-ink border border-border'
              "
            >
              {{ ft.label }}
            </button>
          </div>
        </div>

        <div v-if="isLoadingTransactions" class="p-10 text-center text-xs text-ink-muted flex items-center justify-center gap-2 bg-surface border border-border rounded-sm">
          <Loader2 class="w-4 h-4 animate-spin text-primary" />
          <span>Memuat riwayat transaksi QRIS dari basis data...</span>
        </div>

        <div v-else-if="filteredTransactions.length === 0" class="p-10 text-center text-xs text-ink-muted bg-surface border border-dashed border-border rounded-sm space-y-1.5">
          <CreditCard class="w-7 h-7 text-ink-muted/60 mx-auto" />
          <div class="font-bold text-ink text-sm">Tidak ada transaksi yang cocok</div>
          <p>
            {{
              transactions.length === 0
                ? 'Belum ada transaksi pembayaran QRIS untuk Superchat maupun Boost Marketplace.'
                : 'Coba ubah filter status, tipe fitur, atau kata kunci pencarian di atas.'
            }}
          </p>
        </div>

        <!-- Daftar Transaksi QRIS: kartu responsif di mobile, Grid 12-kolom di md >= 768px -->
        <div v-else class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
          <div class="hidden md:grid md:grid-cols-12 gap-3 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
            <div class="col-span-4">ORDER ID & PEMBAYAR</div>
            <div class="col-span-3">FITUR & KIRIMAN</div>
            <div class="col-span-2 text-right">NOMINAL</div>
            <div class="col-span-3 text-right">STATUS & WAKTU</div>
          </div>

          <div class="divide-y divide-border">
            <div
              v-for="txn in filteredTransactions"
              :key="txn.id || txn.midtrans_order_id"
              class="flex flex-col md:grid md:grid-cols-12 gap-2.5 md:gap-3 p-3.5 md:items-center hover:bg-canvas/40 transition-colors"
            >
              <!-- Kolom 1: Order ID & Pembayar -->
              <div class="md:col-span-4 min-w-0">
                <div class="font-mono font-bold text-ink text-[11px] break-all" :title="txn.midtrans_order_id">
                  {{ txn.midtrans_order_id }}
                </div>
                <div class="text-[11px] text-ink-muted truncate mt-0.5">
                  {{ txn.user_email || `User ${String(txn.user_id || '').slice(0, 8)}...` }}
                </div>
                <div class="text-[10px] text-ink-muted/80 uppercase font-mono mt-0.5">
                  Metode: {{ txn.payment_type === 'qris_simulated' ? 'QRIS (Simulasi)' : (txn.payment_type || 'QRIS').toUpperCase() }}
                </div>
              </div>

              <!-- Kolom 2: Fitur & Cuplikan Kiriman -->
              <div class="md:col-span-3 min-w-0">
                <div class="flex items-center gap-1.5 mb-0.5">
                  <span
                    v-if="getTxnFeatureType(txn) === 'boost_listing'"
                    class="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-100 text-emerald-900 font-bold text-[10px] rounded-xs"
                  >
                    <ShoppingBag class="w-2.5 h-2.5" />
                    <span>Boost {{ txn.boost_duration_days ? `${txn.boost_duration_days} Hari` : 'Marketplace' }}</span>
                  </span>
                  <span
                    v-else
                    class="inline-flex items-center gap-1 px-1.5 py-0.5 bg-primary-soft text-primary font-bold text-[10px] rounded-xs"
                  >
                    <Sparkles class="w-2.5 h-2.5" />
                    <span>Superchat 24 Jam</span>
                  </span>
                </div>
                <div v-if="txn.post_snippet" class="text-[11px] text-ink line-clamp-1" :title="txn.post_snippet">
                  “{{ txn.post_snippet }}”
                </div>
                <div class="text-[10px] text-ink-muted font-mono">
                  Post ID: {{ txn.post_id ? `${txn.post_id.slice(0, 8)}...` : '-' }}
                </div>
              </div>

              <!-- Kolom 3: Nominal -->
              <div class="md:col-span-2 text-left md:text-right font-bold text-ink text-sm">
                {{ formatRupiah(Number(txn.gross_amount)) }}
              </div>

              <!-- Kolom 4: Status, Waktu, & Tombol Sinkronisasi bila Pending -->
              <div class="md:col-span-3 flex flex-col items-start md:items-end gap-1">
                <div class="flex items-center gap-1.5">
                  <span
                    class="px-2 py-0.5 rounded-xs text-[10px] font-bold uppercase"
                    :class="[
                      txn.status_pembayaran === 'settlement'
                        ? 'bg-emerald-100 text-emerald-800'
                        : txn.status_pembayaran === 'pending'
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-red-100 text-red-800'
                    ]"
                  >
                    {{
                      txn.status_pembayaran === 'settlement'
                        ? '✓ Lunas'
                        : txn.status_pembayaran === 'pending'
                        ? '⏳ Pending'
                        : txn.status_pembayaran === 'expire'
                        ? 'Kedaluwarsa'
                        : 'Dibatalkan'
                    }}
                  </span>
                </div>

                <div class="text-[10px] text-ink-muted font-mono">
                  {{ formatTime(txn.created_at) }}
                </div>

                <!-- Tombol aksi cepat khusus transaksi pending -->
                <div v-if="txn.status_pembayaran === 'pending'" class="flex flex-wrap items-center gap-1 mt-0.5">
                  <button
                    type="button"
                    @click="handleSyncTransaction(txn.midtrans_order_id)"
                    :disabled="syncingOrderId === txn.midtrans_order_id"
                    class="px-2 py-0.5 bg-surface border border-border hover:bg-surface-muted text-ink text-[10px] font-semibold rounded-xs transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Cek status terbaru ke Midtrans"
                  >
                    <RefreshCw
                      class="w-2.5 h-2.5"
                      :class="{ 'animate-spin': syncingOrderId === txn.midtrans_order_id }"
                    />
                    <span>Cek Status</span>
                  </button>
                  <button
                    type="button"
                    @click="handleApproveTransactionManual(txn.midtrans_order_id)"
                    :disabled="syncingOrderId === txn.midtrans_order_id"
                    class="px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold rounded-xs transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    title="Verifikasi lunas & aktifkan boost"
                  >
                    <Zap class="w-2.5 h-2.5" />
                    <span>Setujui</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
