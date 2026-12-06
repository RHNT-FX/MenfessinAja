<script setup lang="ts">
import { useAuthStore } from '@/stores/auth';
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
  FileText,
  Flag,
  HelpCircle,
  Layers,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingBag,
  Trash2,
  UserCheck,
  Users,
  UserX
} from 'lucide-vue-next';
import { computed, onMounted, ref, watch } from 'vue';

export interface AdminPost extends Post {
  author_email?: string;
  author_status?: UserStatus;
  comments_count?: number;
}

const authStore = useAuthStore();

// Navigation & Tab state
const activeSection = ref<'posts' | 'queue' | 'users' | 'logs' | 'transactions'>('posts');
const activeCategoryFilter = ref<'semua' | 'menfess' | 'marketplace' | 'lost_found'>('semua');
const activeStatusFilter = ref<'semua' | 'approved' | 'flagged' | 'rejected' | 'resolved'>('semua');
const activeUserStatusFilter = ref<'semua' | 'active' | 'suspended' | 'banned'>('semua');
const searchQuery = ref('');

// State data riil dari backend
const allPosts = ref<AdminPost[]>([]);
const totalPosts = ref(0);
const flaggedPosts = ref<AdminPost[]>([]);
const usersList = ref<User[]>([]);
const totalUsers = ref(0);
const auditLogs = ref<(ModerationLog & { admin_email?: string; post_snippet?: string })[]>([]);
const transactions = ref<Transaction[]>([]);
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

onMounted(() => {
  loadAllPosts();
  loadFlaggedQueue();
  loadAuditLogs();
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

// Watcher untuk filter postingan
watch([activeCategoryFilter, activeStatusFilter], () => {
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
  isLoadingPosts.value = true;
  try {
    const params = new URLSearchParams();
    if (activeCategoryFilter.value !== 'semua') {
      params.append('kategori', activeCategoryFilter.value);
    } else {
      params.append('kategori', 'all');
    }

    if (activeStatusFilter.value !== 'semua') {
      params.append('status', activeStatusFilter.value);
    } else {
      params.append('status', 'all');
    }

    if (searchQuery.value.trim()) {
      params.append('search', searchQuery.value.trim());
    }
    params.append('limit', '50');

    const res = await apiFetch(`/api/admin/posts?${params.toString()}`);
    if (res.success && res.data) {
      allPosts.value = res.data.posts || [];
      totalPosts.value = res.data.total || allPosts.value.length;
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memuat kiriman komunitas');
  } finally {
    isLoadingPosts.value = false;
  }
}

async function loadUsers() {
  isLoadingUsers.value = true;
  try {
    const params = new URLSearchParams();
    if (activeUserStatusFilter.value !== 'semua') {
      params.append('status', activeUserStatusFilter.value);
    } else {
      params.append('status', 'all');
    }

    if (searchQuery.value.trim()) {
      params.append('search', searchQuery.value.trim());
    }
    params.append('limit', '50');

    const res = await apiFetch(`/api/admin/users?${params.toString()}`);
    if (res.success && res.data) {
      usersList.value = res.data.users || [];
      totalUsers.value = res.data.total || usersList.value.length;
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memuat daftar pengguna');
  } finally {
    isLoadingUsers.value = false;
  }
}

async function loadFlaggedQueue() {
  isLoadingQueue.value = true;
  try {
    const res = await apiFetch('/api/admin/posts/flagged');
    if (res.success && Array.isArray(res.data)) {
      flaggedPosts.value = res.data;
      if (flaggedPosts.value.length > 0) {
        selectedPost.value = flaggedPosts.value[0];
        decisionNote.value = (selectedPost.value.extra_meta?.moderation_flags as string[])?.length
          ? `Terdeteksi indikasi: ${(selectedPost.value.extra_meta?.moderation_flags as string[]).join(', ')}`
          : 'Konten mencurigakan';
      } else {
        selectedPost.value = null;
        decisionNote.value = '';
      }
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal memuat antrean moderasi');
  } finally {
    isLoadingQueue.value = false;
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
    const res = await apiFetch('/api/transactions');
    if (res.success && res.data?.items) {
      transactions.value = res.data.items;
    }
  } catch (err) {
    console.error('Gagal memuat log transaksi:', err);
  } finally {
    isLoadingTransactions.value = false;
  }
}

function selectPost(post: AdminPost) {
  selectedPost.value = post;
  decisionNote.value = (post.extra_meta?.moderation_flags as string[])?.length
    ? `Terdeteksi indikasi: ${(post.extra_meta?.moderation_flags as string[]).join(', ')}`
    : 'Konten perlu ditinjau ulang';
}

// =====================================================================
// 2. AKSI ADMIN (HAPUS POST, FLAG AKUN, BAN AKUN, UNBAN AKUN)
// =====================================================================

// Hapus postingan permanen
async function handleDeletePost(post: AdminPost) {
  if (isProcessing.value) return;

  const alasan = window.prompt(
    `Apakah Anda yakin ingin menghapus postingan ini secara permanen?\nID: ${post.id}\n\nMasukkan alasan penghapusan:`,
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
      showFeedback('danger', `✓ Postingan [${post.id.slice(0, 8)}] berhasil dihapus secara permanen.`);
      allPosts.value = allPosts.value.filter((p) => p.id !== post.id);
      flaggedPosts.value = flaggedPosts.value.filter((p) => p.id !== post.id);
      if (selectedPost.value?.id === post.id) {
        selectedPost.value = flaggedPosts.value[0] || null;
      }
      loadAuditLogs();
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal menghapus postingan');
  } finally {
    isProcessing.value = false;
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
      // Update status lokal
      allPosts.value.forEach((p) => {
        if (p.user_id === userId) p.author_status = 'suspended';
      });
      usersList.value.forEach((u) => {
        if (u.id === userId) u.status = 'suspended';
      });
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
      // Update status lokal
      allPosts.value.forEach((p) => {
        if (p.user_id === userId) p.author_status = 'banned';
      });
      usersList.value.forEach((u) => {
        if (u.id === userId) u.status = 'banned';
      });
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
      // Update status lokal
      allPosts.value.forEach((p) => {
        if (p.user_id === userId) p.author_status = 'active';
      });
      usersList.value.forEach((u) => {
        if (u.id === userId) u.status = 'active';
      });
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
  const currentId = selectedPost.value.id;

  try {
    const res = await apiFetch('/api/admin/posts/moderate', {
      method: 'POST',
      body: JSON.stringify({
        post_id: currentId,
        keputusan,
        alasan: decisionNote.value || (keputusan === 'approve' ? 'Disetujui admin' : 'Ditolak karena melanggar pedoman')
      })
    });

    if (res.success) {
      showFeedback(
        keputusan === 'approve' ? 'success' : 'danger',
        keputusan === 'approve'
          ? `✓ Kiriman ${currentId.slice(0, 8)} disetujui dan langsung tayang di linimasa.`
          : `✕ Kiriman ${currentId.slice(0, 8)} ditolak dan dicatat di log audit permanen.`
      );

      // Hapus dari antrean lokal
      flaggedPosts.value = flaggedPosts.value.filter((p) => p.id !== currentId);
      selectedPost.value = flaggedPosts.value.length > 0 ? flaggedPosts.value[0] : null;

      // Segarkan audit log & daftar posts
      loadAuditLogs();
      if (activeSection.value === 'posts') {
        loadAllPosts();
      }
    }
  } catch (err: any) {
    showFeedback('danger', err.message || 'Gagal mengeksekusi moderasi');
  } finally {
    isProcessing.value = false;
  }
}

// Filter antrean flagged lokal berdasarkan search
const filteredFlaggedPosts = computed(() => {
  return flaggedPosts.value.filter((p) => {
    const matchCategory =
      activeCategoryFilter.value === 'semua' || p.kategori === activeCategoryFilter.value;
    const matchSearch =
      !searchQuery.value ||
      p.teks_konten.toLowerCase().includes(searchQuery.value.toLowerCase()) ||
      p.id.toLowerCase().includes(searchQuery.value.toLowerCase());
    return matchCategory && matchSearch;
  });
});

function formatTime(isoStr: string) {
  if (!isoStr) return '-';
  const date = new Date(isoStr);
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' +
    date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB';
}
</script>

<template>
  <div class="flex flex-col lg:flex-row items-start gap-6 lg:gap-8 w-full max-w-full">
    <!-- Left Moderator Sidebar -->
    <aside class="w-60 shrink-0 hidden lg:flex flex-col gap-6 text-xs text-ink select-none pr-4">
      <div class="space-y-2.5">
        <div class="text-[11px] font-bold tracking-wider text-ink-muted uppercase">
          PANEL ADMINISTRATOR
        </div>
        <div class="space-y-1">
          <!-- 1. Semua Kiriman (Feed Monitor) -->
          <button
            @click="activeSection = 'posts'"
            class="w-full flex items-center justify-between px-3 py-2 rounded-sm text-left transition-colors font-semibold"
            :class="activeSection === 'posts' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted'"
          >
            <div class="flex items-center gap-2.5">
              <Layers class="w-4 h-4" />
              <span>Semua Kiriman</span>
            </div>
            <span
              v-if="totalPosts > 0"
              class="px-1.5 py-0.2 bg-surface-muted text-ink-muted text-[10px] font-bold rounded-xs border border-border"
            >
              {{ totalPosts }}
            </span>
          </button>

          <!-- 2. Antrean Moderasi (Flagged Queue) -->
          <button
            @click="activeSection = 'queue'"
            class="w-full flex items-center justify-between px-3 py-2 rounded-sm text-left transition-colors font-semibold"
            :class="activeSection === 'queue' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted'"
          >
            <div class="flex items-center gap-2.5">
              <ShieldAlert class="w-4 h-4" />
              <span>Antrean Moderasi</span>
            </div>
            <span
              v-if="flaggedPosts.length > 0"
              class="px-1.5 py-0.2 bg-amber-200 text-amber-900 text-[10px] font-bold rounded-xs"
            >
              {{ flaggedPosts.length }}
            </span>
          </button>

          <!-- 3. Kelola Pengguna (User Management) -->
          <button
            @click="activeSection = 'users'"
            class="w-full flex items-center justify-between px-3 py-2 rounded-sm text-left transition-colors font-semibold"
            :class="activeSection === 'users' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted'"
          >
            <div class="flex items-center gap-2.5">
              <Users class="w-4 h-4" />
              <span>Kelola Pengguna</span>
            </div>
            <span
              v-if="totalUsers > 0"
              class="px-1.5 py-0.2 bg-surface-muted text-ink-muted text-[10px] font-bold rounded-xs border border-border"
            >
              {{ totalUsers }}
            </span>
          </button>

          <!-- 4. Log Audit Moderasi -->
          <button
            @click="activeSection = 'logs'"
            class="w-full flex items-center gap-2.5 px-3 py-2 rounded-sm text-left transition-colors font-medium"
            :class="activeSection === 'logs' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted'"
          >
            <FileText class="w-4 h-4" />
            <span>Log Audit</span>
          </button>

          <!-- 5. Transaksi QRIS Midtrans -->
          <button
            @click="activeSection = 'transactions'"
            class="w-full flex items-center gap-2.5 px-3 py-2 rounded-sm text-left transition-colors font-medium"
            :class="activeSection === 'transactions' ? 'bg-primary-soft text-primary font-bold' : 'text-ink hover:bg-surface-muted'"
          >
            <CreditCard class="w-4 h-4" />
            <span>Transaksi QRIS</span>
          </button>
        </div>
      </div>

      <div class="border-t border-border"></div>

      <!-- Links Informasi -->
      <div class="space-y-2 text-xs text-ink-muted">
        <router-link to="/pedoman" class="block font-semibold text-ink hover:underline">
          Pedoman Komunitas ↗
        </router-link>
        <router-link to="/bantuan" class="block hover:text-ink transition-colors">
          Bantuan & FAQ
        </router-link>
        <router-link to="/privasi" class="block hover:text-ink transition-colors">
          Kebijakan Privasi
        </router-link>
      </div>

      <div class="text-[11px] text-ink-muted leading-relaxed mt-auto pt-4 border-t border-border">
        Administrator: <strong class="text-ink">{{ authStore.user?.email }}</strong><br />
        Tindakan moderasi dicatat secara permanen di basis data Supabase.
      </div>
    </aside>

    <!-- Main Content Area -->
    <div class="flex-1 min-w-0 space-y-6">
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
          @keyup.enter="
            activeSection === 'posts' ? loadAllPosts() : activeSection === 'users' ? loadUsers() : null
          "
          type="text"
          :placeholder="
            activeSection === 'users'
              ? 'Cari email pengguna... (tekan Enter)'
              : 'Cari kata kunci, ID kiriman, atau penulis... (tekan Enter)'
          "
          class="w-full pl-10 pr-4 py-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink placeholder:text-ink-muted transition-colors"
        />
      </div>

      <!-- Mobile navigation pills -->
      <div class="flex lg:hidden items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          @click="activeSection = 'posts'"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'posts' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Semua Kiriman ({{ totalPosts }})
        </button>
        <button
          @click="activeSection = 'queue'"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'queue' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Antrean ({{ flaggedPosts.length }})
        </button>
        <button
          @click="activeSection = 'users'"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'users' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Pengguna
        </button>
        <button
          @click="activeSection = 'logs'"
          class="px-3 py-1.5 rounded-sm whitespace-nowrap font-medium"
          :class="activeSection === 'logs' ? 'bg-primary text-white font-bold' : 'bg-surface border border-border text-ink'"
        >
          Log Audit
        </button>
        <button
          @click="activeSection = 'transactions'"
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
              @click="activeCategoryFilter = 'semua'"
              class="pb-1 transition-colors whitespace-nowrap"
              :class="activeCategoryFilter === 'semua' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              Semua Kategori
            </button>
            <button
              @click="activeCategoryFilter = 'menfess'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activeCategoryFilter === 'menfess' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <MessageSquare class="w-3.5 h-3.5" />
              <span>Menfess</span>
            </button>
            <button
              @click="activeCategoryFilter = 'marketplace'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activeCategoryFilter === 'marketplace' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <ShoppingBag class="w-3.5 h-3.5" />
              <span>Marketplace</span>
            </button>
            <button
              @click="activeCategoryFilter = 'lost_found'"
              class="pb-1 transition-colors whitespace-nowrap flex items-center gap-1.5"
              :class="activeCategoryFilter === 'lost_found' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
            >
              <HelpCircle class="w-3.5 h-3.5" />
              <span>Lost & Found</span>
            </button>
          </div>

          <!-- Status Filter Pills -->
          <div class="flex items-center gap-1.5 text-[11px] overflow-x-auto">
            <span class="text-ink-muted font-semibold mr-1">Status:</span>
            <button
              v-for="st in ['semua', 'approved', 'flagged', 'rejected', 'resolved']"
              :key="st"
              @click="activeStatusFilter = st as any"
              class="px-2 py-0.5 rounded-xs capitalize font-medium transition-colors border"
              :class="
                activeStatusFilter === st
                  ? 'bg-ink text-white border-ink font-bold'
                  : 'bg-surface text-ink-muted border-border hover:text-ink'
              "
            >
              {{ st === 'semua' ? 'Semua' : st }}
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
          v-else-if="allPosts.length === 0"
          class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-2"
        >
          <CheckCircle2 class="w-8 h-8 text-emerald-600 mx-auto" />
          <h3 class="font-bold text-ink text-sm">Tidak ada kiriman ditemukan</h3>
          <p>Coba sesuaikan kata kunci pencarian atau ubah filter kategori dan status.</p>
        </div>

        <!-- Posts List -->
        <div v-else class="space-y-3">
          <div
            v-for="post in allPosts"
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
                    post.status === 'resolved' ? 'bg-slate-200 text-slate-700' : ''
                  ]"
                >
                  {{ post.status }}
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
              <div class="flex items-center gap-3 text-[11px] text-ink-muted">
                <span class="font-mono">{{ formatTime(post.created_at) }}</span>
                <span class="text-border">|</span>
                <div class="flex items-center gap-1.5">
                  <span class="font-medium text-ink">{{ post.author_email || 'student@menfessinaja.ac.id' }}</span>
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
            </div>

            <!-- Card Actions Bar -->
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
              <span class="font-mono text-[10px] text-ink-muted">ID: {{ post.id }}</span>

              <div class="flex flex-wrap items-center gap-2">
                <!-- Action 1: Hapus Kiriman -->
                <button
                  @click="handleDeletePost(post)"
                  :disabled="isProcessing"
                  class="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-sm font-semibold text-[11px] flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  title="Hapus postingan ini secara permanen"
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
      <!-- SECTION 2: ANTREAN MODERASI (FLAGGED QUEUE) -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'queue'" class="space-y-4">
        <!-- Filter Tabs Kategori Antrean -->
        <div class="flex items-center gap-6 border-b border-border pb-2.5 text-xs font-medium">
          <button
            @click="activeCategoryFilter = 'semua'"
            class="pb-1 transition-colors"
            :class="activeCategoryFilter === 'semua' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Semua Antrean ({{ flaggedPosts.length }})
          </button>
          <button
            @click="activeCategoryFilter = 'menfess'"
            class="pb-1 transition-colors"
            :class="activeCategoryFilter === 'menfess' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Menfess
          </button>
          <button
            @click="activeCategoryFilter = 'marketplace'"
            class="pb-1 transition-colors"
            :class="activeCategoryFilter === 'marketplace' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Marketplace
          </button>
          <button
            @click="activeCategoryFilter = 'lost_found'"
            class="pb-1 transition-colors"
            :class="activeCategoryFilter === 'lost_found' ? 'text-ink font-bold border-b-2 border-ink' : 'text-ink-muted hover:text-ink'"
          >
            Lost & Found
          </button>
        </div>

        <!-- Loading State -->
        <div v-if="isLoadingQueue" class="p-12 text-center text-ink-muted text-xs flex flex-col items-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat antrean konten ditandai...</span>
        </div>

        <!-- Empty State Antrean -->
        <div
          v-else-if="filteredFlaggedPosts.length === 0"
          class="p-12 text-center bg-surface border border-dashed border-border rounded-sm text-xs text-ink-muted space-y-2"
        >
          <CheckCircle2 class="w-8 h-8 text-emerald-600 mx-auto" />
          <h3 class="font-bold text-ink text-sm">Semua Antrean Bersih!</h3>
          <p>Tidak ada konten yang ditahan saat ini. Seluruh postingan komunitas kampus berstatus aman.</p>
        </div>

        <!-- Table & Review Workbench Layout -->
        <div v-else class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <!-- Left: Flagged Queue Table -->
          <div class="xl:col-span-7 space-y-4">
            <div class="flex items-center justify-between text-[11px] text-ink-muted font-medium">
              <span>Menunggu · Terlama dahulu ↓</span>
              <span>Evaluasi Juan Router AI NLP</span>
            </div>

            <!-- Table Container -->
            <div class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
              <div class="grid grid-cols-12 gap-2 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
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
                  class="grid grid-cols-12 gap-2 p-3.5 hover:bg-canvas/50 transition-colors cursor-pointer items-center"
                  :class="{ 'bg-primary-soft/50 font-medium': selectedPost?.id === item.id }"
                >
                  <div class="col-span-6">
                    <div class="text-[10px] text-ink-muted leading-tight mb-0.5">
                      {{ item.id.slice(0, 8) }} / {{ item.kategori }}
                    </div>
                    <div class="font-bold text-ink text-xs line-clamp-1">
                      “{{ item.teks_konten }}”
                    </div>
                  </div>

                  <div class="col-span-3 font-medium text-xs text-badge-lostText truncate">
                    {{ (item.extra_meta?.moderation_flags as string[])?.join(', ') || 'Mencurigakan' }}
                  </div>

                  <div class="col-span-2 text-right font-bold text-xs text-badge-lostText">
                    {{ Math.round((item.ai_score || 0) * 100) }}%
                  </div>

                  <div class="col-span-1 text-right text-[11px] text-ink-muted font-mono">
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
              <span class="px-2 py-0.5 bg-badge-superchatBg text-badge-superchatText font-bold text-[10px] rounded-xs uppercase">
                Ditahan · Skor {{ Math.round((selectedPost.ai_score || 0) * 100) }}%
              </span>
            </div>

            <h2 class="font-serif text-xl sm:text-2xl text-ink font-normal leading-snug">
              Tinjau konteks, bukan cuma skor.
            </h2>

            <div class="text-[11px] text-ink-muted space-y-0.5 pb-2 border-b border-border">
              <div>Kategori: <strong>{{ selectedPost.kategori }}</strong> · {{ formatTime(selectedPost.created_at) }}</div>
              <div>User ID internal: <code class="font-mono text-[10px]">{{ selectedPost.user_id }}</code></div>
            </div>

            <!-- Redacted / Flagged Text Box -->
            <div class="p-3.5 bg-badge-lostBg/60 border border-badge-lostText/20 rounded-xs space-y-1.5">
              <div class="text-[10px] font-bold text-badge-lostText tracking-wider uppercase flex items-center justify-between">
                <span>ISI TEKS KONTEN</span>
                <span>TERDETEKSI AI</span>
              </div>
              <p class="font-serif text-xs text-ink leading-relaxed whitespace-pre-line">
                {{ selectedPost.teks_konten }}
              </p>
            </div>

            <!-- Detection Points -->
            <div class="space-y-1.5 text-xs">
              <div class="font-bold text-badge-lostText text-[11px]">
                Indikasi Pelanggaran: {{ (selectedPost.extra_meta?.moderation_flags as string[])?.join(', ') || 'Toxic / Ujaran mencurigakan' }}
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

            <!-- Decision Note Input -->
            <div>
              <label class="block text-xs font-semibold text-ink mb-1">Catatan keputusan / Alasan *</label>
              <textarea
                v-model="decisionNote"
                rows="2"
                placeholder="Tuliskan alasan persetujuan atau penolakan..."
                class="w-full p-2.5 bg-surface border border-border text-xs rounded-sm focus:outline-none focus:border-ink leading-relaxed"
              ></textarea>
            </div>

            <!-- Action Buttons: Setujui / Tolak / Flag / Ban / Hapus -->
            <div class="space-y-2 pt-1">
              <div class="flex items-center gap-2">
                <button
                  @click="handleModerate('approve')"
                  :disabled="isProcessing"
                  class="flex-1 bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-2.5 rounded-sm transition-all disabled:opacity-50 flex items-center justify-center gap-1"
                >
                  <Loader2 v-if="isProcessing" class="w-3.5 h-3.5 animate-spin" />
                  <span>Setujui</span>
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

              <!-- Extra Actions: Flag, Ban, Hapus Langsung -->
              <div class="flex items-center gap-2 pt-1">
                <button
                  @click="handleFlagUser(selectedPost.user_id, selectedPost.author_email)"
                  :disabled="isProcessing"
                  class="flex-1 bg-amber-50 border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  title="Beri Flag pada akun pengirim"
                >
                  <Flag class="w-3.5 h-3.5" />
                  <span>Beri Flag Akun</span>
                </button>
                <button
                  @click="handleBanUser(selectedPost.user_id, selectedPost.author_email)"
                  :disabled="isProcessing"
                  class="flex-1 bg-surface border border-badge-lostText text-badge-lostText hover:bg-badge-lostBg text-xs font-semibold py-1.5 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  title="Blokir Akun Pengirim"
                >
                  <UserX class="w-3.5 h-3.5" />
                  <span>Blokir Akun</span>
                </button>
                <button
                  @click="handleDeletePost(selectedPost)"
                  :disabled="isProcessing"
                  class="px-3 py-1.5 bg-red-600 text-white hover:bg-red-700 text-xs font-semibold rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  title="Hapus kiriman ini permanen"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <p class="text-[10px] text-ink-muted leading-tight">
              Menyetujui akan membuat postingan langsung tayang di linimasa. Menolak, menghapus, atau memblokir akun akan mencatat jejak audit permanen.
            </p>
          </div>
        </div>
      </div>

      <!-- ================================================================= -->
      <!-- SECTION 3: KELOLA PENGGUNA (USER MANAGEMENT) -->
      <!-- ================================================================= -->
      <div v-else-if="activeSection === 'users'" class="space-y-4">
        <!-- Filter Status Pengguna -->
        <div class="flex items-center justify-between border-b border-border pb-3">
          <div class="flex items-center gap-2 text-xs">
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

        <!-- Users Table -->
        <div v-else class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
          <div class="grid grid-cols-12 gap-2 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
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
              class="grid grid-cols-12 gap-2 p-3.5 items-center hover:bg-canvas/40 transition-colors"
            >
              <!-- Email & ID -->
              <div class="col-span-4">
                <div class="font-bold text-ink text-xs flex items-center gap-1.5">
                  <span>{{ user.email }}</span>
                  <span
                    v-if="user.role === 'admin'"
                    class="px-1.5 py-0.2 bg-primary-soft text-primary font-bold text-[9px] rounded-xs uppercase"
                  >
                    Admin
                  </span>
                </div>
                <div class="text-[10px] font-mono text-ink-muted">ID: {{ user.id.slice(0, 13) }}...</div>
              </div>

              <!-- Role -->
              <div class="col-span-2">
                <span class="capitalize text-ink font-medium">{{ user.role }}</span>
              </div>

              <!-- Status -->
              <div class="col-span-2">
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
              <div class="col-span-2 text-[11px] text-ink-muted font-mono">
                {{ formatTime(user.created_at) }}
              </div>

              <!-- Actions -->
              <div class="col-span-2 flex items-center justify-end gap-1.5">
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
        <div class="flex items-center justify-between">
          <h3 class="font-serif text-xl text-ink font-normal">Riwayat Log Audit Moderasi</h3>
          <span class="text-xs text-ink-muted">{{ auditLogs.length }} tindakan tercatat</span>
        </div>

        <div v-if="isLoadingLogs" class="p-12 text-center text-xs text-ink-muted flex items-center justify-center gap-2">
          <Loader2 class="w-5 h-5 animate-spin text-primary" />
          <span>Memuat riwayat log audit...</span>
        </div>

        <div v-else-if="auditLogs.length === 0" class="p-6 text-center text-xs text-ink-muted bg-surface border border-border rounded-sm">
          Belum ada riwayat tindakan moderasi.
        </div>

        <div v-else class="bg-surface border border-border rounded-sm divide-y divide-border text-xs">
          <div
            v-for="log in auditLogs"
            :key="log.id"
            class="p-3.5 flex items-center justify-between gap-3"
          >
            <div class="flex items-center gap-3">
              <span class="font-mono text-ink-muted text-[11px] shrink-0">
                {{ formatTime(log.created_at) }}
              </span>
              <div>
                <div class="font-semibold text-ink text-xs flex items-center gap-2">
                  <span
                    class="px-1.5 py-0.2 rounded-xs text-[10px] font-bold uppercase"
                    :class="log.keputusan === 'approve' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'"
                  >
                    {{ log.keputusan === 'approve' ? 'Disetujui' : 'Ditolak / Sanksi' }}
                  </span>
                  <span>{{ log.post_snippet ? `“${log.post_snippet}...”` : log.post_id }}</span>
                </div>
                <div class="text-[10px] text-ink-muted mt-0.5">
                  Admin: <strong>{{ log.admin_email }}</strong> · Catatan: {{ log.alasan }}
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
        <div class="flex items-center justify-between">
          <h3 class="font-serif text-xl text-ink font-normal flex items-center gap-2">
            <CreditCard class="w-5 h-5 text-primary" />
            <span>Riwayat Transaksi QRIS Midtrans</span>
          </h3>
          <span class="text-xs text-ink-muted">{{ transactions.length }} transaksi tercatat</span>
        </div>

        <div v-if="isLoadingTransactions" class="p-6 text-center text-xs text-ink-muted flex items-center justify-center gap-2">
          <Loader2 class="w-4 h-4 animate-spin text-primary" />
          <span>Memuat data transaksi...</span>
        </div>

        <div v-else-if="transactions.length === 0" class="p-6 text-center text-xs text-ink-muted bg-surface border border-border rounded-sm">
          Belum ada transaksi pembayaran QRIS yang tercatat.
        </div>

        <div v-else class="bg-surface border border-border rounded-sm overflow-hidden text-xs">
          <div class="grid grid-cols-12 gap-2 p-3 bg-canvas/60 border-b border-border font-bold text-ink-muted text-[11px] uppercase tracking-wider">
            <div class="col-span-5">ORDER ID / POST</div>
            <div class="col-span-3">NOMINAL</div>
            <div class="col-span-2">STATUS</div>
            <div class="col-span-2 text-right">WAKTU</div>
          </div>

          <div class="divide-y divide-border">
            <div
              v-for="txn in transactions"
              :key="txn.id"
              class="grid grid-cols-12 gap-2 p-3 items-center hover:bg-canvas/40 transition-colors"
            >
              <div class="col-span-5">
                <div class="font-mono font-bold text-ink text-[11px]">{{ txn.midtrans_order_id }}</div>
                <div class="text-[10px] text-ink-muted">Tautan Post: {{ txn.post_id?.slice(0, 8) }}...</div>
              </div>

              <div class="col-span-3 font-bold text-ink">
                Rp{{ Number(txn.gross_amount).toLocaleString('id-ID') }}
              </div>

              <div class="col-span-2">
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
                  {{ txn.status_pembayaran === 'settlement' ? '✓ Lunas' : txn.status_pembayaran }}
                </span>
              </div>

              <div class="col-span-2 text-right text-[11px] text-ink-muted font-mono">
                {{ formatTime(txn.created_at) }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
