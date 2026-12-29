const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');
const { app, shell } = require('electron');

const VERSION_CHECK_URL = 'https://viccry.id/vic-gmail/version.json';

function parseVersion(v) {
  return String(v || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

/**
 * Return true jika remoteVersion lebih baru dari currentVersion
 */
function isNewerVersion(remoteVersion, currentVersion) {
  const r = parseVersion(remoteVersion);
  const c = parseVersion(currentVersion);
  const len = Math.max(r.length, c.length);
  for (let i = 0; i < len; i++) {
    const rv = r[i] || 0;
    const cv = c[i] || 0;
    if (rv > cv) return true;
    if (rv < cv) return false;
  }
  return false;
}

function fetchJson(url, maxRedirects = 5) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(
      url,
      {
        headers: {
          'User-Agent': `VIC-GMAIL/${app.getVersion()}`,
          'Cache-Control': 'no-cache'
        },
        timeout: 15000
      },
      (res) => {
        if (
          [301, 302, 303, 307, 308].includes(res.statusCode) &&
          res.headers.location &&
          maxRedirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          return resolve(fetchJson(nextUrl, maxRedirects - 1));
        }

        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }

        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error('Format version.json tidak valid'));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Koneksi timeout saat memeriksa update'));
    });
    req.on('error', reject);
  });
}

function pickDownloadUrl(meta) {
  if (!meta) return null;
  if (process.platform === 'darwin') {
    if (process.arch === 'arm64') {
      return meta.macArm64Dmg || meta.macIntelDmg || null;
    }
    return meta.macIntelDmg || meta.macArm64Dmg || null;
  }
  if (process.platform === 'win32') {
    if (process.env.PORTABLE_EXECUTABLE_DIR) {
      return meta.winPortable || meta.winExe || null;
    }
    return meta.winExe || meta.winPortable || null;
  }
  return null;
}

class AutoUpdater {
  constructor(sendEvent) {
    this.sendEvent = sendEvent;
    this.latestMeta = null;
    this.downloadedFilePath = null;
    this.isDownloading = false;
    this.activeReq = null;
  }

  getCurrentVersion() {
    return app.getVersion();
  }

  async checkForUpdates(silent = false) {
    const currentVersion = this.getCurrentVersion();
    try {
      const url = `${VERSION_CHECK_URL}?t=${Date.now()}`;
      const meta = await fetchJson(url);
      this.latestMeta = meta;

      const remoteVersion = meta.version || currentVersion;
      const hasUpdate = isNewerVersion(remoteVersion, currentVersion);
      const downloadUrl = pickDownloadUrl(meta);

      const result = {
        status: hasUpdate ? 'available' : 'up-to-date',
        currentVersion,
        latestVersion: remoteVersion,
        notes: meta.notes || '',
        downloadUrl,
        silent
      };

      this.sendEvent(result);
      return result;
    } catch (err) {
      const result = {
        status: 'error',
        currentVersion,
        error: err.message || 'Gagal memeriksa update',
        silent
      };
      if (!silent) {
        this.sendEvent(result);
      }
      return result;
    }
  }

  downloadUpdate() {
    if (this.isDownloading) {
      return Promise.resolve({ ok: false, error: 'Sedang mengunduh update...' });
    }
    const downloadUrl = pickDownloadUrl(this.latestMeta);
    if (!downloadUrl) {
      return Promise.resolve({ ok: false, error: 'Link download tidak ditemukan untuk platform ini.' });
    }

    this.isDownloading = true;
    this.downloadedFilePath = null;

    const isWinPortable = process.platform === 'win32' && Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
    const ext = process.platform === 'darwin' ? '.dmg' : '.exe';
    const safeVersion = String(this.latestMeta.version || 'latest').replace(/[^0-9a-zA-Z.-]/g, '');
    const fileName =
      process.platform === 'darwin'
        ? `VIC-GMAIL-${safeVersion}-${process.arch}${ext}`
        : isWinPortable
        ? `VIC-GMAIL-Portable-${safeVersion}${ext}`
        : `VIC-GMAIL-Setup-${safeVersion}${ext}`;

    const targetDir =
      process.platform === 'darwin' || isWinPortable
        ? app.getPath('downloads')
        : app.getPath('temp');
    const destPath = path.join(targetDir, fileName);

    return new Promise((resolve) => {
      const startDownload = (url, redirectsLeft = 8) => {
        const client = url.startsWith('https') ? https : http;
        const req = client.get(
          url,
          {
            headers: { 'User-Agent': `VIC-GMAIL/${this.getCurrentVersion()}` }
          },
          (res) => {
            if (
              [301, 302, 303, 307, 308].includes(res.statusCode) &&
              res.headers.location &&
              redirectsLeft > 0
            ) {
              res.resume();
              const nextUrl = new URL(res.headers.location, url).toString();
              return startDownload(nextUrl, redirectsLeft - 1);
            }

            if (res.statusCode !== 200) {
              res.resume();
              this.isDownloading = false;
              const msg = `Gagal mengunduh update (HTTP ${res.statusCode})`;
              this.sendEvent({ status: 'error', error: msg });
              return resolve({ ok: false, error: msg });
            }

            const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
            let receivedBytes = 0;
            let lastEmit = 0;

            const fileStream = fs.createWriteStream(destPath);

            res.on('data', (chunk) => {
              receivedBytes += chunk.length;
              const now = Date.now();
              if (now - lastEmit > 120 || receivedBytes === totalBytes) {
                lastEmit = now;
                const percent =
                  totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
                this.sendEvent({
                  status: 'downloading',
                  percent,
                  receivedMB: (receivedBytes / (1024 * 1024)).toFixed(1),
                  totalMB: totalBytes > 0 ? (totalBytes / (1024 * 1024)).toFixed(1) : '?'
                });
              }
            });

            res.pipe(fileStream);

            fileStream.on('finish', () => {
              fileStream.close(() => {
                this.isDownloading = false;
                this.downloadedFilePath = destPath;
                this.sendEvent({
                  status: 'downloaded',
                  filePath: destPath,
                  latestVersion: this.latestMeta?.version || ''
                });
                resolve({ ok: true, filePath: destPath });
              });
            });

            fileStream.on('error', (err) => {
              this.isDownloading = false;
              try {
                fs.unlinkSync(destPath);
              } catch {}
              this.sendEvent({ status: 'error', error: err.message });
              resolve({ ok: false, error: err.message });
            });
          }
        );

        this.activeReq = req;
        req.on('error', (err) => {
          this.isDownloading = false;
          this.sendEvent({ status: 'error', error: err.message });
          resolve({ ok: false, error: err.message });
        });
      };

      this.sendEvent({ status: 'downloading', percent: 0, receivedMB: '0.0', totalMB: '...' });
      startDownload(downloadUrl);
    });
  }

  async installDownloadedUpdate() {
    if (!this.downloadedFilePath || !fs.existsSync(this.downloadedFilePath)) {
      return { ok: false, error: 'File installer belum tersedia.' };
    }

    if (process.platform === 'win32') {
      // Jalankan installer Windows Setup lalu tutup aplikasi agar langsung upgrade mulus tanpa kehilangan sesi login
      try {
        const child = spawn(this.downloadedFilePath, [], {
          detached: true,
          stdio: 'ignore'
        });
        child.unref();
        setTimeout(() => app.quit(), 600);
        return { ok: true };
      } catch (err) {
        await shell.openPath(this.downloadedFilePath);
        setTimeout(() => app.quit(), 800);
        return { ok: true };
      }
    }

    // Di macOS, langsung buka file .dmg lalu tutup aplikasi otomatis agar tidak muncul "VIC GMAIL is in use" saat Replace
    await shell.openPath(this.downloadedFilePath);
    setTimeout(() => app.quit(), 900);
    return { ok: true, filePath: this.downloadedFilePath };
  }
}

module.exports = { AutoUpdater, isNewerVersion };
