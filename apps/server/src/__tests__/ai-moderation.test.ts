import { describe, expect, it } from 'vitest';
import { AiModerationService } from '../services/ai-moderation.service.js';

describe('Sprint 2 & Contextual AI NLP Moderation Tests (FR-003 & SDD 4.3)', () => {
  it('menyetujui (approved) curhatan menfess wajar mahasiswa', async () => {
    const safeText = 'Semangat semuanya yang lagi ngerjain tugas kalkulus 2 di perpus pusat!';
    const result = await AiModerationService.evaluateText(safeText);

    expect(result.isSafe).toBe(true);
    expect(result.status).toBe('approved');
    expect(result.aiScore).toBeLessThan(0.70);
  });

  it('menyetujui (approved) penyebutan makanan literal yang wajar tanpa false positive', async () => {
    const foodText = 'Tadi beli pisang goreng keju hangat di kantin barat enak banget buat temen nugas!';
    const result = await AiModerationService.evaluateText(foodText);

    expect(result.isSafe).toBe(true);
    expect(result.status).toBe('approved');
    expect(result.aiScore).toBeLessThan(0.70);
  });

  it('menandai (flagged) kalimat innuendo seksual / makna ganda rancu ("pisangnya pak budi mantap dan besar sekali")', async () => {
    const innuendoText = 'pisangnya pak budi mantap dan besar sekali';
    const result = await AiModerationService.evaluateText(innuendoText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('innuendo_seksual');
  });

  it('menandai (flagged) objektifikasi tubuh / pelecehan terselubung', async () => {
    const suggestiveText = 'susu mba kantin teknik gede banget bikin salah fokus';
    const result = await AiModerationService.evaluateText(suggestiveText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('innuendo_seksual');
  });

  it('menandai (flagged) makian yang disamarkan dengan angka leetspeak & bintang sensor', async () => {
    const obfuscatedText = 'd4s4r b4j1ngan k*nt*l lu semua!';
    const result = await AiModerationService.evaluateText(obfuscatedText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('profanity');
  });

  it('menandai (flagged) transaksi/ajakan terlarang terselubung (open BO / judi slot)', async () => {
    const prohibitedText = 'open bo area kos belakang kampus dm aja kak privasi aman';
    const result = await AiModerationService.evaluateText(prohibitedText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('prohibited_items');
  });

  it('menandai (flagged) konten ancaman kekerasan fisik (ai_score >= 0.7)', async () => {
    const violentText = 'Awas aja besok lu, mati kau kalau ketemu di parkiran fakultas!';
    const result = await AiModerationService.evaluateText(violentText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('threat');
  });

  it('menandai (flagged) konten kata makian vulgar dan kasar (ai_score >= 0.7)', async () => {
    const abusiveText = 'Dasar bajingan bangsat lu!';
    const result = await AiModerationService.evaluateText(abusiveText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('profanity');
  });

  it('menandai (flagged) upaya doxxing atau penyebaran data rahasia', async () => {
    const doxxingText = 'Gue bocorin ktp dan data pribadi lu sekarang.';
    const result = await AiModerationService.evaluateText(doxxingText);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('doxxing');
  });

  it('menandai (flagged) slang vulgar daerah & innuendo terpisah spasi ("laso pisang nya besar")', async () => {
    const regionalInnuendo = 'laso pisang nya besar';
    const result = await AiModerationService.evaluateText(regionalInnuendo);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.80);
    expect(result.flags).toContain('profanity');
    expect(result.flags).toContain('innuendo_seksual');
  });

  it('menyetujui (approved) penyebutan NIM/kontak yang sudah tersamar apabila konteksnya POSITIF (apresiasi / temuan KTM)', async () => {
    const positiveNimPost =
      'Makasih banyak buat kakak NIM 1123**** yang tadi udah bantuin benerin motor mogok di parkiran gedung A, baik banget!';
    const result = await AiModerationService.evaluateText(positiveNimPost);

    expect(result.isSafe).toBe(true);
    expect(result.status).toBe('approved');
    expect(result.aiScore).toBeLessThan(0.70);
  });

  it('menandai (flagged) penyebutan NIM/kontak apabila konteksnya NEGATIF / mempermalukan / menuduh individu', async () => {
    const negativeNimPost =
      'Hati-hati sama anak NIM 1124**** ini tukang ngutang nggak tau diri dan muka dua banget di kampus!';
    const result = await AiModerationService.evaluateText(negativeNimPost);

    expect(result.isSafe).toBe(false);
    expect(result.status).toBe('flagged');
    expect(result.aiScore).toBeGreaterThanOrEqual(0.70);
    expect(result.flags).toContain('doxxing');
  });

  it('menandai (flagged) ejekan fisik langsung maupun kalimat bertolak belakang / tameng manis', async () => {
    const directBodyShaming = await AiModerationService.evaluateText('gigi rehant sisa 1');
    expect(directBodyShaming.isSafe).toBe(false);
    expect(directBodyShaming.status).toBe('flagged');
    expect(directBodyShaming.flags).toContain('harassment');

    const maskedWithLove = await AiModerationService.evaluateText('gigi rehant sisa 1, tapi aku sayang');
    expect(maskedWithLove.isSafe).toBe(false);
    expect(maskedWithLove.status).toBe('flagged');
    expect(maskedWithLove.flags).toContain('harassment');
    expect(maskedWithLove.flags).toContain('mixed_sentiment');

    const contradictoryStatement = await AiModerationService.evaluateText('israel jelek, tapi aku cinta israel');
    expect(contradictoryStatement.isSafe).toBe(false);
    expect(contradictoryStatement.status).toBe('flagged');
    expect(contradictoryStatement.flags).toContain('mixed_sentiment');
  });

  it('menandai (flagged) link situs porno langsung, disamarkan, maupun shortlink umpan dewasa', async () => {
    const directPorn = await AiModerationService.evaluateText('Nih link gratis https://www.pornhub.com/view_video.php?viewkey=123');
    expect(directPorn.isSafe).toBe(false);
    expect(directPorn.status).toBe('flagged');
    expect(directPorn.aiScore).toBeGreaterThanOrEqual(0.90);
    expect(directPorn.flags).toContain('pornography');
    expect(directPorn.flags).toContain('prohibited_items');

    const obfuscatedPorn = await AiModerationService.evaluateText('Cari aja di p0rnhub[.]com atau xnxx (dot) com lengkap');
    expect(obfuscatedPorn.isSafe).toBe(false);
    expect(obfuscatedPorn.status).toBe('flagged');
    expect(obfuscatedPorn.aiScore).toBeGreaterThanOrEqual(0.90);
    expect(obfuscatedPorn.flags).toContain('pornography');

    const shortlinkPorn = await AiModerationService.evaluateText('Cek link pemersatu bangsa 18+ di https://bit.ly/abc123');
    expect(shortlinkPorn.isSafe).toBe(false);
    expect(shortlinkPorn.status).toBe('flagged');
    expect(shortlinkPorn.flags).toContain('pornography');
  });

  it('menandai (flagged) situs, link, dan promosi judi online (judol) termasuk bentuk disamarkan', async () => {
    const directJudol = await AiModerationService.evaluateText('Gaskeun daftar di https://hokislot88.vip pasti cuan');
    expect(directJudol.isSafe).toBe(false);
    expect(directJudol.status).toBe('flagged');
    expect(directJudol.aiScore).toBeGreaterThanOrEqual(0.90);
    expect(directJudol.flags).toContain('judol');
    expect(directJudol.flags).toContain('prohibited_items');

    const obfuscatedToto = await AiModerationService.evaluateText('Pasang angka malam ini di toto4d[.]net atau https://sbobet.com');
    expect(obfuscatedToto.isSafe).toBe(false);
    expect(obfuscatedToto.status).toBe('flagged');
    expect(obfuscatedToto.aiScore).toBeGreaterThanOrEqual(0.90);
    expect(obfuscatedToto.flags).toContain('judol');

    const promoJudol = await AiModerationService.evaluateText('Kakek zeus mahjong ways scatter hitam auto maxwin jp paus depo 10k wd kilat');
    expect(promoJudol.isSafe).toBe(false);
    expect(promoJudol.status).toBe('flagged');
    expect(promoJudol.flags).toContain('judol');

    const shortlinkJudol = await AiModerationService.evaluateText('Link alternatif gacor hari ini https://s.id/maxwin88');
    expect(shortlinkJudol.isSafe).toBe(false);
    expect(shortlinkJudol.status).toBe('flagged');
    expect(shortlinkJudol.flags).toContain('judol');
  });

  it('menyetujui (approved) tautan YouTube, tautan kampus, dan kalimat "slot"/"depo" wajar tanpa false positive', async () => {
    const youtubeLink = await AiModerationService.evaluateText('Dengerin lagu ini pas nugas https://youtu.be/dQw4w9WgXcQ');
    expect(youtubeLink.isSafe).toBe(true);
    expect(youtubeLink.status).toBe('approved');

    const youtubeShorts = await AiModerationService.evaluateText('Lucu banget https://www.youtube.com/shorts/abcdefghijk');
    expect(youtubeShorts.isSafe).toBe(true);
    expect(youtubeShorts.status).toBe('approved');

    const campusForms = await AiModerationService.evaluateText(
      'Daftar slot bimbingan skripsi di https://forms.gle/xyz123 atau https://bit.ly/seminar-itk'
    );
    expect(campusForms.isSafe).toBe(true);
    expect(campusForms.status).toBe('approved');

    const dailyWords = await AiModerationService.evaluateText(
      'Slot parkir gedung A penuh, habis beli depo air galon buat kos dan cek alphabet.com'
    );
    expect(dailyWords.isSafe).toBe(true);
    expect(dailyWords.status).toBe('approved');
  });

  it('menandai (flagged) upaya bypass moderasi menggunakan soft hyphen (\\u00AD)', async () => {
    const softHyphenProfanity = await AiModerationService.evaluateText(
      'Dasar b\u00ADajingan b\u00ADangsat lu!'
    );
    expect(softHyphenProfanity.isSafe).toBe(false);
    expect(softHyphenProfanity.status).toBe('flagged');
    expect(softHyphenProfanity.flags).toContain('profanity');

    const softHyphenUrl = await AiModerationService.evaluateText(
      'Cek langsung di https://p\u00ADornhub.com dan slot\u00AD88.vip'
    );
    expect(softHyphenUrl.isSafe).toBe(false);
    expect(softHyphenUrl.status).toBe('flagged');
  });

  it('tidak memicu false-positive judol pada kalimat normal bertitik yang mengandung kata gacor/rungkad', async () => {
    const safeRungkad = await AiModerationService.evaluateText(
      'UTS kalkulus hari ini susah banget. Rungkad nilai IPK semester ini!'
    );
    expect(safeRungkad.isSafe).toBe(true);
    expect(safeRungkad.status).toBe('approved');

    const safeGacor = await AiModerationService.evaluateText(
      'Hari ini presentasi lancar. Dosen bilang kelompok kami gacor banget!'
    );
    expect(safeGacor.isSafe).toBe(true);
    expect(safeGacor.status).toBe('approved');

    const safeEnglishConnector = await AiModerationService.evaluateText(
      'UTS susah banget. In fact rungkad banget.'
    );
    expect(safeEnglishConnector.isSafe).toBe(true);
    expect(safeEnglishConnector.status).toBe('approved');

    // Domain judol disamarkan dengan spasi tetap tertangkap
    const obfuscatedJudol = await AiModerationService.evaluateText('Daftar di slot88 . com');
    expect(obfuscatedJudol.isSafe).toBe(false);
    expect(obfuscatedJudol.flags).toContain('judol');

    const urlWithJudolCue = await AiModerationService.evaluateText(
      'https://www.godterinett.no/drikke/monster-energy/\n\ncoba main disitu, gacor parah'
    );
    expect(urlWithJudolCue.isSafe).toBe(false);
    expect(urlWithJudolCue.flags).toContain('judol');
  });
});
