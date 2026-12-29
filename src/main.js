const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog
} = require('electron');
const { Store } = require('./store');
const { AutoUpdater } = require('./updater');
const {
  ChromiumLauncher,
  detectInstalledBrowsers,
  getProfilesRoot
} = require('./chromium-launcher');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let store = null;
let updater = null;
let launcher = null;
let currentAccountId = null;

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const installedBrowsers = detectInstalledBrowsers();
  const settings = store.getSettings();
  const activeBrowser = launcher.resolveBrowser(settings.browserPath);

  mainWindow.webContents.send('state:sync', {
    accounts: store.getAccounts(),
    settings,
    activeAccountId: currentAccountId,
    loadedAccountIds: launcher.getRunningAccountIds(),
    installedBrowsers,
    activeBrowserName: activeBrowser ? activeBrowser.name : null
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 820,
    minHeight: 560,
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
    mainWindow = null;
  });

  mainWindow.webContents.on('did-finish-load', () => {
    broadcastState();
    const lastId = store.getLastActiveAccountId();
    if (lastId && store.getAccount(lastId)) {
      currentAccountId = lastId;
      broadcastState();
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
  ipcMain.handle('accounts:list', () => {
    const installedBrowsers = detectInstalledBrowsers();
    const settings = store.getSettings();
    const activeBrowser = launcher.resolveBrowser(settings.browserPath);
    return {
      accounts: store.getAccounts(),
      settings,
      activeAccountId: currentAccountId,
      loadedAccountIds: launcher.getRunningAccountIds(),
      installedBrowsers,
      activeBrowserName: activeBrowser ? activeBrowser.name : null
    };
  });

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

  ipcMain.handle('accounts:delete', (_event, { id, clearSession }) => {
    if (clearSession) {
      launcher.deleteProfileData(id);
    } else {
      launcher.closeAccount(id);
    }
    const ok = store.deleteAccount(id);
    if (currentAccountId === id) {
      const next = store.getAccounts()[0];
      currentAccountId = next ? next.id : null;
      store.setLastActiveAccountId(currentAccountId);
    }
    broadcastState();
    return ok;
  });

  ipcMain.handle('accounts:select', (_event, id) => {
    const acc = store.getAccount(id);
    if (!acc) return null;
    currentAccountId = id;
    store.setLastActiveAccountId(id);
    broadcastState();
    return acc;
  });

  ipcMain.handle('accounts:launch', (_event, id) => {
    const acc = store.getAccount(id);
    if (!acc) return { ok: false, error: 'Akun tidak ditemukan' };
    currentAccountId = id;
    store.updateAccount(id, { lastOpened: Date.now() });
    store.setLastActiveAccountId(id);
    const res = launcher.launchAccount(acc, store.getSettings());
    broadcastState();
    return res;
  });

  ipcMain.handle('accounts:hibernate', (_event, id) => {
    launcher.closeAccount(id);
    broadcastState();
    return true;
  });

  ipcMain.handle('accounts:hibernate-all', () => {
    const count = launcher.closeAll(null);
    broadcastState();
    return { hibernated: count };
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

  ipcMain.handle('settings:get', () => store.getSettings());

  ipcMain.handle('settings:update', (_event, patch) => {
    const next = store.updateSettings(patch || {});
    launcher.syncAllProfiles(store.getAccounts(), next);
    broadcastState();
    return next;
  });

  ipcMain.handle('app:open-data-folder', () => {
    const dir = getProfilesRoot();
    shell.openPath(dir);
    return dir;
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
    activeViewsCount: launcher.getRunningAccountIds().length,
    userDataPath: getProfilesRoot(),
    platform: process.platform,
    appVersion: app.getVersion(),
    installedBrowsers: detectInstalledBrowsers()
  }));

  ipcMain.handle('updater:check', () => updater.checkForUpdates(false));
  ipcMain.handle('updater:download', () => updater.downloadUpdate());
  ipcMain.handle('updater:install', () => updater.installDownloadedUpdate());
}

if (gotLock) {
  app.whenReady().then(() => {
    store = new Store();
    launcher = new ChromiumLauncher(() => broadcastState());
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
