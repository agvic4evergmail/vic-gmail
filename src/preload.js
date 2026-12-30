const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vicGmail', {
  // Accounts
  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addAccount: (payload) => ipcRenderer.invoke('accounts:add', payload),
  bulkAddAccounts: (payload) => ipcRenderer.invoke('accounts:bulk-add', payload),
  updateAccount: (id, patch) => ipcRenderer.invoke('accounts:update', { id, patch }),
  deleteAccount: (id) => ipcRenderer.invoke('accounts:delete', { id }),
  bulkUpdateAccounts: (ids, patch) => ipcRenderer.invoke('accounts:bulk-update', { ids, patch }),
  bulkDeleteAccounts: (ids) => ipcRenderer.invoke('accounts:bulk-delete', { ids }),
  selectAccount: (id) => ipcRenderer.invoke('accounts:select', id),
  exportAccounts: () => ipcRenderer.invoke('accounts:export'),
  importAccounts: () => ipcRenderer.invoke('accounts:import'),

  // Google OAuth2 (Sign in with Google — tanpa 2FA & tanpa App Password)
  googleOAuthLogin: (payload) => ipcRenderer.invoke('oauth:google-login', payload),

  // Gmail IMAP & SMTP
  testMailConnection: (email, appPassword) =>
    ipcRenderer.invoke('mail:test', { email, appPassword }),
  listFolders: (accountId) => ipcRenderer.invoke('mail:folders', { accountId }),
  fetchMessages: (payload) => ipcRenderer.invoke('mail:messages', payload),
  fetchMessageBody: (accountId, mailbox, uid) =>
    ipcRenderer.invoke('mail:body', { accountId, mailbox, uid }),
  deleteMessage: (accountId, mailbox, uid) =>
    ipcRenderer.invoke('mail:delete', { accountId, mailbox, uid }),
  sendEmail: (payload) => ipcRenderer.invoke('mail:send', payload),

  // Settings & Utilities
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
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

  // Events
  onStateSync: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('state:sync', handler);
    return () => ipcRenderer.removeListener('state:sync', handler);
  },
  onAppMetrics: (cb) => {
    const handler = (_event, data) => cb(data);
    ipcRenderer.on('app:metrics', handler);
    return () => ipcRenderer.removeListener('app:metrics', handler);
  }
});
