// =====================================================================
// CLIENT-SIDE WEBP IMAGE COMPRESSOR (SRS 1.3.3 & NFR-001)
// Mengonversi dan mengompresi berkas foto JPEG/JPG ke format WebP < 100 KB
// Menggunakan native HTML5 Canvas / createImageBitmap (< 300 ms, tanpa dependensi berat)
// =====================================================================

export interface CompressionResult {
  dataUrl: string;
  blob: Blob;
  file: File;
  originalSizeKb: number;
  compressedSizeKb: number;
  reductionPercentage: number;
  format: 'image/webp';
  width: number;
  height: number;
  durationMs: number;
}

export interface CompressOptions {
  targetMaxKb?: number; // Target ukuran maksimal dalam KB (default: 100 KB sesuai SRS)
  maxDimension?: number; // Batas dimensi terpanjang (default: 1200 px)
  initialQuality?: number; // Kualitas kompresi awal (default: 0.82)
}

/**
 * Mengecek apakah file atau nama berkas merupakan format JPEG / JPG
 */
export function isJpegOrJpg(file: File | string): boolean {
  if (typeof file === 'string') {
    return /\.(jpe?g)$/i.test(file);
  }
  return file.type === 'image/jpeg' || /\.(jpe?g)$/i.test(file.name);
}

/**
 * Mengonversi data URL base64 menjadi objek Blob
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
  const binaryString = atob(parts[1]);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Mengonversi data URL base64 menjadi objek File dengan ekstensi .webp
 */
export function dataUrlToFile(dataUrl: string, originalFilename: string): File {
  const blob = dataUrlToBlob(dataUrl);
  const cleanName = originalFilename.replace(/\.[^/.]+$/, '');
  const webpName = `${cleanName}.webp`;
  return new File([blob], webpName, { type: 'image/webp', lastModified: Date.now() });
}

/**
 * Format ukuran KB menjadi teks yang mudah dibaca (misal "72 KB", "1.4 MB")
 */
export function formatKb(kb: number): string {
  if (kb >= 1024) {
    return `${(kb / 1024).toFixed(1)} MB`;
  }
  return `${Math.round(kb)} KB`;
}

/**
 * Mengompresi berkas gambar apa pun (terutama JPEG/JPG) menjadi format WebP < 100 KB
 * Sesuai spesifikasi SRS 1.3.3 dan NFR-001 (proses selesai dalam < 3 detik di peramban)
 *
 * @param file Berkas gambar asli (JPEG/JPG/PNG/dll.)
 * @param targetMaxKb Batas maksimal ukuran berkas dalam KB (default: 100 KB)
 * @param maxDimension Dimensi terpanjang lebar/tinggi (default: 1200 px)
 */
export async function compressImageToWebp(
  file: File,
  targetMaxKb: number = 100,
  maxDimension: number = 1200
): Promise<CompressionResult> {
  const startTime = performance.now();
  const originalSizeKb = Math.round(file.size / 1024);

  // Coba gunakan createImageBitmap jika tersedia (lebih cepat & otomatis auto-orientasi EXIF kamera HP)
  let imgWidth = 0;
  let imgHeight = 0;
  let drawSource: ImageBitmap | HTMLImageElement;

  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      drawSource = bitmap;
      imgWidth = bitmap.width;
      imgHeight = bitmap.height;
    } catch {
      // Fallback ke FileReader & HTMLImageElement jika createImageBitmap gagal
      drawSource = await loadImageElement(file);
      imgWidth = (drawSource as HTMLImageElement).naturalWidth || (drawSource as HTMLImageElement).width;
      imgHeight = (drawSource as HTMLImageElement).naturalHeight || (drawSource as HTMLImageElement).height;
    }
  } else {
    drawSource = await loadImageElement(file);
    imgWidth = (drawSource as HTMLImageElement).naturalWidth || (drawSource as HTMLImageElement).width;
    imgHeight = (drawSource as HTMLImageElement).naturalHeight || (drawSource as HTMLImageElement).height;
  }

  // 1. Skala dimensi proporsional agar tidak melebihi maxDimension
  let targetWidth = imgWidth;
  let targetHeight = imgHeight;

  if (targetWidth > maxDimension || targetHeight > maxDimension) {
    if (targetWidth > targetHeight) {
      targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
      targetWidth = maxDimension;
    } else {
      targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
      targetHeight = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Gagal menginisialisasi Canvas 2D untuk kompresi WebP');
  }

  // Latar belakang putih untuk menangani transparansi jika ada
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Gambar ke canvas
  ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);

  // 2. Iterasi kualitas adaptif agar ukuran file pasti < targetMaxKb (100 KB)
  let quality = 0.82;
  let dataUrl = canvas.toDataURL('image/webp', quality);
  let sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);

  while (sizeKb > targetMaxKb && quality > 0.25) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/webp', quality);
    sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
  }

  // 3. Jika setelah menurunkan kualitas masih > targetMaxKb, kecilkan resolusi kanvas
  if (sizeKb > targetMaxKb) {
    const scaleRatio = Math.sqrt(targetMaxKb / sizeKb) * 0.9;
    const scaledWidth = Math.max(320, Math.round(targetWidth * scaleRatio));
    const scaledHeight = Math.max(240, Math.round(targetHeight * scaleRatio));

    canvas.width = scaledWidth;
    canvas.height = scaledHeight;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, scaledWidth, scaledHeight);
    ctx.drawImage(drawSource, 0, 0, scaledWidth, scaledHeight);

    dataUrl = canvas.toDataURL('image/webp', 0.7);
    sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
    targetWidth = scaledWidth;
    targetHeight = scaledHeight;
  }

  // Bebaskan memori bitmap jika digunakan
  if ('close' in drawSource && typeof (drawSource as any).close === 'function') {
    (drawSource as ImageBitmap).close();
  }

  const blob = dataUrlToBlob(dataUrl);
  const webpFile = dataUrlToFile(dataUrl, file.name);
  const reductionPercentage = originalSizeKb > 0
    ? Math.max(0, Math.round(((originalSizeKb - sizeKb) / originalSizeKb) * 100))
    : 0;

  const durationMs = Math.round(performance.now() - startTime);

  return {
    dataUrl,
    blob,
    file: webpFile,
    originalSizeKb,
    compressedSizeKb: sizeKb,
    reductionPercentage,
    format: 'image/webp',
    width: targetWidth,
    height: targetHeight,
    durationMs
  };
}

/**
 * Helper untuk memuat gambar melalui HTMLImageElement
 */
function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar JPEG/JPG'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Gagal memproses format gambar'));
      img.onload = () => resolve(img);
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Alias fungsi khusus untuk konversi JPEG / JPG ke WebP dengan opsi terstruktur
 */
export async function convertJpegToWebp(
  file: File,
  options?: CompressOptions
): Promise<CompressionResult> {
  return compressImageToWebp(
    file,
    options?.targetMaxKb ?? 100,
    options?.maxDimension ?? 1200
  );
}

/**
 * Mengompresi hasil kanvas (misalnya dari crop 1:1) menjadi berkas WebP <= targetMaxKb
 */
export function compressCanvasToWebp(
  sourceCanvas: HTMLCanvasElement,
  originalFilename: string,
  originalSizeBytes?: number,
  targetMaxKb: number = 100
): CompressionResult {
  const startTime = performance.now();
  let targetWidth = sourceCanvas.width;
  let targetHeight = sourceCanvas.height;

  let quality = 0.85;
  let dataUrl = sourceCanvas.toDataURL('image/webp', quality);
  let sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);

  while (sizeKb > targetMaxKb && quality > 0.25) {
    quality = Math.max(0.25, quality - 0.1);
    dataUrl = sourceCanvas.toDataURL('image/webp', quality);
    sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
    if (quality <= 0.25) break;
  }

  if (sizeKb > targetMaxKb) {
    const scaleRatio = Math.sqrt(targetMaxKb / sizeKb) * 0.9;
    const scaledWidth = Math.max(320, Math.round(targetWidth * scaleRatio));
    const scaledHeight = Math.max(320, Math.round(targetHeight * scaleRatio));

    const scaledCanvas = document.createElement('canvas');
    scaledCanvas.width = scaledWidth;
    scaledCanvas.height = scaledHeight;

    const scaledCtx = scaledCanvas.getContext('2d', { alpha: false });
    if (scaledCtx) {
      scaledCtx.fillStyle = '#FFFFFF';
      scaledCtx.fillRect(0, 0, scaledWidth, scaledHeight);
      scaledCtx.drawImage(sourceCanvas, 0, 0, scaledWidth, scaledHeight);
      dataUrl = scaledCanvas.toDataURL('image/webp', 0.72);
      sizeKb = Math.round((dataUrl.length * 3) / 4 / 1024);
      targetWidth = scaledWidth;
      targetHeight = scaledHeight;
    }
  }

  const blob = dataUrlToBlob(dataUrl);
  const webpFile = dataUrlToFile(dataUrl, originalFilename);
  const originalSizeKb =
    typeof originalSizeBytes === 'number' && originalSizeBytes > 0
      ? Math.round(originalSizeBytes / 1024)
      : sizeKb;
  const reductionPercentage =
    originalSizeKb > 0
      ? Math.max(0, Math.round(((originalSizeKb - sizeKb) / originalSizeKb) * 100))
      : 0;

  return {
    dataUrl,
    blob,
    file: webpFile,
    originalSizeKb,
    compressedSizeKb: sizeKb,
    reductionPercentage,
    format: 'image/webp',
    width: targetWidth,
    height: targetHeight,
    durationMs: Math.round(performance.now() - startTime),
  };
}
