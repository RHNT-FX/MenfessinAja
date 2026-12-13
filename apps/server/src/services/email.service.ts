// =====================================================================
// EMAIL SERVICE (Resend HTTP API - OTP Verifikasi Pendaftaran)
// =====================================================================

import { ENV } from '../config/env.js';

export class EmailService {
  /**
   * Mengirimkan kode OTP 6 digit untuk verifikasi pendaftaran akun baru
   */
  static async sendRegisterOtp(toEmail: string, otpCode: string): Promise<void> {
    if (ENV.NODE_ENV === 'test') {
      return;
    }

    if (!ENV.RESEND_API_KEY) {
      if (ENV.NODE_ENV !== 'production') {
        console.info(`[EmailService DEV] Kode OTP untuk ${toEmail}: ${otpCode}`);
        return;
      }
      throw new Error('Layanan pengiriman email OTP belum dikonfigurasi pada peladen');
    }

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Kode Verifikasi Menfessin Aja</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F5EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#20211F;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F5EE;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFEFA;border:1px solid #DDD9CE;border-radius:4px;padding:32px;">
          <tr>
            <td>
              <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#284DB0;margin-bottom:6px;">
                MENFESSIN AJA · VERIFIKASI AKUN
              </div>
              <h1 style="margin:0 0 12px 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;color:#20211F;">
                Kode OTP Pendaftaranmu
              </h1>
              <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#57564F;">
                Masukkan 6 digit kode verifikasi berikut pada halaman pendaftaran <strong>Menfessin Aja</strong> untuk mengaktifkan akunmu:
              </p>
              <div style="background-color:#F0F4FF;border:1px dashed #284DB0;border-radius:4px;padding:20px;text-align:center;margin:0 0 20px 0;">
                <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#284DB0;">
                  ${otpCode}
                </span>
              </div>
              <p style="margin:0 0 16px 0;font-size:12px;line-height:1.6;color:#57564F;">
                Kode ini berlaku selama <strong>5 menit</strong>. Demi keamanan akunmu, jangan bagikan kode ini kepada siapa pun.
              </p>
              <hr style="border:none;border-top:1px solid #E5E2D9;margin:20px 0;" />
              <p style="margin:0;font-size:11px;line-height:1.5;color:#85837B;">
                Identitas emailmu dijaga 100% rahasia dan tidak pernah ditampilkan pada kiriman menfess publik.<br />
                Jika kamu tidak merasa mendaftar di Menfessin Aja, abaikan email ini.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = `Kode OTP Pendaftaran Menfessin Aja: ${otpCode}\n\nMasukkan 6 digit kode ini di halaman pendaftaran. Kode berlaku selama 5 menit dan bersifat rahasia.\n\nJika kamu tidak merasa mendaftar di Menfessin Aja, abaikan email ini.`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ENV.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: ENV.RESEND_FROM_EMAIL,
        to: [toEmail],
        subject: `${otpCode} adalah kode verifikasi Menfessin Aja`,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[EmailService] Resend API error:', res.status, errBody);
      throw new Error('Gagal mengirim email kode OTP. Pastikan alamat email aktif dan coba lagi.');
    }
  }

  /**
   * Mengirimkan kode OTP 6 digit untuk pemulihan / reset kata sandi akun
   */
  static async sendPasswordResetOtp(toEmail: string, otpCode: string): Promise<void> {
    if (ENV.NODE_ENV === 'test') {
      return;
    }

    if (!ENV.RESEND_API_KEY) {
      if (ENV.NODE_ENV !== 'production') {
        console.info(`[EmailService DEV] Kode OTP Reset Sandi untuk ${toEmail}: ${otpCode}`);
        return;
      }
      throw new Error('Layanan pengiriman email OTP belum dikonfigurasi pada peladen');
    }

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reset Kata Sandi Menfessin Aja</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F5EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#20211F;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F5EE;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFEFA;border:1px solid #DDD9CE;border-radius:4px;padding:32px;">
          <tr>
            <td>
              <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#284DB0;margin-bottom:6px;">
                MENFESSIN AJA · PEMULIHAN KATA SANDI
              </div>
              <h1 style="margin:0 0 12px 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;color:#20211F;">
                Kode OTP Reset Kata Sandi
              </h1>
              <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#57564F;">
                Kami menerima permintaan untuk mengatur ulang kata sandi akun <strong>Menfessin Aja</strong> kamu. Masukkan 6 digit kode berikut untuk membuat kata sandi baru:
              </p>
              <div style="background-color:#F0F4FF;border:1px dashed #284DB0;border-radius:4px;padding:20px;text-align:center;margin:0 0 20px 0;">
                <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#284DB0;">
                  ${otpCode}
                </span>
              </div>
              <p style="margin:0 0 16px 0;font-size:12px;line-height:1.6;color:#57564F;">
                Kode ini berlaku selama <strong>5 menit</strong> dan hanya dapat dipakai <strong>1 kali</strong>. Jangan berikan kode ini kepada siapa pun.
              </p>
              <hr style="border:none;border-top:1px solid #E5E2D9;margin:20px 0;" />
              <p style="margin:0;font-size:11px;line-height:1.5;color:#85837B;">
                Jika kamu tidak merasa meminta reset kata sandi, abaikan email ini — kata sandi akunmu tetap aman dan tidak berubah.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = `Kode OTP Reset Kata Sandi Menfessin Aja: ${otpCode}\n\nMasukkan 6 digit kode ini untuk membuat kata sandi baru. Kode berlaku selama 5 menit dan hanya dapat dipakai 1 kali.\n\nJika kamu tidak merasa meminta reset kata sandi, abaikan email ini.`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ENV.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: ENV.RESEND_FROM_EMAIL,
        to: [toEmail],
        subject: `${otpCode} adalah kode reset kata sandi Menfessin Aja`,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[EmailService] Resend Password Reset error:', res.status, errBody);
      throw new Error('Gagal mengirim email pemulihan kata sandi. Silakan coba lagi sebentar.');
    }
  }

  /**
   * Mengirimkan kode OTP 6 digit untuk verifikasi perubahan alamat email akun
   */
  static async sendEmailChangeOtp(toEmail: string, otpCode: string): Promise<void> {
    if (ENV.NODE_ENV === 'test') {
      return;
    }

    if (!ENV.RESEND_API_KEY) {
      if (ENV.NODE_ENV !== 'production') {
        console.info(`[EmailService DEV] Kode OTP Ganti Email untuk ${toEmail}: ${otpCode}`);
        return;
      }
      throw new Error('Layanan pengiriman email OTP belum dikonfigurasi pada peladen');
    }

    const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Verifikasi Perubahan Email Menfessin Aja</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F5EE;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#20211F;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F5EE;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#FFFEFA;border:1px solid #DDD9CE;border-radius:4px;padding:32px;">
          <tr>
            <td>
              <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#284DB0;margin-bottom:6px;">
                MENFESSIN AJA · VERIFIKASI GANTI EMAIL
              </div>
              <h1 style="margin:0 0 12px 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;color:#20211F;">
                Kode OTP Email Barumu
              </h1>
              <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#57564F;">
                Kami menerima permintaan untuk memindahkan akun <strong>Menfessin Aja</strong> kamu ke alamat email ini. Masukkan 6 digit kode berikut di halaman Profil:
              </p>
              <div style="background-color:#F0F4FF;border:1px dashed #284DB0;border-radius:4px;padding:20px;text-align:center;margin:0 0 20px 0;">
                <span style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#284DB0;">
                  ${otpCode}
                </span>
              </div>
              <p style="margin:0 0 16px 0;font-size:12px;line-height:1.6;color:#57564F;">
                Kode ini berlaku selama <strong>5 menit</strong> dan hanya dapat dipakai <strong>1 kali</strong>. Jangan berikan kode ini kepada siapa pun.
              </p>
              <hr style="border:none;border-top:1px solid #E5E2D9;margin:20px 0;" />
              <p style="margin:0;font-size:11px;line-height:1.5;color:#85837B;">
                Jika kamu tidak merasa mengganti alamat email akun, abaikan email ini.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const text = `Kode OTP Verifikasi Ganti Email Menfessin Aja: ${otpCode}\n\nMasukkan 6 digit kode ini di halaman Profil untuk mengonfirmasi alamat email barumu. Kode berlaku 5 menit dan hanya dapat dipakai 1 kali.`;

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ENV.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: ENV.RESEND_FROM_EMAIL,
        to: [toEmail],
        subject: `${otpCode} adalah kode verifikasi ganti email Menfessin Aja`,
        html,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[EmailService] Resend Email Change OTP error:', res.status, errBody);
      throw new Error('Gagal mengirim email verifikasi ke alamat baru. Pastikan email aktif dan coba lagi.');
    }
  }
}
