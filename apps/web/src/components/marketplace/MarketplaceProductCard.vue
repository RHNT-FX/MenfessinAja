<script setup lang="ts">
// =====================================================================
// KOMPONEN KARTU PRODUK MARKETPLACE (MarketplaceProductCard.vue)
// - Menampilkan item katalog jual-beli kampus dalam grid MarketplaceView.
// - Menerima data dinamis via defineProps dan mengirim interaksi klik/error via defineEmits.
// - Menggunakan container foto kotak rasio 1:1 (aspect-square) agar tampilan seragam.
// =====================================================================
import { ImageOff, Sparkles } from 'lucide-vue-next';

export interface MarketplaceCardProduct {
  id: string;
  title: string;
  shortTitle: string;
  price: number;
  condition: string;
  negotiable?: string;
  location: string;
  status: string;
  image: string;
}

defineProps<{
  product: MarketplaceCardProduct;
  isSelected: boolean;
  isBoosted: boolean;
  boostRemaining?: string;
  formattedPrice: string;
}>();

const emit = defineEmits<{
  (e: 'select'): void;
  (e: 'image-error'): void;
}>();
</script>

<template>
  <!-- Kartu produk ala Facebook Marketplace: grid 2 kolom di mobile, border 1px #CDCAC1 -->
  <div
    @click="emit('select')"
    class="bg-surface border p-2 sm:p-3 rounded-sm cursor-pointer transition-all hover:border-ink/40 group flex flex-col justify-between"
    :class="[
      isSelected ? 'border-primary ring-1 ring-primary' : 'border-border',
      isBoosted ? 'bg-primary-soft/30' : ''
    ]"
  >
    <div>
      <!-- Container Foto Produk 1:1 (aspect-square): menjaga rasio kotak di semua ukuran layar -->
      <div class="w-full aspect-square bg-surface-muted rounded-xs overflow-hidden mb-2 sm:mb-3 relative border border-border/60">
        <!-- Foto produk menggunakan object-cover + animasi hover scale-105 -->
        <img
          v-if="product.image"
          :src="product.image"
          :alt="product.title"
          @error="emit('image-error')"
          class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />
        <!-- Fallback placeholder jika penjual tidak mengunggah foto -->
        <div
          v-else
          class="w-full h-full flex flex-col items-center justify-center bg-[#E8E6DF] text-ink-muted select-none"
        >
          <ImageOff class="w-6 h-6 sm:w-7 sm:h-7 opacity-55 mb-1 sm:mb-1.5" />
          <span class="text-[9px] sm:text-[10px] font-bold tracking-widest uppercase opacity-75">NO IMAGE</span>
          <span class="text-[8px] sm:text-[9px] opacity-60">Tidak ada foto</span>
        </div>

        <!-- Badge Boosted (tampil hanya selama masa sewa boost aktif) -->
        <span
          v-if="isBoosted"
          class="absolute top-1.5 left-1.5 sm:top-2 sm:left-2 px-1.5 py-0.5 bg-primary text-white text-[8px] sm:text-[9px] font-bold uppercase rounded-xs tracking-wider flex items-center gap-1 shadow-xs"
        >
          <Sparkles class="w-2.5 h-2.5" />
          <span>BOOSTED{{ boostRemaining ? ` · ${boostRemaining}` : '' }}</span>
        </span>

        <!-- Badge Status Barang (Tersedia / Terjual) dengan efek blur kaca -->
        <span
          class="absolute bottom-1.5 right-1.5 sm:bottom-2 sm:right-2 px-1.5 py-0.5 text-[9px] sm:text-[10px] font-semibold rounded-xs backdrop-blur-md"
          :class="product.status === 'Terjual' ? 'bg-ink/80 text-white' : 'bg-surface/90 text-ink border border-border'"
        >
          {{ product.status }}
        </span>
      </div>

      <!-- Baris Harga & Kondisi (Baru / Bekas) -->
      <div class="flex items-baseline justify-between gap-1.5 mb-0.5 sm:mb-1">
        <span class="font-bold text-ink text-xs sm:text-base truncate">
          {{ formattedPrice }}
        </span>
        <span class="text-[9px] sm:text-[10px] text-ink-muted shrink-0">
          {{ product.condition }}
        </span>
      </div>

      <!-- Judul Barang (dibatasi 1 baris dengan line-clamp-1) -->
      <h3 class="text-[11px] sm:text-xs font-semibold text-ink group-hover:text-primary transition-colors line-clamp-1 mb-0.5 sm:mb-1">
        {{ product.shortTitle }}
      </h3>

      <!-- Lokasi Temu & Info Nego -->
      <div class="text-[10px] sm:text-[11px] text-ink-muted flex items-center justify-between gap-1">
        <span class="truncate">{{ product.location }}</span>
        <span class="hidden sm:inline shrink-0">{{ product.negotiable }}</span>
      </div>
    </div>
  </div>
</template>
