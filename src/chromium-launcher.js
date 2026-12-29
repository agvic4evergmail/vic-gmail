const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { app } = require('electron');

const GMAIL_URL = 'https://mail.google.com/mail/u/0/';

function detectInstalledBrowsers() {
  const candidates = [];

  if (process.platform === 'darwin') {
    candidates.push(
      { id: 'chrome', name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
      { id: 'chromium', name: 'Chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' },
      { id: 'brave', name: 'Brave Browser', path: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
      { id: 'edge', name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' }
    );
  } else if (process.platform === 'win32') {
    const pf = process.env.PROGRAMFILES || 'C:\\Program Files';
    const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';

    candidates.push(
      { id: 'chrome-pf', name: 'Google Chrome', path: path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { id: 'chrome-pf86', name: 'Google Chrome', path: path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { id: 'chrome-local', name: 'Google Chrome', path: path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { id: 'brave-pf', name: 'Brave Browser', path: path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') },
      { id: 'brave-local', name: 'Brave Browser', path: path.join(local, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe') },
      { id: 'edge-pf86', name: 'Microsoft Edge', path: path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
      { id: 'edge-pf', name: 'Microsoft Edge', path: path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe') }
    );
  } else {
    candidates.push(
      { id: 'chrome', name: 'Google Chrome', path: '/usr/bin/google-chrome' },
      { id: 'chromium', name: 'Chromium', path: '/usr/bin/chromium' },
      { id: 'chromium-browser', name: 'Chromium', path: '/usr/bin/chromium-browser' },
      { id: 'brave', name: 'Brave Browser', path: '/usr/bin/brave-browser' }
    );
  }

  const found = [];
  const seenNames = new Set();
  for (const c of candidates) {
    if (c.path && fs.existsSync(c.path) && !seenNames.has(c.name)) {
      seenNames.add(c.name);
      found.push(c);
    }
  }
  return found;
}

function getProfilesRoot() {
  const dir = path.join(app.getPath('userData'), 'chrome-profiles');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getAccountProfileDir(accountId) {
  const dir = path.join(getProfilesRoot(), `gmail-${accountId}`);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Tulis preferensi native Chromium/Chrome (Default/Preferences)
 * agar Gambar/Video OFF bekerja 100% native di Google Chrome, Edge, Brave, dan Chromium
 * sambil tetap mengizinkan gambar login/captcha di accounts.google.com!
 */
function syncProfilePreferences(profileDir, settings) {
  const defaultDir = path.join(profileDir, 'Default');
  if (!fs.existsSync(defaultDir)) {
    fs.mkdirSync(defaultDir, { recursive: true });
  }
  const prefsPath = path.join(defaultDir, 'Preferences');

  let prefs = {};
  try {
    if (fs.existsSync(prefsPath)) {
      prefs = JSON.parse(fs.readFileSync(prefsPath, 'utf-8'));
    }
  } catch {
    prefs = {};
  }

  if (!prefs.profile || typeof prefs.profile !== 'object') {
    prefs.profile = {};
  }
  if (!prefs.profile.default_content_setting_values) {
    prefs.profile.default_content_setting_values = {};
  }
  if (!prefs.profile.content_settings) {
    prefs.profile.content_settings = {};
  }
  if (!prefs.profile.content_settings.exceptions) {
    prefs.profile.content_settings.exceptions = {};
  }

  // 2 = Block images natively in Chromium, 1 = Allow images
  prefs.profile.default_content_setting_values.images = settings.blockMedia ? 2 : 1;

  // Pastikan halaman login & 2FA Google selalu boleh memuat gambar/captcha
  if (!prefs.profile.content_settings.exceptions.images) {
    prefs.profile.content_settings.exceptions.images = {};
  }
  prefs.profile.content_settings.exceptions.images['https://accounts.google.com,*'] = {
    last_modified: String(Date.now()),
    setting: 1
  };
  prefs.profile.content_settings.exceptions.images['https://www.gstatic.com,*'] = {
    last_modified: String(Date.now()),
    setting: 1
  };
  prefs.profile.content_settings.exceptions.images['https://ssl.gstatic.com,*'] = {
    last_modified: String(Date.now()),
    setting: 1
  };

  try {
    fs.writeFileSync(prefsPath, JSON.stringify(prefs), 'utf-8');
  } catch (err) {
    console.error('[ChromiumLauncher] Failed writing Preferences:', err);
  }
}

function getExtensionPath() {
  // Saat packaged (asar), gunakan app.asar.unpacked jika ada
  const devPath = path.join(__dirname, 'chrome-ext');
  const unpackedPath = devPath.replace('app.asar', 'app.asar.unpacked');
  if (fs.existsSync(unpackedPath)) return unpackedPath;
  if (fs.existsSync(devPath)) return devPath;
  return null;
}

class ChromiumLauncher {
  constructor(onChange) {
    this.onChange = onChange;
    // Map<accountId, { child, startedAt, browserName }>
    this.running = new Map();
  }

  getRunningAccountIds() {
    return Array.from(this.running.keys());
  }

  isRunning(accountId) {
    return this.running.has(accountId);
  }

  resolveBrowser(preferredPath) {
    if (preferredPath && fs.existsSync(preferredPath)) {
      return { name: path.basename(preferredPath), path: preferredPath };
    }
    const installed = detectInstalledBrowsers();
    return installed[0] || null;
  }

  launchAccount(account, settings) {
    const browser = this.resolveBrowser(settings.browserPath);
    if (!browser) {
      return {
        ok: false,
        error: 'Tidak ditemukan Google Chrome, Chromium, Brave, atau Microsoft Edge di perangkat ini.'
      };
    }

    const profileDir = getAccountProfileDir(account.id);
    syncProfilePreferences(profileDir, settings);

    const args = [
      `--user-data-dir=${profileDir}`,
      `--app=${GMAIL_URL}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1180,780'
    ];

    if (settings.blockMedia) {
      args.push('--mute-audio');
    }

    if (settings.textOnlyMode) {
      args.push('--disable-remote-fonts');
    }

    // Bersihkan env dari variabel internal Electron agar Chrome/Edge tidak crash (SIGTRAP)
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

    try {
      const child = spawn(browser.path, args, {
        detached: false,
        env: cleanEnv,
        stdio: 'ignore'
      });

      this.running.set(account.id, {
        child,
        startedAt: Date.now(),
        browserName: browser.name
      });
      this.onChange();

      child.on('exit', () => {
        if (this.running.get(account.id)?.child === child) {
          this.running.delete(account.id);
          this.onChange();
        }
      });

      child.on('error', () => {
        if (this.running.get(account.id)?.child === child) {
          this.running.delete(account.id);
          this.onChange();
        }
      });

      return { ok: true, browserName: browser.name };
    } catch (err) {
      return { ok: false, error: err.message || 'Gagal menjalankan browser Chromium.' };
    }
  }

  closeAccount(accountId) {
    const entry = this.running.get(accountId);
    if (!entry) return false;
    try {
      entry.child.kill('SIGTERM');
    } catch {}
    this.running.delete(accountId);
    this.onChange();
    return true;
  }

  closeAll(exceptAccountId = null) {
    let count = 0;
    for (const [id, entry] of Array.from(this.running.entries())) {
      if (id === exceptAccountId) continue;
      try {
        entry.child.kill('SIGTERM');
      } catch {}
      this.running.delete(id);
      count++;
    }
    this.onChange();
    return count;
  }

  deleteProfileData(accountId) {
    this.closeAccount(accountId);
    const dir = path.join(getProfilesRoot(), `gmail-${accountId}`);
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch (err) {
      console.error('[ChromiumLauncher] Failed deleting profile:', err);
    }
  }

  syncAllProfiles(accounts, settings) {
    for (const acc of accounts) {
      const dir = path.join(getProfilesRoot(), `gmail-${acc.id}`);
      if (fs.existsSync(dir)) {
        syncProfilePreferences(dir, settings);
      }
    }
  }
}

module.exports = {
  ChromiumLauncher,
  detectInstalledBrowsers,
  getProfilesRoot
};
