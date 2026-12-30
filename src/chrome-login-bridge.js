const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');
const { detectInstalledBrowsers } = require('./chromium-launcher');

const GMAIL_LOGIN_URL = 'https://accounts.google.com/ServiceLogin?service=mail&continue=https%3A%2F%2Fmail.google.com%2Fmail%2Fu%2F0%2F';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function fetchCdpTargets(port) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}/json`, { timeout: 3000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('CDP timeout')));
  });
}

function getAllCookiesViaCdp(wsUrl, closeBrowserAfter = false) {
  return new Promise((resolve, reject) => {
    const WS = globalThis.WebSocket;
    if (!WS) {
      return reject(new Error('WebSocket tidak tersedia di runtime ini'));
    }
    const ws = new WS(wsUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('Timeout mengambil cookies dari Chrome'));
    }, 8000);

    const finishWithCookies = (cookies) => {
      clearTimeout(timer);
      if (closeBrowserAfter) {
        try {
          ws.send(JSON.stringify({ id: 99, method: 'Browser.close' }));
        } catch {}
      }
      setTimeout(() => {
        try { ws.close(); } catch {}
        resolve(cookies);
      }, closeBrowserAfter ? 180 : 0);
    };

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ id: 1, method: 'Storage.getCookies' }));
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data));
        if (msg.id === 1) {
          if (msg.result && Array.isArray(msg.result.cookies)) {
            return finishWithCookies(msg.result.cookies);
          }
          ws.send(JSON.stringify({ id: 2, method: 'Network.getAllCookies' }));
        } else if (msg.id === 2 && msg.result && Array.isArray(msg.result.cookies)) {
          finishWithCookies(msg.result.cookies);
        }
      } catch {}
    });

    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function mapSameSite(val) {
  if (!val) return 'unspecified';
  const lower = String(val).toLowerCase();
  if (lower === 'strict') return 'strict';
  if (lower === 'lax') return 'lax';
  if (lower === 'none') return 'no_restriction';
  return 'unspecified';
}

async function importGoogleCookiesToSession(ses, cookies) {
  let imported = 0;
  for (const c of cookies) {
    if (!c || !c.name || !c.domain) continue;
    const domain = String(c.domain);
    // Hanya impor cookie milik ekosistem Google / Gmail
    if (
      !domain.includes('google.com') &&
      !domain.includes('googleusercontent.com') &&
      !domain.includes('gstatic.com') &&
      !domain.includes('youtube.com')
    ) {
      continue;
    }

    const cleanHost = domain.replace(/^\./, '');
    const scheme = c.secure ? 'https' : 'http';
    const cookiePath = c.path || '/';
    const url = `${scheme}://${cleanHost}${cookiePath}`;

    const details = {
      url,
      name: c.name,
      value: c.value || '',
      path: cookiePath,
      secure: Boolean(c.secure),
      httpOnly: Boolean(c.httpOnly),
      sameSite: mapSameSite(c.sameSite)
    };

    // Cookie dengan prefix __Host- tidak boleh menyertakan properti domain
    if (!c.name.startsWith('__Host-') && domain.startsWith('.')) {
      details.domain = domain;
    }

    if (typeof c.expires === 'number' && c.expires > 0) {
      details.expirationDate = c.expires;
    }

    try {
      await ses.cookies.set(details);
      imported++;
    } catch {
      // Abaikan cookie opsional yang ditolak Electron
    }
  }
  await ses.cookies.flushStore();
  return imported;
}

let activeLoginController = null;

function cancelActiveChromeLogin() {
  if (activeLoginController) {
    activeLoginController.cancel();
    return true;
  }
  return false;
}

async function forceSyncActiveChromeLogin() {
  if (activeLoginController) {
    return activeLoginController.forceSync();
  }
  return { ok: false, error: 'Tidak ada sesi login Chrome yang aktif.' };
}

/**
 * Jalankan login 1x di Chrome asli, lalu otomatis ambil seluruh sesi cookie Gmail
 * dan masukkan ke partisi Electron `persist:gmail-<id>` agar Gmail langsung tampil
 * DI DALAM aplikasi VIC GMAIL tanpa popup lagi!
 */
async function loginWithRealChrome({ accountId, ses, windowBounds, onStatus }) {
  if (activeLoginController) {
    activeLoginController.cancel();
  }

  const browsers = detectInstalledBrowsers();
  // Selalu prioritaskan Google Chrome (tidak pernah pakai Microsoft Edge)
  const browser =
    browsers.find((b) => b.name === 'Google Chrome') || browsers[0] || null;

  if (!browser) {
    return {
      ok: false,
      error: 'Google Chrome tidak ditemukan. Silakan install Google Chrome terlebih dahulu.'
    };
  }

  const port = await getFreePort();
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), `vic-gmail-login-${accountId}-`));

  const cleanEnv = { ...process.env };
  for (const key of Object.keys(cleanEnv)) {
    if (
      key.startsWith('ELECTRON_') ||
      key.startsWith('CHROME_') ||
      key.startsWith('DYLD_') ||
      key === 'GOOGLE_API_KEY'
    ) {
      delete cleanEnv[key];
    }
  }

  const w = Math.max(520, Math.round(windowBounds?.width || 880));
  const h = Math.max(600, Math.round(windowBounds?.height || 700));
  const args = [
    `--user-data-dir=${tempProfile}`,
    `--remote-debugging-port=${port}`,
    `--app=${GMAIL_LOGIN_URL}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=DeviceBoundSessions,BoundSessionCredentials',
    `--window-size=${w},${h}`
  ];

  if (windowBounds && typeof windowBounds.x === 'number' && typeof windowBounds.y === 'number') {
    args.push(`--window-position=${Math.round(windowBounds.x)},${Math.round(windowBounds.y)}`);
  }

  onStatus && onStatus(`Membuka ${browser.name} untuk login aman...`);

  const child = spawn(browser.path, args, {
    detached: false,
    env: cleanEnv,
    stdio: 'ignore'
  });

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;
    let safetyTimer = null;
    let syncingNow = false;

    const cleanup = () => {
      if (pollTimer) clearInterval(pollTimer);
      if (safetyTimer) clearTimeout(safetyTimer);
      activeLoginController = null;
      try {
        if (child.exitCode === null) {
          if (process.platform === 'win32' && child.pid) {
            spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
              windowsHide: true,
              stdio: 'ignore'
            });
          } else {
            child.kill('SIGTERM');
          }
        }
      } catch {}
      setTimeout(() => {
        try {
          fs.rmSync(tempProfile, { recursive: true, force: true });
        } catch {}
      }, 1500);
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const doSyncFromTarget = async (target) => {
      if (syncingNow || settled) return { ok: false };
      syncingNow = true;
      try {
        if (pollTimer) clearInterval(pollTimer);
        onStatus && onStatus('Login terdeteksi! Menyinkronkan sesi ke dalam VIC GMAIL...');
        await new Promise((r) => setTimeout(r, 1000));
        const cookies = await getAllCookiesViaCdp(target.webSocketDebuggerUrl, true);
        const count = await importGoogleCookiesToSession(ses, cookies);
        if (count === 0) {
          syncingNow = false;
          return { ok: false, error: 'Belum ada cookie login Google. Pastikan sudah masuk Inbox Gmail.' };
        }
        finish({ ok: true, importedCookies: count });
        return { ok: true, importedCookies: count };
      } catch (err) {
        syncingNow = false;
        return { ok: false, error: err.message };
      }
    };

    activeLoginController = {
      cancel: () => {
        finish({ ok: false, canceled: true, error: 'Login Chrome dibatalkan.' });
      },
      forceSync: async () => {
        try {
          const targets = await fetchCdpTargets(port);
          const pageTarget =
            targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl && String(t.url || '').includes('google.com')) ||
            targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (!pageTarget) {
            return { ok: false, error: 'Tab Chrome tidak ditemukan. Klik Batal lalu coba lagi.' };
          }
          return await doSyncFromTarget(pageTarget);
        } catch {
          return { ok: false, error: 'Chrome tidak merespon. Klik Batal lalu coba lagi.' };
        }
      }
    };

    // Timeout keamanan 5 menit agar tombol tidak pernah nyangkut selamanya
    safetyTimer = setTimeout(() => {
      finish({ ok: false, canceled: true, error: 'Waktu tunggu login habis (5 menit). Silakan coba lagi.' });
    }, 5 * 60 * 1000);

    child.on('exit', () => {
      if (!settled) {
        finish({ ok: false, canceled: true, error: 'Jendela login Chrome ditutup sebelum login selesai.' });
      }
    });

    child.on('error', (err) => {
      finish({ ok: false, error: err.message });
    });

    // Polling setiap 1.2 detik menunggu sampai Chrome mencapai Inbox Gmail (mail.google.com/mail/u/)
    pollTimer = setInterval(async () => {
      if (settled || syncingNow) return;
      try {
        const targets = await fetchCdpTargets(port);
        const gmailTab = targets.find(
          (t) =>
            t.type === 'page' &&
            typeof t.url === 'string' &&
            t.url.startsWith('https://mail.google.com/mail/u/') &&
            !t.url.includes('ServiceLogin') &&
            !t.url.includes('accounts.google.com')
        );

        if (gmailTab && gmailTab.webSocketDebuggerUrl) {
          await doSyncFromTarget(gmailTab);
        }
      } catch {
        // Chrome masih proses startup
      }
    }, 1200);
  });
}

module.exports = {
  loginWithRealChrome,
  cancelActiveChromeLogin,
  forceSyncActiveChromeLogin
};
