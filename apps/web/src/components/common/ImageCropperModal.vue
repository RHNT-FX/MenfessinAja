<script setup lang="ts">
// =====================================================================
// KOMPONEN MODAL CROP FOTO 1:1 (ImageCropperModal.vue)
// - Dirender di luar hierarchy DOM via <Teleport to="body"> (z-[70]) agar tidak terpotong modal lain.
// - Memungkinkan pengguna menggeser (Pointer Events), zoom (1x-3x), & memutar foto di kotak aspect-square,
//   lalu mengekspor hasilnya via HTML5 Canvas ke WebP (< 100 KB).
// =====================================================================
import { compressCanvasToWebp, type CompressionResult } from '@/utils/imageCompressor';
import {
  Check,
  Crop,
  Loader2,
  Move,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-vue-next';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    file: File | null;
    outputSize?: number;
    targetMaxKb?: number;
  }>(),
  {
    outputSize: 800,
    targetMaxKb: 100,
  }
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'cropped', result: CompressionResult): void;
}>();

const viewportRef = ref<HTMLElement | null>(null);
const imageElRef = ref<HTMLImageElement | null>(null);

const objectUrl = ref('');
const natW = ref(0);
const natH = ref(0);
const viewportSize = ref(300);

const zoom = ref(1);
const rotation = ref<0 | 90 | 180 | 270>(0);
const offsetX = ref(0);
const offsetY = ref(0);
const isExporting = ref(false);
const loadError = ref('');

// Pointer drag state
const isDragging = ref(false);
let activePointerId: number | null = null;
let dragStartX = 0;
let dragStartY = 0;
let dragOriginOffsetX = 0;
let dragOriginOffsetY = 0;
let resizeObserver: ResizeObserver | null = null;

function revokeCurrentUrl() {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value);
    objectUrl.value = '';
  }
}

function measureViewport() {
  if (viewportRef.value) {
    const rect = viewportRef.value.getBoundingClientRect();
    if (rect.width > 0) {
      viewportSize.value = rect.width;
    }
  }
}

function attachResizeObserver() {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  if (viewportRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      measureViewport();
      clampOffsets();
    });
    resizeObserver.observe(viewportRef.value);
  }
}

const effectiveDims = computed(() => {
  const isRotated = rotation.value === 90 || rotation.value === 270;
  return {
    w: isRotated ? natH.value : natW.value,
    h: isRotated ? natW.value : natH.value,
  };
});

const baseScale = computed(() => {
  const { w, h } = effectiveDims.value;
  if (!w || !h || !viewportSize.value) return 1;
  return Math.max(viewportSize.value / w, viewportSize.value / h);
});

const totalScale = computed(() => baseScale.value * zoom.value);

const maxOffsets = computed(() => {
  const { w, h } = effectiveDims.value;
  if (!w || !h) return { x: 0, y: 0 };
  const renderedW = w * totalScale.value;
  const renderedH = h * totalScale.value;
  return {
    x: Math.max(0, (renderedW - viewportSize.value) / 2),
    y: Math.max(0, (renderedH - viewportSize.value) / 2),
  };
});

function clampOffsets() {
  const max = maxOffsets.value;
  offsetX.value = Math.min(max.x, Math.max(-max.x, offsetX.value));
  offsetY.value = Math.min(max.y, Math.max(-max.y, offsetY.value));
}

const imageStyle = computed(() => {
  if (!natW.value || !natH.value) return {};
  return {
    width: `${natW.value}px`,
    height: `${natH.value}px`,
    maxWidth: 'none',
    maxHeight: 'none',
    transform: `translate3d(${offsetX.value}px, ${offsetY.value}px, 0) scale(${totalScale.value}) rotate(${rotation.value}deg)`,
    transformOrigin: 'center center',
    pointerEvents: 'none' as const,
  };
});

function resetTransform() {
  zoom.value = 1;
  rotation.value = 0;
  offsetX.value = 0;
  offsetY.value = 0;
}

watch(
  () => [props.open, props.file] as const,
  async ([isOpen, file]) => {
    if (!isOpen || !file) {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      isDragging.value = false;
      activePointerId = null;
      revokeCurrentUrl();
      return;
    }
    loadError.value = '';
    natW.value = 0;
    natH.value = 0;
    resetTransform();
    revokeCurrentUrl();
    objectUrl.value = URL.createObjectURL(file);

    await nextTick();
    measureViewport();
    attachResizeObserver();
  },
  { immediate: true }
);

watch(zoom, () => {
  clampOffsets();
});

onBeforeUnmount(() => {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
  revokeCurrentUrl();
});

function handleImageLoad(e: Event) {
  const img = e.target as HTMLImageElement;
  natW.value = img.naturalWidth || img.width;
  natH.value = img.naturalHeight || img.height;
  measureViewport();
  clampOffsets();
}

function handleImageError() {
  loadError.value = 'Gagal memuat gambar yang dipilih. Coba pilih file lain.';
}

function handlePointerDown(e: PointerEvent) {
  if (!natW.value || !viewportRef.value) return;
  isDragging.value = true;
  activePointerId = e.pointerId;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  dragOriginOffsetX = offsetX.value;
  dragOriginOffsetY = offsetY.value;
  try {
    viewportRef.value.setPointerCapture(e.pointerId);
  } catch {
    // Abaikan jika browser tidak mendukung pointer capture
  }
}

function handlePointerMove(e: PointerEvent) {
  if (!isDragging.value || activePointerId !== e.pointerId) return;
  offsetX.value = dragOriginOffsetX + (e.clientX - dragStartX);
  offsetY.value = dragOriginOffsetY + (e.clientY - dragStartY);
  clampOffsets();
}

function handlePointerUp(e: PointerEvent) {
  if (activePointerId === e.pointerId) {
    isDragging.value = false;
    activePointerId = null;
    try {
      viewportRef.value?.releasePointerCapture(e.pointerId);
    } catch {
      // Abaikan
    }
  }
}

function handleWheel(e: WheelEvent) {
  const delta = e.deltaY < 0 ? 0.12 : -0.12;
  zoom.value = Math.min(3, Math.max(1, Number((zoom.value + delta).toFixed(2))));
}

function stepZoom(delta: number) {
  zoom.value = Math.min(3, Math.max(1, Number((zoom.value + delta).toFixed(2))));
}

function rotateClockwise() {
  rotation.value = ((rotation.value + 90) % 360) as 0 | 90 | 180 | 270;
  nextTick(() => clampOffsets());
}

function applyCrop() {
  if (!props.file || !imageElRef.value || !natW.value || !natH.value || isExporting.value) {
    return;
  }
  isExporting.value = true;
  try {
    measureViewport();
    const outSize = props.outputSize;
    const canvas = document.createElement('canvas');
    canvas.width = outSize;
    canvas.height = outSize;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Gagal menginisialisasi kanvas crop 2D');
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outSize, outSize);

    const ratio = outSize / (viewportSize.value || 300);
    ctx.save();
    ctx.translate(
      outSize / 2 + offsetX.value * ratio,
      outSize / 2 + offsetY.value * ratio
    );
    ctx.scale(totalScale.value * ratio, totalScale.value * ratio);
    ctx.rotate((rotation.value * Math.PI) / 180);
    ctx.drawImage(imageElRef.value, -natW.value / 2, -natH.value / 2, natW.value, natH.value);
    ctx.restore();

    const result = compressCanvasToWebp(
      canvas,
      props.file.name,
      props.file.size,
      props.targetMaxKb
    );
    emit('cropped', result);
  } catch (err: any) {
    loadError.value = err?.message || 'Gagal memproses hasil crop foto';
  } finally {
    isExporting.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-[70] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      @click.self="emit('close')"
    >
      <div
        class="bg-surface border border-border rounded-sm shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden"
      >
        <!-- Header Tetap -->
        <div class="flex items-center justify-between px-5 py-3.5 border-b border-border shrink-0">
          <div class="flex items-center gap-2">
            <Crop class="w-4 h-4 text-primary" />
            <h3 class="font-serif text-lg text-ink font-normal">Crop Foto 1:1</h3>
          </div>
          <button
            type="button"
            @click="emit('close')"
            class="p-1 text-ink-muted hover:text-ink transition-colors cursor-pointer"
            title="Tutup"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <!-- Body -->
        <div class="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          <div
            v-if="loadError"
            class="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xs text-[11px]"
          >
            {{ loadError }}
          </div>

          <!-- Area Viewport 1:1 -->
          <div class="space-y-2">
            <div
              ref="viewportRef"
              @pointerdown="handlePointerDown"
              @pointermove="handlePointerMove"
              @pointerup="handlePointerUp"
              @pointercancel="handlePointerUp"
              @wheel.prevent="handleWheel"
              class="relative w-full max-w-[320px] mx-auto aspect-square bg-neutral-900 rounded-sm overflow-hidden flex items-center justify-center touch-none select-none cursor-grab active:cursor-grabbing border-2 border-primary/80 shadow-inner"
            >
              <img
                v-if="objectUrl"
                ref="imageElRef"
                :src="objectUrl"
                alt="Pratinjau crop foto"
                :style="imageStyle"
                @load="handleImageLoad"
                @error="handleImageError"
                draggable="false"
              />

              <!-- Overlay Grid 3x3 & Corner Guides -->
              <div class="absolute inset-0 pointer-events-none">
                <div class="absolute inset-y-0 left-1/3 w-px bg-white/25"></div>
                <div class="absolute inset-y-0 left-2/3 w-px bg-white/25"></div>
                <div class="absolute inset-x-0 top-1/3 h-px bg-white/25"></div>
                <div class="absolute inset-x-0 top-2/3 h-px bg-white/25"></div>

                <!-- Sudut Frame -->
                <div class="absolute top-1.5 left-1.5 w-3.5 h-3.5 border-t-2 border-l-2 border-white/90"></div>
                <div class="absolute top-1.5 right-1.5 w-3.5 h-3.5 border-t-2 border-r-2 border-white/90"></div>
                <div class="absolute bottom-1.5 left-1.5 w-3.5 h-3.5 border-b-2 border-l-2 border-white/90"></div>
                <div class="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 border-b-2 border-r-2 border-white/90"></div>
              </div>

              <!-- Badge Rasio -->
              <span
                class="absolute top-2 left-2 px-1.5 py-0.5 bg-black/65 text-white text-[10px] font-bold rounded-xs pointer-events-none"
              >
                1:1 Kotak
              </span>

              <!-- Loader saat gambar belum siap -->
              <div
                v-if="!natW && !loadError"
                class="absolute inset-0 flex items-center justify-center bg-neutral-900/60"
              >
                <Loader2 class="w-5 h-5 animate-spin text-white" />
              </div>
            </div>

            <p class="text-[11px] text-ink-muted text-center flex items-center justify-center gap-1">
              <Move class="w-3 h-3" />
              <span>Geser foto &amp; atur zoom agar objek pas di kotak 1:1</span>
            </p>
          </div>

          <!-- Kontrol Zoom & Rotasi -->
          <div class="p-3 bg-canvas border border-border rounded-sm space-y-2.5">
            <div class="flex items-center gap-2">
              <button
                type="button"
                @click="stepZoom(-0.15)"
                :disabled="zoom <= 1"
                class="p-1.5 bg-surface border border-border rounded-xs hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                title="Perkecil"
              >
                <ZoomOut class="w-3.5 h-3.5 text-ink" />
              </button>

              <input
                v-model.number="zoom"
                type="range"
                min="1"
                max="3"
                step="0.02"
                class="flex-1 accent-primary cursor-pointer"
              />

              <button
                type="button"
                @click="stepZoom(0.15)"
                :disabled="zoom >= 3"
                class="p-1.5 bg-surface border border-border rounded-xs hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                title="Perbesar"
              >
                <ZoomIn class="w-3.5 h-3.5 text-ink" />
              </button>

              <span class="font-mono text-[11px] font-bold text-ink w-11 text-right">
                {{ Math.round(zoom * 100) }}%
              </span>
            </div>

            <div class="flex items-center justify-between gap-2 pt-1 border-t border-border">
              <button
                type="button"
                @click="rotateClockwise"
                class="px-2.5 py-1.5 bg-surface border border-border hover:bg-surface-muted text-ink font-semibold text-[11px] rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCw class="w-3.5 h-3.5" />
                <span>Putar 90°</span>
              </button>

              <button
                type="button"
                @click="resetTransform"
                class="px-2.5 py-1.5 bg-surface border border-border hover:bg-surface-muted text-ink-muted hover:text-ink font-semibold text-[11px] rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw class="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Footer Tombol Aksi -->
        <div class="flex items-center gap-2 px-5 py-3.5 border-t border-border bg-canvas/40 shrink-0">
          <button
            type="button"
            @click="emit('close')"
            class="px-4 py-2 border border-border bg-surface hover:bg-surface-muted text-ink text-xs font-semibold rounded-sm transition-colors cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            @click="applyCrop"
            :disabled="!natW || isExporting"
            class="flex-1 bg-primary hover:bg-primary-hover text-white text-xs font-semibold py-2 px-4 rounded-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Loader2 v-if="isExporting" class="w-3.5 h-3.5 animate-spin" />
            <Check v-else class="w-3.5 h-3.5" />
            <span>{{ isExporting ? 'Memproses WebP...' : 'Gunakan Foto 1:1' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
