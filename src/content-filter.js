/**
 * Content Filter & Lightweight Mode for VIC GMAIL
 *
 * 1) blockMedia (Gambar & Video OFF):
 *    - Memblokir gambar, video, audio, dan media eksternal di dalam email Gmail
 *      agar loading super cepat dan hemat RAM/kuota.
 *    - Tetap mengizinkan aset penting di accounts.google.com agar login/2FA/captcha lancar.
 *
 * 2) textOnlyMode (Mode Teks Saja / Strip HTML ON):
 *    - Menyederhanakan tampilan HTML di dalam isi email (.a3s / .ii.gt) menjadi teks bersih
 *      tanpa layout berat, banner, background image, font web, atau embed video/iframe.
 */

// CSS yang menyembunyikan gambar & video hanya di dalam isi email Gmail (bukan tombol UI Gmail)
const BLOCK_MEDIA_CSS = `
  /* Sembunyikan media di dalam isi email */
  .a3s img,
  .a3s picture,
  .a3s video,
  .a3s audio,
  .a3s source,
  .a3s iframe,
  .a3s embed,
  .a3s object,
  .a3s canvas,
  .ii.gt img,
  .ii.gt video,
  .ii.gt audio,
  .ii.gt iframe,
  .adn img:not(.ajn):not(.ajz),
  .gs img[src*="googleusercontent.com/meips"],
  .gs img[src*="googleusercontent.com/proxy"] {
    display: none !important;
    visibility: hidden !important;
    max-height: 0 !important;
    max-width: 0 !important;
    opacity: 0 !important;
  }

  /* Hapus background-image di dalam isi email */
  .a3s *,
  .ii.gt * {
    background-image: none !important;
  }
`;

// CSS yang merender isi email Gmail sebagai tulisan bersih (Plain Text / Reader style)
const TEXT_ONLY_CSS = `
  .a3s,
  .ii.gt {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
    font-size: 14px !important;
    line-height: 1.65 !important;
    color: #1f1f1f !important;
    background: #ffffff !important;
    max-width: 820px !important;
  }

  .a3s *,
  .ii.gt * {
    font-family: inherit !important;
    background-color: transparent !important;
    background-image: none !important;
    box-shadow: none !important;
    text-shadow: none !important;
    border-radius: 0 !important;
    max-width: 100% !important;
  }

  /* Ratakan layout tabel HTML newsletter menjadi blok tulisan rapi */
  .a3s table,
  .a3s tbody,
  .a3s thead,
  .a3s tfoot,
  .a3s tr,
  .a3s td,
  .a3s th {
    display: block !important;
    width: auto !important;
    height: auto !important;
    border: none !important;
    padding: 2px 0 !important;
    margin: 0 !important;
  }

  .a3s h1, .a3s h2, .a3s h3, .a3s h4 {
    font-size: 16px !important;
    font-weight: 700 !important;
    margin: 10px 0 4px 0 !important;
    color: #111111 !important;
  }

  .a3s p, .a3s div {
    margin-bottom: 4px !important;
  }

  .a3s a,
  .ii.gt a {
    color: #1a73e8 !important;
    text-decoration: underline !important;
  }

  /* Sembunyikan elemen HTML dekoratif, video, svg besar, iframe */
  .a3s video,
  .a3s audio,
  .a3s iframe,
  .a3s canvas,
  .a3s svg,
  .a3s hr {
    display: none !important;
  }
`;

// Domain yang WAJIB diizinkan agar login Google, 2FA, captcha, dan ikon tombol Gmail tidak rusak
const ESSENTIAL_AUTH_AND_UI_HOSTS = [
  'accounts.google.com',
  'accounts.youtube.com',
  'myaccount.google.com',
  'ssl.gstatic.com',
  'www.gstatic.com',
  'fonts.gstatic.com',
  'apis.google.com',
  'ogs.google.com'
];

// Pola URL gambar/media di dalam isi email (proxy gambar Gmail & konten eksternal)
function isEmailMediaUrl(urlStr) {
  if (!urlStr || (!urlStr.startsWith('http://') && !urlStr.startsWith('https://'))) {
    // Jangan pernah blokir data:, blob:, atau ikon inline milik UI Gmail
    return false;
  }
  try {
    const u = new URL(urlStr);
    const host = u.hostname.toLowerCase();
    const pathname = u.pathname.toLowerCase();

    // Proxy gambar email milik Gmail (ci3, ci4, ci5, ci6, lh3.../proxy, dsb.)
    if (
      /^ci\d+\.googleusercontent\.com$/.test(host) ||
      (host.endsWith('.googleusercontent.com') &&
        (pathname.includes('/meips/') || pathname.includes('/proxy')))
    ) {
      return true;
    }

    // Izinkan host auth/UI Google
    for (const safeHost of ESSENTIAL_AUTH_AND_UI_HOSTS) {
      if (host === safeHost || host.endsWith('.' + safeHost)) {
        return false;
      }
    }

    // Izinkan ikon UI internal mail.google.com kecuali attachment/inline image preview
    if (host === 'mail.google.com') {
      if (pathname.includes('/mail/u/') && (u.search.includes('view=fimg') || u.search.includes('disp=emb'))) {
        return true;
      }
      return false;
    }

    // Semua gambar/video eksternal lainnya di-block saat mode hemat aktif
    return true;
  } catch {
    return false;
  }
}

function getCleanBrowserUserAgent() {
  const chromeVersion = process.versions.chrome || '134.0.0.0';
  if (process.platform === 'darwin') {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
  }
  if (process.platform === 'win32') {
    return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
  }
  return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

/**
 * Pasang interceptor network & User-Agent aman untuk Google Sign-In pada session Electron
 */
function configureSession(ses, getSettings) {
  const cleanUA = getCleanBrowserUserAgent();
  ses.setUserAgent(cleanUA);

  // Pastikan header tidak membocorkan "Electron" ke Google Sign-In
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    let uaKey = 'User-Agent';
    for (const key of Object.keys(headers)) {
      const lower = key.toLowerCase();
      if (lower === 'user-agent') {
        uaKey = key;
      } else if (lower.startsWith('sec-ch-ua') && typeof headers[key] === 'string') {
        headers[key] = headers[key]
          .replace(/Electron/gi, 'Google Chrome')
          .replace(/VIC GMAIL/gi, 'Google Chrome');
      }
    }
    headers[uaKey] = cleanUA;

    callback({ requestHeaders: headers });
  });

  // Blokir gambar, video, audio, font web secara real-time saat mode hemat aktif
  ses.webRequest.onBeforeRequest((details, callback) => {
    const settings = getSettings();
    const { resourceType, url } = details;

    // Jangan pernah ganggu proses login, 2FA, captcha, atau verifikasi akun Google
    if (
      url.startsWith('https://accounts.google.com/') ||
      url.startsWith('https://accounts.youtube.com/') ||
      url.startsWith('https://myaccount.google.com/') ||
      url.startsWith('https://www.google.com/recaptcha/') ||
      url.startsWith('https://www.gstatic.com/recaptcha/')
    ) {
      return callback({ cancel: false });
    }

    if (settings.blockMedia) {
      if (resourceType === 'media' || resourceType === 'object') {
        return callback({ cancel: true });
      }
      if (resourceType === 'image' && isEmailMediaUrl(url)) {
        return callback({ cancel: true });
      }
    }

    if (settings.textOnlyMode) {
      if (resourceType === 'font' || resourceType === 'media') {
        return callback({ cancel: true });
      }
    }

    callback({ cancel: false });
  });
}

/**
 * Terapkan atau lepas CSS mode hemat & mode teks-saja secara instan pada WebContents
 */
async function applyLightweightCSS(webContents, cssKeys, settings) {
  if (!webContents || webContents.isDestroyed()) return;

  const url = webContents.getURL() || '';
  const isGmail = url.includes('mail.google.com');

  // Lepas CSS lama terlebih dahulu
  if (cssKeys.blockMediaKey) {
    try {
      await webContents.removeInsertedCSS(cssKeys.blockMediaKey);
    } catch {}
    cssKeys.blockMediaKey = null;
  }
  if (cssKeys.textOnlyKey) {
    try {
      await webContents.removeInsertedCSS(cssKeys.textOnlyKey);
    } catch {}
    cssKeys.textOnlyKey = null;
  }

  // Jangan injeksi CSS filter ke halaman login Google
  if (!isGmail) return;

  if (settings.blockMedia) {
    try {
      cssKeys.blockMediaKey = await webContents.insertCSS(BLOCK_MEDIA_CSS);
    } catch {}
  }

  if (settings.textOnlyMode) {
    try {
      cssKeys.textOnlyKey = await webContents.insertCSS(TEXT_ONLY_CSS);
    } catch {}
  }
}

module.exports = {
  configureSession,
  applyLightweightCSS,
  getCleanBrowserUserAgent
};
