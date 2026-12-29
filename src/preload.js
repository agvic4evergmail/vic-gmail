const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vicGmail', {
  // Accounts
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: (payload) => ipcRenderer.invoke('accounts:add', payload),
  bulkAddAccounts: (payload) => ipcRenderer.invoke('accounts:bulk-add', payload),
  updateAccount: (id, patch) => ipcRenderer.invoke('accounts:update', { id, patch }),
  deleteAccount: (id, clearSession) => ipcRenderer.invoke('accounts:delete', { id, clearSession }),
  selectAccount: (id) => ipcRenderer.invoke('accounts:select', id),
  launchAccount: (id) => ipcRenderer.invoke('accounts:launch', id),
  hibernateAccount: (id) => ipcRenderer.invoke('accounts:hibernate', id),
  hibernateAllInactive: () => ipcRenderer.invoke('accounts:hibernate-all'),
  exportAccounts: () => ipcRenderer.invoke('accounts:export'),
  importAccounts: () => ipcRenderer.invoke('accounts:import'),

  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),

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
  }
});
