// =====================================================================
// KONFIGURASI DESIGN SYSTEM TAILWIND CSS (tailwind.config.js)
// - Mendefinisikan palet warna editorial ("warm parchment"), tipografi, & token tema.
// - Ukuran border default menggunakan 'border' = 1px solid #CDCAC1, aksen aktif 2px (#20211F),
//   dan highlight kiri (kutipan) 4px (#284DB0). Border radius utama 'rounded-sm' (2px).
// =====================================================================
/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#F5F2EA',      // Warna latar belakang utama kertas krem hangat
        surface: {
          DEFAULT: '#FFFEFA',  // Warna permukaan kartu (card) & kolom input
          muted: '#EAE6DC',    // Warna latar belakang sekunder / hover tombol
        },
        ink: {
          DEFAULT: '#20211F',  // Warna teks utama (dark charcoal kontras tinggi)
          muted: '#706F68',    // Warna teks keterangan / subjudul
          light: '#9E9B92',    // Warna teks placeholder & garis scrollbar hover
        },
        border: {
          DEFAULT: '#CDCAC1',  // Garis border standar 1px untuk kartu, navbar, footer
          light: '#EAE6DC',
          dark: '#20211F',
        },
        primary: {
          DEFAULT: '#284DB0',  // Warna aksen utama Royal Blue (tombol aksi & link aktif)
          hover: '#1E3F96',
          soft: '#E9EDF6',     // Warna latar highlight menu aktif & kotak Superchat
          dark: '#172F6E',
        },
        badge: {
          superchatBg: '#F3EBD6',
          superchatText: '#865F20',
          foundBg: '#EAF0E7',
          foundText: '#41634B',
          lostBg: '#F5E6DF',
          lostText: '#A43C2C',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'], // Font UI, form, & tombol
        serif: ['Lora', 'Georgia', 'serif'],                         // Font judul editorial & kutipan
      }
    },
  },
  plugins: [],
}
