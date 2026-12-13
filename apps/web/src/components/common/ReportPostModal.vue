<script setup lang="ts">
// =====================================================================
// KOMPONEN MODAL LAPORKAN KIRIMAN (ReportPostModal.vue)
// - Modal interaktif untuk melaporkan konten melanggar ke Antrean Moderasi Admin.
// - Menggunakan overlay fixed inset-0 z-50 dengan overflow-y-auto agar tetap dapat di-scroll di HP.
// =====================================================================
import { apiFetch } from '@/utils/api';
import type { ReportReasonCategory } from '@menfessin-aja/shared';
import { AlertTriangle, CheckCircle2, Flag, Loader2, X } from 'lucide-vue-next';
import { onBeforeUnmount, ref, watch } from 'vue';

const props = defineProps<{
  open: boolean;
  postId: string;
  postSnippet?: string;
  categoryLabel?: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'reported', postId: string): void;
}>();

const reasonOptions: Array<{ value: ReportReasonCategory; label: string; desc: string }> = [
  {
    value: 'doxxing',
    label: 'Doxxing / Data Pribadi',
    desc: 'Menyebarkan nama lengkap, NIM, nomor telepon, alamat kos, atau identitas pribadi tanpa izin.'
  },
  {
    value: 'ujaran_kebencian',
    label: 'Ujaran Kebencian / Kasar',
    desc: 'Kata makian kasar, perundungan (bullying), pelecehan, atau ancaman kekerasan.'
  },
  {
    value: 'penipuan_spam',
    label: 'Spam / Indikasi Penipuan',
    desc: 'Iklan mencurigakan, penipuan jual-beli, promosi berulang, atau tautan berbahaya.'
  },
  {
    value: 'konten_tidak_pantas',
    label: 'Konten Tidak Pantas / Asusila',
    desc: 'Gambar atau teks yang melanggar kesopanan dan etika lingkungan kampus.'
  },
  {
    value: 'lainnya',
    label: 'Pelanggaran Pedoman Lainnya',
    desc: 'Konten merugikan civitas kampus di luar kategori di atas.'
  }
];

const selectedReason = ref<ReportReasonCategory>('doxxing');
const detailNote = ref('');
const isSubmitting = ref(false);
const errorMsg = ref('');
const successMsg = ref('');
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;

function clearAutoCloseTimer() {
  if (autoCloseTimer) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }
}

onBeforeUnmount(() => {
  clearAutoCloseTimer();
});

watch(
  () => props.open,
  (isOpen) => {
    clearAutoCloseTimer();
    if (isOpen) {
      selectedReason.value = 'doxxing';
      detailNote.value = '';
      errorMsg.value = '';
      successMsg.value = '';
      isSubmitting.value = false;
    }
  }
);

async function submitReport() {
  const targetPostId = props.postId;
  if (!targetPostId || isSubmitting.value) return;

  isSubmitting.value = true;
  errorMsg.value = '';
  successMsg.value = '';

  try {
    const res = await apiFetch(`/api/posts/${targetPostId}/report`, {
      method: 'POST',
      body: JSON.stringify({
        alasan_kategori: selectedReason.value,
        detail: detailNote.value.trim() || undefined
      })
    });

    if (!props.open || props.postId !== targetPostId) {
      return;
    }

    if (res.success) {
      successMsg.value =
        res.message || 'Laporan berhasil dikirim! Tim moderator akan meninjau kiriman ini.';
      emit('reported', targetPostId);
      clearAutoCloseTimer();
      autoCloseTimer = setTimeout(() => {
        if (props.open && props.postId === targetPostId) {
          emit('close');
        }
      }, 1400);
    } else {
      errorMsg.value = res.error || 'Gagal mengirim laporan.';
    }
  } catch (err: any) {
    if (props.open && props.postId === targetPostId) {
      errorMsg.value = err.message || 'Gagal mengirim laporan.';
    }
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[60] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      @click.self="emit('close')"
    >
    <div class="bg-canvas border border-border w-full max-w-md p-6 rounded-sm shadow-2xl relative my-8">
      <button
        type="button"
        @click="emit('close')"
        class="absolute top-4 right-4 text-ink-muted hover:text-ink p-1 transition-colors cursor-pointer"
        title="Tutup"
      >
        <X class="w-4 h-4" />
      </button>

      <div class="mb-4">
        <div class="text-[10px] font-bold uppercase tracking-wider text-badge-lostText flex items-center gap-1">
          <Flag class="w-3 h-3" />
          <span>LAPORKAN {{ (categoryLabel || 'KIRIMAN').toUpperCase() }}</span>
        </div>
        <h2 class="font-serif text-xl text-ink font-normal mt-0.5">
          Bantu jaga ruang kampus tetap aman.
        </h2>
        <p class="text-[11px] text-ink-muted mt-1 leading-relaxed">
          Laporan Anda bersifat rahasia dan langsung masuk ke antrean peninjauan Admin Moderator.
        </p>
      </div>

      <!-- Cuplikan Kiriman -->
      <div
        v-if="postSnippet"
        class="mb-4 p-3 bg-surface border border-border rounded-xs text-xs text-ink-muted italic line-clamp-2"
      >
        “{{ postSnippet }}”
      </div>

      <!-- Status Sukses -->
      <div
        v-if="successMsg"
        class="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xs text-xs font-semibold flex items-start gap-2"
      >
        <CheckCircle2 class="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <span>{{ successMsg }}</span>
      </div>

      <!-- Form Laporan -->
      <form v-else @submit.prevent="submitReport" class="space-y-3.5 text-xs">
        <div
          v-if="errorMsg"
          class="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xs text-xs font-medium flex items-start gap-2"
        >
          <AlertTriangle class="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <span>{{ errorMsg }}</span>
        </div>

        <div class="space-y-2">
          <label class="block font-semibold text-ink">Pilih alasan pelaporan *</label>
          <label
            v-for="opt in reasonOptions"
            :key="opt.value"
            class="flex items-start gap-2.5 p-2.5 rounded-xs border cursor-pointer transition-colors select-none"
            :class="
              selectedReason === opt.value
                ? 'bg-primary-soft border-primary/50'
                : 'bg-surface border-border hover:border-ink/30'
            "
          >
            <input
              v-model="selectedReason"
              type="radio"
              name="report_reason"
              :value="opt.value"
              class="accent-primary mt-0.5 cursor-pointer"
            />
            <div class="flex-1">
              <div class="font-bold text-ink text-xs">{{ opt.label }}</div>
              <div class="text-[11px] text-ink-muted leading-snug mt-0.5">{{ opt.desc }}</div>
            </div>
          </label>
        </div>

        <div>
          <label class="block font-semibold text-ink mb-1">
            Keterangan tambahan <span class="text-ink-muted font-normal">(opsional)</span>
          </label>
          <textarea
            v-model="detailNote"
            rows="2"
            maxlength="500"
            placeholder="Contoh: Menyebut identitas mahasiswa / indikasi penipuan..."
            class="w-full p-2.5 bg-surface border border-border rounded-xs text-xs focus:outline-none focus:border-ink resize-none"
          ></textarea>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            type="button"
            @click="emit('close')"
            class="px-3.5 py-2 bg-surface border border-border text-ink hover:bg-surface-muted font-semibold rounded-xs transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            :disabled="isSubmitting"
            class="px-4 py-2 bg-red-700 hover:bg-red-800 text-white font-semibold rounded-xs transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Loader2 v-if="isSubmitting" class="w-3.5 h-3.5 animate-spin" />
            <Flag v-else class="w-3.5 h-3.5" />
            <span>{{ isSubmitting ? 'Mengirim...' : 'Kirim Laporan' }}</span>
          </button>
        </div>
      </form>
    </div>
  </div>
  </Teleport>
</template>
