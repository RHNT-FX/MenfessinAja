<script setup lang="ts">
// =====================================================================
// KOMPONEN PANEL DETAIL PRODUK MARKETPLACE (MarketplaceDetailPanel.vue)
// - Dipakai ganda (reusable) baik pada panel sticky kanan di desktop (lg >= 1024px)
//   maupun di dalam modal/bottom-sheet saat item diklik pada tampilan mobile ala Facebook Marketplace.
// - Menampilkan foto 1:1 (aspect-square), harga, kondisi, lokasi, tombol WhatsApp,
//   tombol 'Tandai sudah terjual' khusus pemilik, dan tombol laporkan listing.
// =====================================================================
import { ArrowRight, Clock, Flag, ImageOff, Sparkles, X } from 'lucide-vue-next';
import { computed } from 'vue';

export interface MarketplaceDetailProduct {
  id: string;
  user_id?: string;
  is_owner?: boolean;
  title: string;
  price: number;
  condition: string;
  location: string;
  status: string;
  image: string;
  description: string;
  sellerWa: string;
}

const props = defineProps<{
  product: MarketplaceDetailProduct;
  formattedPrice: string;
  isBoosted: boolean;
  boostRemaining?: string;
  isOwner: boolean;
  isReported: boolean;
  showClose?: boolean;
}>();

const emit = defineEmits<{
  (e: 'mark-sold'): void;
  (e: 'report'): void;
  (e: 'image-error'): void;
  (e: 'close'): void;
}>();

function formatWaInternational(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  return digits;
}

const whatsappHref = computed(() => {
  const waInt = formatWaInternational(props.product.sellerWa);
  if (!waInt) return '#';
  const text = `Halo, saya tertarik dengan barang '${props.product.title}' di Menfessin Aja.`;
  return `https://wa.me/${waInt}?text=${encodeURIComponent(text)}`;
});
</script>

<template>
  <div>
    <!-- Header Detail Barang + Tombol Tutup opsional untuk Modal Mobile -->
    <div class="flex items-center justify-between text-[11px] text-ink-muted mb-2.5 gap-2">
      <span class="font-bold uppercase tracking-wider text-primary">DETAIL BARANG</span>
      <div class="flex items-center gap-2">
        <span
          class="px-2 py-0.5 rounded-xs text-[10px] font-semibold"
          :class="product.status === 'Terjual' ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'"
        >
          {{ product.status }}
        </span>
        <button
          v-if="showClose"
          type="button"
          @click="emit('close')"
          class="p-1 text-ink-muted hover:text-ink rounded-xs hover:bg-surface-muted transition-colors cursor-pointer"
          title="Tutup detail"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Banner Boost Aktif (jika penjual menyematkan listing) -->
    <div
      v-if="isBoosted"
      class="mb-3 px-2.5 py-1.5 bg-primary-soft border border-primary/20 rounded-xs text-[11px] font-semibold text-primary flex items-center justify-between gap-2"
    >
      <span class="flex items-center gap-1">
        <Sparkles class="w-3.5 h-3.5" />
        Boost Listing Aktif
      </span>
      <span v-if="boostRemaining" class="flex items-center gap-1 text-[10px] text-primary/80">
        <Clock class="w-3 h-3" />
        {{ boostRemaining }}
      </span>
    </div>

    <!-- Foto Pratinjau Kotak 1:1 (aspect-square) agar proporsional di mobile & desktop -->
    <div class="w-full aspect-square max-w-[340px] mx-auto bg-surface-muted rounded-xs overflow-hidden mb-4 border border-border">
      <img
        v-if="product.image"
        :src="product.image"
        :alt="product.title"
        @error="emit('image-error')"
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

    <h2 class="font-serif text-xl text-ink font-normal mb-1 leading-snug">
      {{ product.title }}
    </h2>
    <div class="text-2xl font-bold text-ink mb-4">
      {{ formattedPrice }}
    </div>

    <!-- Info Meta Barang (Grid 2 kolom: Kondisi & Lokasi Temu) -->
    <div class="grid grid-cols-2 gap-2 text-xs border-t border-b border-border py-3 mb-4">
      <div>
        <span class="text-[10px] text-ink-muted block">Kondisi</span>
        <span class="font-medium text-ink">{{ product.condition }}</span>
      </div>
      <div>
        <span class="text-[10px] text-ink-muted block">Lokasi temu</span>
        <span class="font-medium text-ink">{{ product.location }}</span>
      </div>
    </div>

    <!-- Catatan Penjual -->
    <div class="text-xs text-ink leading-relaxed mb-5 whitespace-pre-line">
      <span class="font-bold block mb-1 text-[11px] uppercase tracking-wider text-ink-muted">Catatan Penjual</span>
      {{ product.description }}
    </div>

    <!-- Tombol Chat Langsung via WhatsApp -->
    <a
      v-if="whatsappHref !== '#'"
      :href="whatsappHref"
      target="_blank"
      rel="noopener noreferrer"
      class="w-full bg-primary hover:bg-primary-hover active:scale-[0.99] text-white text-xs font-semibold py-3 px-4 rounded-sm flex items-center justify-center gap-2 shadow-xs transition-all mb-3"
    >
      <span>Hubungi penjual via WhatsApp</span>
      <ArrowRight class="w-3.5 h-3.5" />
    </a>
    <div
      v-else
      class="w-full bg-surface-muted border border-border text-ink-muted text-xs font-semibold py-3 px-4 rounded-sm flex items-center justify-center mb-3"
    >
      Kontak WhatsApp penjual tidak tersedia
    </div>

    <!-- Info Keamanan Transaksi -->
    <div class="p-3 bg-primary-soft text-xs text-ink leading-relaxed rounded-xs mb-3">
      <span class="font-bold text-primary block mb-0.5">Sepakati langsung dengan penjual.</span>
      Pembayaran dan ambil barang diatur lewat WhatsApp. Menfessin Aja tidak menyediakan checkout atau pengiriman.
    </div>

    <!-- Aksi Bawah: Tandai Terjual (Khusus Pemilik) & Laporkan Listing -->
    <div class="flex items-center justify-between gap-2 text-xs">
      <button
        v-if="product.status !== 'Terjual' && isOwner"
        type="button"
        @click="emit('mark-sold')"
        class="text-xs text-ink-muted hover:text-ink underline cursor-pointer"
      >
        Tandai sudah terjual
      </button>
      <button
        type="button"
        @click="emit('report')"
        class="ml-auto text-xs flex items-center gap-1 transition-colors cursor-pointer"
        :class="
          isReported
            ? 'text-emerald-700 font-semibold'
            : 'text-ink-muted hover:text-red-700'
        "
      >
        <Flag class="w-3 h-3" />
        <span>{{ isReported ? 'Listing dilaporkan' : 'Laporkan listing' }}</span>
      </button>
    </div>
  </div>
</template>
