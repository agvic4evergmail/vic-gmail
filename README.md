# VIC GMAIL

Aplikasi desktop lintas platform (**macOS** & **Windows**) yang ringan untuk mengelola **100+ akun Gmail** secara bersamaan dengan sesi login permanen (anti-logout) dan tombol mode hemat **Teks Saja / Gambar & Video OFF**.

## Fitur Utama

1. **100+ Akun Gmail Anti-Logout**
   - Setiap akun memiliki partisi sesi terisolasi (`persist:gmail-<id>`). Cookie dan sesi login Google tersimpan permanen di disk sehingga tidak logout meski aplikasi ditutup atau akun ditidurkan.
2. **Tombol ON/OFF Gambar & Video (`Gambar/Video: OFF`)**
   - Memblokir gambar, video, audio, dan media eksternal di dalam isi email Gmail agar loading sangat cepat dan hemat RAM/kuota.
   - Aset login Google (`accounts.google.com`) tetap diizinkan agar login/2FA/captcha berjalan normal.
3. **Tombol ON/OFF Mode Teks Saja (`Teks Saja: ON`)**
   - Menghapus layout HTML berat, tabel newsletter, font web, dan banner dekoratif di dalam isi email sehingga hanya menampilkan tulisan bersih dan link yang bisa diklik.
4. **Hemat RAM untuk 100+ Akun (Auto-Hibernate)**
   - Secara default hanya maksimal 5 akun aktif di RAM pada saat bersamaan (bisa diatur 1–15 di Pengaturan). Akun lainnya otomatis di-hibernate agar laptop tetap ringan, tanpa logout.
5. **Import Massal & Backup**
   - Tambah 100+ akun sekaligus dengan paste daftar email (`email@gmail.com` atau `Nama | email@gmail.com | Grup`).
   - Pencarian cepat, filter grup, sematkan akun penting (Pin), serta Export/Import daftar akun ke JSON.

## Cara Menjalankan

```bash
npm install
npm start
```

## Cara Build Installer (macOS & Windows)

- **macOS (`.dmg` Apple Silicon & Intel):**
  ```bash
  npm run build:mac
  ```
- **Windows (`.exe` Installer NSIS & Portable):**
  ```bash
  npm run build:win
  ```
- **Keduanya:**
  ```bash
  npm run build:all
  ```

Hasil build akan tersimpan di folder `dist/`.
