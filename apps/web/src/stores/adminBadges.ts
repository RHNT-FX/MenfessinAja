import { defineStore } from 'pinia';
import { ref } from 'vue';
import { apiFetch } from '@/utils/api';

// =====================================================================
// STORE BADGE COUNTER PANEL ADMINISTRATOR (adminBadges.ts)
// - Menyimpan jumlah badge sidebar Admin (kiriman, antrean, pengguna, QRIS)
//   agar tetap konsisten dan sinkron ketika Admin berpindah antar halaman.
// =====================================================================
export const useAdminBadgesStore = defineStore('adminBadges', () => {
  const posts = ref(0);
  const flagged = ref(0);
  const users = ref(0);
  const transactions = ref(0);
  const loaded = ref(false);
  const isLoading = ref(false);

  function setCounts(partial: Partial<{ posts: number; flagged: number; users: number; transactions: number }>) {
    if (partial.posts !== undefined) posts.value = partial.posts;
    if (partial.flagged !== undefined) flagged.value = partial.flagged;
    if (partial.users !== undefined) users.value = partial.users;
    if (partial.transactions !== undefined) transactions.value = partial.transactions;
    loaded.value = true;
  }

  async function ensureLoaded() {
    if (loaded.value || isLoading.value) return;
    isLoading.value = true;
    try {
      const [postsRes, flaggedRes, usersRes, txnRes] = await Promise.allSettled([
        apiFetch('/api/admin/posts?kategori=all&status=all&limit=1'),
        apiFetch('/api/admin/posts/flagged'),
        apiFetch('/api/admin/users?status=all&limit=1'),
        apiFetch('/api/transactions?limit=1')
      ]);

      let anySuccess = false;
      if (postsRes.status === 'fulfilled' && postsRes.value?.success && postsRes.value.data) {
        posts.value = Number(postsRes.value.data.total ?? postsRes.value.data.posts?.length ?? 0);
        anySuccess = true;
      }
      if (flaggedRes.status === 'fulfilled' && flaggedRes.value?.success && Array.isArray(flaggedRes.value.data)) {
        flagged.value = flaggedRes.value.data.length;
        anySuccess = true;
      }
      if (usersRes.status === 'fulfilled' && usersRes.value?.success && usersRes.value.data) {
        users.value = Number(usersRes.value.data.total ?? usersRes.value.data.users?.length ?? 0);
        anySuccess = true;
      }
      if (txnRes.status === 'fulfilled' && txnRes.value?.success && txnRes.value.data) {
        transactions.value = Number(
          txnRes.value.data.total ?? (Array.isArray(txnRes.value.data.items) ? txnRes.value.data.items.length : 0)
        );
        anySuccess = true;
      }
      if (anySuccess) {
        loaded.value = true;
      }
    } catch {
      // Abaikan error agar navigasi sidebar tetap berjalan mulus
    } finally {
      isLoading.value = false;
    }
  }

  function reset() {
    posts.value = 0;
    flagged.value = 0;
    users.value = 0;
    transactions.value = 0;
    loaded.value = false;
    isLoading.value = false;
  }

  return {
    posts,
    flagged,
    users,
    transactions,
    loaded,
    isLoading,
    setCounts,
    ensureLoaded,
    reset
  };
});
