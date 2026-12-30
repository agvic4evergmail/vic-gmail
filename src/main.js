const path = require('path');
const fs = require('fs');
const os = require('os');
const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog
} = require('electron');
const { Store } = require('./store');
const { AutoUpdater } = require('./updater');
const mailClient = require('./mail-client');
const { startGoogleOAuthLogin } = require('./google-oauth');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let store = null;
let updater = null;
let currentAccountId = null;
let metricsTimer = null;

// Cache ringan unread count per accountId
const unreadMap = {};

function collectAppMetrics() {
  try {
    const metrics = app.getAppMetrics();
    let totalCpu = 0;
    let totalRamKB = 0;
    for (const m of metrics) {
      if (m.cpu && typeof m.cpu.percentCPUUsage === 'number') {
        totalCpu += m.cpu.percentCPUUsage;
      }
      if (m.memory && typeof m.memory.workingSetSize === 'number') {
        totalRamKB += m.memory.workingSetSize;
      }
    }
    const appRamMB = Math.round(totalRamKB / 1024);
    const totalSysGB = +(os.totalmem() / (1024 ** 3)).toFixed(1);
    const freeSysGB = +(os.freemem() / (1024 ** 3)).toFixed(1);
    const usedSysGB = +(totalSysGB - freeSysGB).toFixed(1);

    return {
      cpuPercent: +totalCpu.toFixed(1),
      appRamMB,
      processCount: metrics.length,
      usedSysGB,
      totalSysGB,
      freeSysGB
    };
  } catch {
    return {
      cpuPercent: 0,
      appRamMB: 0,
      processCount: 0,
      usedSysGB: 0,
      totalSysGB: 0,
      freeSysGB: 0
    };
  }
}

function startMetricsMonitor() {
  if (metricsTimer) clearInterval(metricsTimer);
  metricsTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('app:metrics', collectAppMetrics());
  }, 2500);
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('state:sync', {
    accounts: store.getAccounts(),
    settings: store.getSettings(),
    activeAccountId: currentAccountId,
    unreadMap
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 850,
    minWidth: 960,
    minHeight: 620,
    title: 'VIC GMAIL',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#0f1117',
    autoHideMenuBar: process.platform !== 'darwin',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: process.platform === 'darwin' ? { x: 14, y: 16 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    if (metricsTimer) {
      clearInterval(metricsTimer);
      metricsTimer = null;
    }
    mainWindow = null;
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const lastId = store.getLastActiveAccountId();
    if (lastId && store.getAccount(lastId)) {
      currentAccountId = lastId;
    } else if (store.getAccounts().length > 0) {
      currentAccountId = store.getAccounts()[0].id;
    }
    broadcastState();
    startMetricsMonitor();
    mainWindow.webContents.send('app:metrics', collectAppMetrics());

    setTimeout(() => {
      if (updater) updater.checkForUpdates(true);
    }, 4000);
    setInterval(() => {
      if (updater) updater.checkForUpdates(true);
    }, 6 * 60 * 60 * 1000);
  });
}

function registerIpcHandlers() {
  // Accounts CRUD + Bulk
  ipcMain.handle('accounts:list', () => ({
    accounts: store.getAccounts(),
    settings: store.getSettings(),
    activeAccountId: currentAccountId,
    unreadMap
  }));

  ipcMain.handle('accounts:add', (_event, payload) => {
    const acc = store.addAccount(payload || {});
    currentAccountId = acc.id;
    store.setLastActiveAccountId(acc.id);
    broadcastState();
    return acc;
  });

  ipcMain.handle('accounts:bulk-add', (_event, { rawText, defaultGroup }) => {
    const added = store.bulkAddAccounts(rawText, defaultGroup);
    if (!currentAccountId && added.length > 0) {
      currentAccountId = added[0].id;
      store.setLastActiveAccountId(added[0].id);
    }
    broadcastState();
    return { count: added.length, accounts: added };
  });

  ipcMain.handle('accounts:update', (_event, { id, patch }) => {
    const updated = store.updateAccount(id, patch || {});
    broadcastState();
    return updated;
  });

  ipcMain.handle('accounts:delete', (_event, { id }) => {
    delete unreadMap[id];
    const ok = store.deleteAccount(id);
    if (currentAccountId === id) {
      const next = store.getAccounts()[0];
      currentAccountId = next ? next.id : null;
      store.setLastActiveAccountId(currentAccountId);
    }
    broadcastState();
    return ok;
  });

  ipcMain.handle('accounts:bulk-update', (_event, { ids, patch }) => {
    const count = store.bulkUpdateAccounts(ids, patch || {});
    broadcastState();
    return { count };
  });

  ipcMain.handle('accounts:bulk-delete', (_event, { ids }) => {
    if (Array.isArray(ids)) {
      for (const id of ids) delete unreadMap[id];
    }
    const count = store.bulkDeleteAccounts(ids);
    if (ids && ids.includes(currentAccountId)) {
      const next = store.getAccounts()[0];
      currentAccountId = next ? next.id : null;
      store.setLastActiveAccountId(currentAccountId);
    }
    broadcastState();
    return { count };
  });

  ipcMain.handle('accounts:select', (_event, id) => {
    const acc = store.getAccount(id);
    if (!acc) return null;
    currentAccountId = id;
    store.updateAccount(id, { lastOpened: Date.now() });
    store.setLastActiveAccountId(id);
    broadcastState();
    return acc;
  });

  ipcMain.handle('accounts:export', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Export Daftar Akun VIC GMAIL',
      defaultPath: `vic-gmail-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (canceled || !filePath) return { canceled: true };
    fs.writeFileSync(filePath, JSON.stringify(store.exportData(), null, 2), 'utf-8');
    return { canceled: false, filePath };
  });

  ipcMain.handle('accounts:import', async () => {
    try {
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        title: 'Import Daftar Akun VIC GMAIL',
        filters: [{ name: 'JSON', extensions: ['json'] }],
        properties: ['openFile']
      });
      if (canceled || !filePaths || !filePaths[0]) return { canceled: true };
      const raw = fs.readFileSync(filePaths[0], 'utf-8');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed.accounts;
      const imported = store.importAccounts(list);
      broadcastState();
      return { canceled: false, imported };
    } catch (err) {
      return { canceled: false, error: err.message };
    }
  });

  // Google OAuth2 Sign-In (Seperti Thunderbird — Tanpa 2FA & Tanpa App Password!)
  ipcMain.handle('oauth:google-login', async (_event, { group = 'Umum' } = {}) => {
    const settings = store.getSettings();
    const res = await startGoogleOAuthLogin({
      clientId: settings.googleClientId,
      clientSecret: settings.googleClientSecret
    });
    if (!res.ok) return res;

    // Jika akun dengan email sama sudah ada, perbarui token-nya; jika belum, tambahkan baru
    const existing = store
      .getAccounts()
      .find((a) => a.email && res.email && a.email.toLowerCase() === res.email.toLowerCase());

    let account;
    if (existing) {
      account = store.updateAccount(existing.id, {
        authType: 'oauth2',
        refreshToken: res.refreshToken || existing.refreshToken,
        accessToken: res.accessToken,
        tokenExpiresAt: res.expiresAt
      });
    } else {
      account = store.addAccount({
        name: res.name || res.email.split('@')[0],
        email: res.email,
        authType: 'oauth2',
        refreshToken: res.refreshToken,
        accessToken: res.accessToken,
        tokenExpiresAt: res.expiresAt,
        group: group || 'Umum'
      });
    }

    currentAccountId = account.id;
    store.setLastActiveAccountId(account.id);
    broadcastState();
    return { ok: true, account };
  });

  // Gmail IMAP & SMTP Handlers
  ipcMain.handle('mail:test', (_event, { email, appPassword }) => {
    return mailClient.testConnection(email, appPassword);
  });

  ipcMain.handle('mail:folders', (_event, { accountId }) => {
    const acc = store.getAccount(accountId);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan', folders: [] };
    if (!acc.email || (!acc.appPassword && !acc.refreshToken)) {
      return { ok: false, error: 'Akun belum login. Klik "Sign in with Google" atau isi App Password.', folders: [] };
    }
    return mailClient.listFolders(acc, store.getSettings(), (tok) => store.updateAccount(accountId, tok));
  });

  ipcMain.handle('mail:messages', async (_event, { accountId, mailbox, limit, search }) => {
    const acc = store.getAccount(accountId);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan', messages: [] };
    if (!acc.email || (!acc.appPassword && !acc.refreshToken)) {
      return { ok: false, error: 'Akun belum terhubung. Klik tombol "🔑 Sign in with Google" di sidebar untuk menghubungkan akun ini.', messages: [] };
    }
    const res = await mailClient.fetchMessages(
      acc,
      mailbox || 'INBOX',
      limit || 50,
      search || '',
      store.getSettings(),
      (tok) => store.updateAccount(accountId, tok)
    );
    if (res.ok && (!mailbox || mailbox === 'INBOX') && !search) {
      unreadMap[accountId] = res.unseen || 0;
      broadcastState();
    }
    return res;
  });

  ipcMain.handle('mail:body', (_event, { accountId, mailbox, uid }) => {
    const acc = store.getAccount(accountId);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan' };
    return mailClient.fetchMessageBody(
      acc,
      mailbox || 'INBOX',
      uid,
      store.getSettings(),
      (tok) => store.updateAccount(accountId, tok)
    );
  });

  ipcMain.handle('mail:delete', (_event, { accountId, mailbox, uid }) => {
    const acc = store.getAccount(accountId);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan' };
    return mailClient.deleteMessage(
      acc,
      mailbox || 'INBOX',
      uid,
      store.getSettings(),
      (tok) => store.updateAccount(accountId, tok)
    );
  });

  ipcMain.handle('mail:send', (_event, { accountId, to, subject, text, inReplyTo, references }) => {
    const acc = store.getAccount(accountId);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan' };
    return mailClient.sendEmail(
      acc,
      { to, subject, text, inReplyTo, references },
      store.getSettings(),
      (tok) => store.updateAccount(accountId, tok)
    );
  });

  // Settings & App Utils
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_event, patch) => {
    const next = store.updateSettings(patch || {});
    broadcastState();
    return next;
  });

  ipcMain.handle('app:open-data-folder', () => {
    shell.openPath(app.getPath('userData'));
    return app.getPath('userData');
  });

  ipcMain.handle('app:open-external', (_event, url) => {
    if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
      shell.openExternal(url);
    }
    return true;
  });

  ipcMain.handle('dialog:confirm', async (_event, { title, message, detail }) => {
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Batal', 'Ya, Hapus'],
      defaultId: 0,
      cancelId: 0,
      title: title || 'Konfirmasi',
      message: message || 'Apakah Anda yakin?',
      detail: detail || ''
    });
    return result.response === 1;
  });

  ipcMain.handle('app:get-stats', () => ({
    totalAccounts: store.getAccounts().length,
    userDataPath: app.getPath('userData'),
    platform: process.platform,
    appVersion: app.getVersion()
  }));

  ipcMain.handle('updater:check', () => updater.checkForUpdates(false));
  ipcMain.handle('updater:download', () => updater.downloadUpdate());
  ipcMain.handle('updater:install', () => updater.installDownloadedUpdate());
}

if (gotLock) {
  app.whenReady().then(() => {
    store = new Store();
    updater = new AutoUpdater((payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('updater:event', payload);
      }
    });
    registerIpcHandlers();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
