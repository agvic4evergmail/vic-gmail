const path = require('path');
const fs = require('fs');
const os = require('os');
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  session,
  shell,
  dialog,
  Menu
} = require('electron');
const { Store } = require('./store');
const { AutoUpdater } = require('./updater');
const {
  configureSession,
  applyLightweightCSS,
  getCleanBrowserUserAgent
} = require('./content-filter');
const {
  loginWithRealChrome,
  cancelActiveChromeLogin,
  forceSyncActiveChromeLogin
} = require('./chrome-login-bridge');
const { detectInstalledBrowsers } = require('./chromium-launcher');

app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled');
app.commandLine.appendSwitch('disable-features', 'DeviceBoundSessions,BoundSessionCredentials');
if (process.platform === 'darwin') {
  // Hindari hilangnya akses dekripsi Cookies di macOS Keychain saat aplikasi ad-hoc di-update atau restart
  app.commandLine.appendSwitch('use-mock-keychain');
}
app.userAgentFallback = getCleanBrowserUserAgent();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

const GMAIL_URL = 'https://mail.google.com/mail/u/0/';

let mainWindow = null;
let store = null;
let updater = null;

// Map<accountId, { view: WebContentsView, lastAccessed, unreadCount, isLoading, currentUrl, cssKeys }>
const activeViews = new Map();
const configuredSessions = new Set();

let currentAccountId = null;
let viewBounds = { x: 276, y: 52, width: 960, height: 700 };
let isModalOpen = false;
let isChromeLoginRunning = false;
let metricsTimer = null;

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

function getPartitionName(accountId) {
  return `persist:gmail-${accountId}`;
}

function parseGmailTitle(title) {
  let unreadCount = 0;
  let detectedEmail = null;

  if (typeof title === 'string') {
    const countMatch = title.match(/\((\d+)\)/);
    if (countMatch) {
      unreadCount = parseInt(countMatch[1], 10) || 0;
    }
    const emailMatch = title.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);
    if (emailMatch) {
      detectedEmail = emailMatch[1];
    }
  }
  return { unreadCount, detectedEmail };
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const loadedIds = Array.from(activeViews.keys());
  const unreadMap = {};
  for (const [id, entry] of activeViews.entries()) {
    unreadMap[id] = entry.unreadCount || 0;
  }

  mainWindow.webContents.send('state:sync', {
    accounts: store.getAccounts(),
    settings: store.getSettings(),
    activeAccountId: currentAccountId,
    loadedAccountIds: loadedIds,
    unreadMap,
    installedBrowsers: detectInstalledBrowsers(),
    isChromeLoginRunning
  });
}

function broadcastViewStatus(accountId) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (accountId !== currentAccountId) return;
  const entry = activeViews.get(accountId);
  if (!entry || entry.view.webContents.isDestroyed()) return;

  const wc = entry.view.webContents;
  const url = wc.getURL() || '';
  const needsLogin = url.includes('accounts.google.com') || url.includes('ServiceLogin');

  mainWindow.webContents.send('view:status', {
    accountId,
    url,
    needsLogin,
    isLoading: entry.isLoading,
    canGoBack: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
    canGoForward: wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward()
  });
}

function updateActiveViewBounds() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  for (const [id, entry] of activeViews.entries()) {
    if (entry.view.webContents.isDestroyed()) continue;
    if (id === currentAccountId && !isModalOpen) {
      entry.view.setVisible(true);
      entry.view.setBounds({
        x: Math.max(0, Math.round(viewBounds.x)),
        y: Math.max(0, Math.round(viewBounds.y)),
        width: Math.max(100, Math.round(viewBounds.width)),
        height: Math.max(100, Math.round(viewBounds.height))
      });
    } else {
      entry.view.setVisible(false);
    }
  }
}

function destroyView(accountId) {
  const entry = activeViews.get(accountId);
  if (!entry) return;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.contentView.removeChildView(entry.view);
    }
    if (!entry.view.webContents.isDestroyed()) {
      entry.view.webContents.close();
    }
  } catch (err) {
    console.error('[Main] Error destroying view:', err);
  }
  activeViews.delete(accountId);
}

function enforceMemoryLimit() {
  const maxViews = Math.max(1, Number(store.getSettings().maxActiveViews) || 5);
  if (activeViews.size <= maxViews) return;

  const candidates = Array.from(activeViews.entries())
    .filter(([id]) => id !== currentAccountId)
    .sort((a, b) => a[1].lastAccessed - b[1].lastAccessed);

  while (activeViews.size > maxViews && candidates.length > 0) {
    const [oldestId] = candidates.shift();
    destroyView(oldestId);
  }
}

function ensureAccountView(accountId) {
  if (activeViews.has(accountId)) {
    const entry = activeViews.get(accountId);
    entry.lastAccessed = Date.now();
    return entry;
  }

  const partition = getPartitionName(accountId);
  const ses = session.fromPartition(partition);

  if (!configuredSessions.has(partition)) {
    configureSession(ses, () => store.getSettings());
    configuredSessions.add(partition);
  }

  const view = new WebContentsView({
    webPreferences: {
      partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  });

  const wc = view.webContents;
  wc.setUserAgent(getCleanBrowserUserAgent());
  wc.setZoomFactor(store.getSettings().zoomFactor || 1.0);

  const entry = {
    view,
    lastAccessed: Date.now(),
    unreadCount: 0,
    isLoading: true,
    currentUrl: GMAIL_URL,
    cssKeys: { blockMediaKey: null, textOnlyKey: null }
  };

  activeViews.set(accountId, entry);
  mainWindow.contentView.addChildView(view);

  wc.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase();
      if (host === 'mail.google.com') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 720,
            height: 680,
            autoHideMenuBar: true,
            webPreferences: {
              partition,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true
            }
          }
        };
      }
    } catch {}
    shell.openExternal(url);
    return { action: 'deny' };
  });

  wc.on('did-start-loading', () => {
    entry.isLoading = true;
    broadcastViewStatus(accountId);
  });

  wc.on('did-stop-loading', () => {
    entry.isLoading = false;
    entry.currentUrl = wc.getURL();
    applyLightweightCSS(wc, entry.cssKeys, store.getSettings());
    broadcastViewStatus(accountId);
  });

  wc.on('dom-ready', () => {
    applyLightweightCSS(wc, entry.cssKeys, store.getSettings());
  });

  wc.on('did-navigate', () => {
    entry.currentUrl = wc.getURL();
    broadcastViewStatus(accountId);
  });

  wc.on('did-navigate-in-page', () => {
    entry.currentUrl = wc.getURL();
    applyLightweightCSS(wc, entry.cssKeys, store.getSettings());
    broadcastViewStatus(accountId);
  });

  wc.on('did-fail-load', (_event, errorCode) => {
    if (errorCode === -3) return;
    entry.isLoading = false;
    broadcastViewStatus(accountId);
  });

  wc.on('render-process-gone', () => {
    entry.isLoading = false;
    broadcastViewStatus(accountId);
  });

  wc.on('page-title-updated', (_event, title) => {
    const { unreadCount, detectedEmail } = parseGmailTitle(title);
    let changed = false;

    if (entry.unreadCount !== unreadCount) {
      entry.unreadCount = unreadCount;
      changed = true;
    }

    const acc = store.getAccount(accountId);
    if (acc && !acc.email && detectedEmail) {
      store.updateAccount(accountId, { email: detectedEmail });
      changed = true;
    }

    if (changed) {
      broadcastState();
    }
  });

  wc.on('context-menu', (_event, params) => {
    const menuItems = [];
    if (params.linkURL) {
      menuItems.push({
        label: 'Buka Link di Browser Eksternal',
        click: () => shell.openExternal(params.linkURL)
      });
      menuItems.push({
        label: 'Salin Alamat Link',
        click: () => {
          const { clipboard } = require('electron');
          clipboard.writeText(params.linkURL);
        }
      });
      menuItems.push({ type: 'separator' });
    }
    if (params.selectionText) {
      menuItems.push({ role: 'copy', label: 'Salin' });
    }
    if (params.isEditable) {
      menuItems.push({ role: 'cut', label: 'Potong' });
      menuItems.push({ role: 'paste', label: 'Tempel' });
      menuItems.push({ role: 'selectAll', label: 'Pilih Semua' });
    }
    menuItems.push({ type: 'separator' });
    menuItems.push({
      label: 'Muat Ulang Halaman',
      click: () => wc.reload()
    });
    Menu.buildFromTemplate(menuItems).popup({ window: mainWindow });
  });

  wc.loadURL(GMAIL_URL);
  enforceMemoryLimit();
  return entry;
}

function selectAccount(accountId) {
  const acc = store.getAccount(accountId);
  if (!acc) {
    currentAccountId = null;
    updateActiveViewBounds();
    broadcastState();
    return null;
  }

  currentAccountId = accountId;
  store.updateAccount(accountId, { lastOpened: Date.now() });
  store.setLastActiveAccountId(accountId);

  ensureAccountView(accountId);
  updateActiveViewBounds();
  broadcastState();
  broadcastViewStatus(accountId);
  return acc;
}

async function applySettingsToAllViews(prevSettings, newSettings) {
  const mediaToggledOffToOn = prevSettings.blockMedia && !newSettings.blockMedia;
  const textToggledOff = prevSettings.textOnlyMode && !newSettings.textOnlyMode;

  for (const [id, entry] of activeViews.entries()) {
    if (entry.view.webContents.isDestroyed()) continue;
    const wc = entry.view.webContents;
    wc.setZoomFactor(newSettings.zoomFactor || 1.0);
    await applyLightweightCSS(wc, entry.cssKeys, newSettings);

    if (id === currentAccountId && (mediaToggledOffToOn || textToggledOff)) {
      wc.reload();
    }
  }
  enforceMemoryLimit();
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 920,
    minHeight: 600,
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

  const syncBoundsSoon = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:resized');
    }
    updateActiveViewBounds();
  };

  mainWindow.on('resize', syncBoundsSoon);
  mainWindow.on('maximize', syncBoundsSoon);
  mainWindow.on('unmaximize', syncBoundsSoon);
  mainWindow.on('enter-full-screen', syncBoundsSoon);
  mainWindow.on('leave-full-screen', syncBoundsSoon);

  mainWindow.on('closed', () => {
    if (metricsTimer) {
      clearInterval(metricsTimer);
      metricsTimer = null;
    }
    for (const id of Array.from(activeViews.keys())) {
      destroyView(id);
    }
    mainWindow = null;
  });

  mainWindow.webContents.on('did-finish-load', () => {
    broadcastState();
    startMetricsMonitor();
    mainWindow.webContents.send('app:metrics', collectAppMetrics());
    const lastId = store.getLastActiveAccountId();
    if (lastId && store.getAccount(lastId)) {
      selectAccount(lastId);
    }
    setTimeout(() => {
      if (updater) updater.checkForUpdates(true);
    }, 4000);
    setInterval(() => {
      if (updater) updater.checkForUpdates(true);
    }, 6 * 60 * 60 * 1000);
  });
}

function registerIpcHandlers() {
  ipcMain.handle('accounts:list', () => ({
    accounts: store.getAccounts(),
    settings: store.getSettings(),
    activeAccountId: currentAccountId,
    loadedAccountIds: Array.from(activeViews.keys()),
    installedBrowsers: detectInstalledBrowsers(),
    isChromeLoginRunning
  }));

  ipcMain.handle('accounts:add', (_event, payload) => {
    const acc = store.addAccount(payload || {});
    selectAccount(acc.id);
    return acc;
  });

  ipcMain.handle('accounts:bulk-add', (_event, { rawText, defaultGroup }) => {
    const added = store.bulkAddAccounts(rawText, defaultGroup);
    if (!currentAccountId && added.length > 0) {
      selectAccount(added[0].id);
    } else {
      broadcastState();
    }
    return { count: added.length, accounts: added };
  });

  ipcMain.handle('accounts:update', (_event, { id, patch }) => {
    const updated = store.updateAccount(id, patch || {});
    broadcastState();
    return updated;
  });

  ipcMain.handle('accounts:delete', async (_event, { id, clearSession }) => {
    destroyView(id);
    if (clearSession) {
      try {
        const ses = session.fromPartition(getPartitionName(id));
        await ses.clearStorageData();
        await ses.clearCache();
      } catch (err) {
        console.error('[Main] Failed clearing session:', err);
      }
    }
    const ok = store.deleteAccount(id);
    if (currentAccountId === id) {
      const next = store.getAccounts()[0];
      if (next) {
        selectAccount(next.id);
      } else {
        currentAccountId = null;
        updateActiveViewBounds();
      }
    }
    broadcastState();
    return ok;
  });

  ipcMain.handle('accounts:bulk-update', (_event, { ids, patch }) => {
    const count = store.bulkUpdateAccounts(ids, patch || {});
    broadcastState();
    return { count };
  });

  ipcMain.handle('accounts:bulk-delete', async (_event, { ids, clearSession }) => {
    if (!Array.isArray(ids) || ids.length === 0) return { count: 0 };
    for (const id of ids) {
      destroyView(id);
      if (clearSession) {
        try {
          const ses = session.fromPartition(getPartitionName(id));
          await ses.clearStorageData();
          await ses.clearCache();
        } catch {}
      }
    }
    const count = store.bulkDeleteAccounts(ids);
    if (ids.includes(currentAccountId)) {
      const next = store.getAccounts()[0];
      if (next) {
        selectAccount(next.id);
      } else {
        currentAccountId = null;
        updateActiveViewBounds();
      }
    }
    broadcastState();
    return { count };
  });

  ipcMain.handle('accounts:bulk-hibernate', (_event, { ids }) => {
    if (!Array.isArray(ids)) return { count: 0 };
    let count = 0;
    for (const id of ids) {
      if (activeViews.has(id)) {
        if (id === currentAccountId) currentAccountId = null;
        destroyView(id);
        count++;
      }
    }
    updateActiveViewBounds();
    broadcastState();
    return { count };
  });

  ipcMain.handle('accounts:select', (_event, id) => selectAccount(id));

  // 1-Click Chrome Login -> Auto-import cookies ke dalam WebContentsView aplikasi!
  ipcMain.handle('accounts:chrome-login', async (_event, accountId) => {
    const targetId = accountId || currentAccountId;
    if (!targetId) return { ok: false, error: 'Pilih akun terlebih dahulu.' };
    if (isChromeLoginRunning) return { ok: false, error: 'Proses login Chrome sedang berjalan.' };

    isChromeLoginRunning = true;
    broadcastState();

    try {
      const partition = getPartitionName(targetId);
      const ses = session.fromPartition(partition);
      const settings = store.getSettings();

      const winContent = mainWindow.getContentBounds();
      const targetBounds = {
        x: winContent.x + viewBounds.x,
        y: winContent.y + viewBounds.y,
        width: viewBounds.width,
        height: viewBounds.height
      };

      const res = await loginWithRealChrome({
        accountId: targetId,
        ses,
        windowBounds: targetBounds,
        onStatus: (msg) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('chrome-login:status', msg);
          }
        }
      });

      if (res.ok) {
        const entry = ensureAccountView(targetId);
        if (entry && !entry.view.webContents.isDestroyed()) {
          entry.view.webContents.loadURL(GMAIL_URL);
        }
        selectAccount(targetId);
      }
      return res;
    } finally {
      isChromeLoginRunning = false;
      broadcastState();
    }
  });

  ipcMain.handle('accounts:chrome-login-sync', () => forceSyncActiveChromeLogin());

  ipcMain.handle('accounts:chrome-login-cancel', () => {
    cancelActiveChromeLogin();
    isChromeLoginRunning = false;
    broadcastState();
    return true;
  });

  ipcMain.handle('accounts:hibernate', (_event, id) => {
    if (id === currentAccountId) {
      currentAccountId = null;
    }
    destroyView(id);
    updateActiveViewBounds();
    broadcastState();
    return true;
  });

  ipcMain.handle('accounts:hibernate-all', () => {
    let count = 0;
    for (const id of Array.from(activeViews.keys())) {
      if (id !== currentAccountId) {
        destroyView(id);
        count++;
      }
    }
    broadcastState();
    return { hibernated: count };
  });

  ipcMain.handle('accounts:export', async () => {
    isModalOpen = true;
    updateActiveViewBounds();
    try {
      const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Daftar Akun VIC GMAIL',
        defaultPath: `vic-gmail-backup-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });
      if (canceled || !filePath) return { canceled: true };
      fs.writeFileSync(filePath, JSON.stringify(store.exportData(), null, 2), 'utf-8');
      return { canceled: false, filePath };
    } finally {
      isModalOpen = false;
      updateActiveViewBounds();
    }
  });

  ipcMain.handle('accounts:import', async () => {
    isModalOpen = true;
    updateActiveViewBounds();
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
    } finally {
      isModalOpen = false;
      updateActiveViewBounds();
    }
  });

  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('settings:update', async (_event, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});
    await applySettingsToAllViews(prev, next);
    broadcastState();
    return next;
  });

  ipcMain.handle('nav:action', (_event, action) => {
    if (!currentAccountId) return false;
    const entry = activeViews.get(currentAccountId);
    if (!entry || entry.view.webContents.isDestroyed()) return false;
    const wc = entry.view.webContents;

    switch (action) {
      case 'back':
        if (wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack()) {
          wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack();
        }
        break;
      case 'forward':
        if (wc.navigationHistory ? wc.navigationHistory.canGoForward() : wc.canGoForward()) {
          wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward();
        }
        break;
      case 'reload':
        wc.reload();
        break;
      case 'home':
        wc.loadURL(GMAIL_URL);
        break;
    }
    return true;
  });

  ipcMain.on('ui:set-layout', (_event, bounds) => {
    if (bounds && typeof bounds.width === 'number') {
      viewBounds = bounds;
      updateActiveViewBounds();
    }
  });

  ipcMain.on('ui:set-modal-open', (_event, open) => {
    isModalOpen = Boolean(open);
    updateActiveViewBounds();
  });

  ipcMain.handle('app:open-data-folder', () => {
    shell.openPath(app.getPath('userData'));
    return app.getPath('userData');
  });

  ipcMain.handle('dialog:confirm', async (_event, { title, message, detail }) => {
    isModalOpen = true;
    updateActiveViewBounds();
    try {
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
    } finally {
      isModalOpen = false;
      updateActiveViewBounds();
    }
  });

  ipcMain.handle('app:get-stats', () => ({
    totalAccounts: store.getAccounts().length,
    activeViewsCount: activeViews.size,
    maxActiveViews: store.getSettings().maxActiveViews,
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
