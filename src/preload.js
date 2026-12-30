const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vicGmail', {
  // Accounts
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: (payload) => ipcRenderer.invoke('accounts:add', payload),
  bulkAddAccounts: (payload) => ipcRenderer.invoke('accounts:bulk-add', payload),
  updateAccount: (id, patch) => ipcRenderer.invoke('accounts:update', { id, patch }),
  deleteAccount: (id, clearSession) => ipcRenderer.invoke('accounts:delete', { id, clearSession }),
  bulkUpdateAccounts: (ids, patch) => ipcRenderer.invoke('accounts:bulk-update', { ids, patch }),
  bulkDeleteAccounts: (ids, clearSession) => ipcRenderer.invoke('accounts:bulk-delete', { ids, clearSession }),
  bulkHibernateAccounts: (ids) => ipcRenderer.invoke('accounts:bulk-hibernate', { ids }),
  selectAccount: (id) => ipcRenderer.invoke('accounts:select', id),
  chromeLogin: (id) => ipcRenderer.invoke('accounts:chrome-login', id),
  chromeLoginSyncNow: () => ipcRenderer.invoke('accounts:chrome-login-sync'),
  chromeLoginCancel: () => ipcRenderer.invoke('accounts:chrome-login-cancel'),
  hibernateAccount: (id) => ipcRenderer.invoke('accounts:hibernate', id),
  hibernateAllInactive: () => ipcRenderer.invoke('accounts:hibernate-all'),
  exportAccounts: () => ipcRenderer.invoke('accounts:export'),
  importAccounts: () => ipcRenderer.invoke('accounts:import'),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

  // Navigation for embedded Gmail view
  navAction: (action) => ipcRenderer.invoke('nav:action', action),

  // Layout & modal sync with WebContentsView
  setLayout: (bounds) => ipcRenderer.send('ui:set-layout', bounds),
  setModalOpen: (isOpen) => ipcRenderer.send('ui:set-modal-open', isOpen),

  // App utilities
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  getStats: () => ipcRenderer.invoke('app:get-stats'),
  confirmDialog: (payload) => ipcRenderer.invoke('dialog:confirm', payload),

  // Auto-Updater
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdaterEvent: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('updater:event', handler);
    return () => ipcRenderer.removeListener('updater:event', handler);
  },

  // Events from Main
  onStateSync: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('state:sync', handler);
    return () => ipcRenderer.removeListener('state:sync', handler);
  },
  onViewStatus: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('view:status', handler);
    return () => ipcRenderer.removeListener('view:status', handler);
  },
  onWindowResized: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('window:resized', handler);
    return () => ipcRenderer.removeListener('window:resized', handler);
  },
  onChromeLoginStatus: (cb) => {
    const handler = (_event, msg) => cb(msg);
    ipcRenderer.on('chrome-login:status', handler);
    return () => ipcRenderer.removeListener('chrome-login:status', handler);
  },
  onAppMetrics: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('app:metrics', handler);
    return () => ipcRenderer.removeListener('app:metrics', handler);
  }
});
