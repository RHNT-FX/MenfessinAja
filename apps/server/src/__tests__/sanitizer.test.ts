import { describe, expect, it } from 'vitest';
import { maskNim, maskPhone, sanitizeContent } from '../utils/sanitizer.js';

describe('Sprint 2: Context-Aware ITK NIM & Phone Sanitizer Tests (NFR-002)', () => {
  describe('Mode Partial (Konteks Positif / Wajar)', () => {
    it('menyamarkan parsial NIM 8 digit ITK ekor < 100 (11241059 -> 11****59) dengan menyensor angkatan & 2 digit setelahnya', () => {
      const input = 'Makasih banyak kak NIM 11241059 udah bantuin tadi!';
      const result = maskNim(input, 'partial');
      expect(result.text).toBe('Makasih banyak kak NIM 11****59 udah bantuin tadi!');
      expect(result.count).toBe(1);
    });

    it('menyamarkan parsial NIM akhiran >= 100 (11241105 -> 11***105, 11241100 -> 11***100, 112411077 -> 11****077)', () => {
      const input = 'Apresiasi buat 11241105, 11241100, 112411077 dan 11241077 yang juara lomba!';
      const result = maskNim(input, 'partial');
      expect(result.text).toBe('Apresiasi buat 11***105, 11***100, 11****077 dan 11****77 yang juara lomba!');
      expect(result.count).toBe(4);
    });

    it('membiarkan singkatan NIM ITK (misal 1159 / 1077 / 11077) tetap utuh pada konteks pujian positif', () => {
      const input = 'Buat kak 1159 dan anak 11077 keren banget presentasinya tadi!';
      const result = sanitizeContent(input, { mode: 'partial', extraNims: ['1159', '11077'] });
      expect(result.sanitizedText).toBe(input);
      expect(result.nimMaskedCount).toBe(0);
    });

    it('tidak menyamarkan nominal harga uang, tahun, kode pos, atau ID game mabar', () => {
      const input = 'Sewa kontrakan tahun 2026 Rp 11240000 per tahun, kode pos 11240, ID ML 11241059.';
      const result = sanitizeContent(input, { mode: 'partial' });
      expect(result.sanitizedText).toBe(input);
      expect(result.nimMaskedCount).toBe(0);
      expect(result.phoneMaskedCount).toBe(0);
    });

    it('menyamarkan nomor HP secara parsial (0812****90) dan tidak terpotong sebagai NIM (081211241059)', () => {
      const input = 'Hubungi WA 081211241059 atau +62 852-1234-5678 ya.';
      const result = sanitizeContent(input, { mode: 'partial' });
      expect(result.sanitizedText).toBe('Hubungi WA 0812****59 atau 0852****78 ya.');
      expect(result.phoneMaskedCount).toBe(2);
      expect(result.nimMaskedCount).toBe(0);
    });
  });

  describe('Mode Full (Konteks Negatif / Iseng / Flagged)', () => {
    it('menyensor penuh semua digit NIM lengkap (8-9 digit), singkatan ITK (1159/11077), dan Nomor HP saat negatif', () => {
      const input = 'Hati-hati sama si 1159 dan 112411077 tukang hutang, spam aja WA nya 0812-3456-7890!';
      const result = sanitizeContent(input, { mode: 'full', extraNims: ['1159'] });
      expect(result.sanitizedText).toBe(
        'Hati-hati sama si **** dan ********* tukang hutang, spam aja WA nya ************!'
      );
      expect(result.phoneMaskedCount).toBe(1);
      expect(result.nimMaskedCount).toBeGreaterThanOrEqual(2);
    });

    it('maskPhone mode full menyensor seluruh digit nomor telepon', () => {
      const res = maskPhone('Spam nomor ini +6281234567890', 'full');
      expect(res.text).toBe('Spam nomor ini ************');
      expect(res.count).toBe(1);
    });

    it('menutup celah bypass word boundary, karakter zero-width, dan nomor HP 14 digit', () => {
      const boundaryNim = sanitizeContent('Mau pinjam 11241059 catatannya dulu ya', { mode: 'partial' });
      expect(boundaryNim.sanitizedText).toBe('Mau pinjam 11****59 catatannya dulu ya');
      expect(boundaryNim.nimMaskedCount).toBe(1);

      const zeroWidthBypass = sanitizeContent('Kontak 0812\u200B34567890 dan NIM 1124\u200B1059', {
        mode: 'partial',
      });
      expect(zeroWidthBypass.sanitizedText).toBe('Kontak 0812****90 dan NIM 11****59');
      expect(zeroWidthBypass.phoneMaskedCount).toBe(1);
      expect(zeroWidthBypass.nimMaskedCount).toBe(1);

      const longPhone = maskPhone('WA panjang 08123456789012 aktif', 'partial');
      expect(longPhone.text).toBe('WA panjang 0812****12 aktif');
      expect(longPhone.count).toBe(1);
    });
  });
});
