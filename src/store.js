const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');

const DEFAULT_COLORS = [
  '#ea4335', '#fbbc04', '#34a853', '#4285f4',
  '#ab47bc', '#00acc1', '#ff7043', '#5c6bc0',
  '#ec407a', '#26a69a', '#8d6e63', '#78909c'
];

const DEFAULT_SETTINGS = {
  blockMedia: true,        // Default OFF untuk gambar & video (hemat RAM & kuota)
  textOnlyMode: true,      // Default ON untuk mode teks saja (strip HTML berat)
  maxActiveViews: 5,       // Maksimal akun aktif di RAM bersamaan
  sidebarWidth: 276,
  sidebarCollapsed: false,
  zoomFactor: 1.0,
  googleClientId: '',
  googleClientSecret: ''
};

class Store {
  constructor() {
    this.dataPath = path.join(app.getPath('userData'), 'vic-gmail-data.json');
    this.data = this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.dataPath)) {
        const raw = fs.readFileSync(this.dataPath, 'utf-8');
        const parsed = JSON.parse(raw);
        return {
          accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
          lastActiveAccountId: parsed.lastActiveAccountId || null
        };
      }
    } catch (err) {
      console.error('[Store] Failed to load data file:', err);
    }
    return {
      accounts: [],
      settings: { ...DEFAULT_SETTINGS },
      lastActiveAccountId: null
    };
  }

  _save() {
    try {
      const dir = path.dirname(this.dataPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tmpPath = this.dataPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.dataPath);
    } catch (err) {
      console.error('[Store] Failed to save data file:', err);
    }
  }

  getAccounts() {
    return this.data.accounts;
  }

  getAccount(id) {
    return this.data.accounts.find((a) => a.id === id) || null;
  }

  addAccount({
    name,
    email = '',
    appPassword = '',
    authType = 'password',
    refreshToken = '',
    accessToken = '',
    tokenExpiresAt = 0,
    group = 'Umum',
    color = '',
    notes = ''
  }) {
    const id = crypto.randomBytes(6).toString('hex');
    const pickedColor =
      color || DEFAULT_COLORS[this.data.accounts.length % DEFAULT_COLORS.length];
    const cleanEmail = (email || '').trim();
    const cleanPass = String(appPassword || '').replace(/\s+/g, '').trim();
    const cleanName = (name || '').trim() || cleanEmail.split('@')[0] || `Gmail #${this.data.accounts.length + 1}`;

    const account = {
      id,
      name: cleanName,
      email: cleanEmail,
      appPassword: cleanPass,
      authType: refreshToken ? 'oauth2' : authType || 'password',
      refreshToken: refreshToken || '',
      accessToken: accessToken || '',
      tokenExpiresAt: Number(tokenExpiresAt) || 0,
      group: (group || 'Umum').trim() || 'Umum',
      color: pickedColor,
      pinned: false,
      notes: (notes || '').trim(),
      createdAt: Date.now(),
      lastOpened: null
    };

    this.data.accounts.push(account);
    this._save();
    return account;
  }

  bulkAddAccounts(rawText, defaultGroup = 'Umum') {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const added = [];
    for (const line of lines) {
      // Format yang didukung:
      // 1) email@gmail.com | xxxx xxxx xxxx xxxx
      // 2) email@gmail.com:xxxxxxxxxxxxxxxx
      // 3) Nama | email@gmail.com | xxxx xxxx xxxx xxxx
      // 4) Nama | email@gmail.com | xxxx xxxx xxxx xxxx | Grup
      // 5) email@gmail.com (App Password bisa diisi nanti)
      let name = '';
      let email = '';
      let appPassword = '';
      let group = defaultGroup || 'Umum';

      const sep = line.includes('|')
        ? '|'
        : line.includes(';')
        ? ';'
        : line.includes(',')
        ? ','
        : line.includes(':')
        ? ':'
        : null;

      if (sep) {
        const parts = line.split(sep).map((p) => p.trim()).filter(Boolean);
        if (parts.length === 1) {
          if (parts[0].includes('@')) {
            email = parts[0];
            name = parts[0].split('@')[0];
          } else {
            name = parts[0];
          }
        } else if (parts.length === 2) {
          if (parts[0].includes('@')) {
            email = parts[0];
            appPassword = parts[1];
            name = email.split('@')[0];
          } else {
            name = parts[0];
            email = parts[1];
          }
        } else if (parts.length === 3) {
          if (parts[0].includes('@')) {
            email = parts[0];
            appPassword = parts[1];
            group = parts[2] || group;
            name = email.split('@')[0];
          } else {
            name = parts[0];
            email = parts[1];
            appPassword = parts[2];
          }
        } else if (parts.length >= 4) {
          name = parts[0];
          email = parts[1];
          appPassword = parts[2];
          group = parts[3] || group;
        }
      } else {
        if (line.includes('@')) {
          email = line;
          name = line.split('@')[0];
        } else {
          name = line;
        }
      }

      added.push(this.addAccount({ name, email, appPassword, group }));
    }
    return added;
  }

  updateAccount(id, patch) {
    const idx = this.data.accounts.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    const allowed = [
      'name',
      'email',
      'appPassword',
      'authType',
      'refreshToken',
      'accessToken',
      'tokenExpiresAt',
      'group',
      'color',
      'pinned',
      'notes',
      'lastOpened'
    ];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        this.data.accounts[idx][key] =
          key === 'appPassword'
            ? String(patch[key] || '').replace(/\s+/g, '').trim()
            : patch[key];
      }
    }
    this._save();
    return this.data.accounts[idx];
  }

  deleteAccount(id) {
    const idx = this.data.accounts.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    this.data.accounts.splice(idx, 1);
    if (this.data.lastActiveAccountId === id) {
      this.data.lastActiveAccountId = this.data.accounts[0]?.id || null;
    }
    this._save();
    return true;
  }

  bulkUpdateAccounts(ids, patch) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const idSet = new Set(ids);
    const allowed = ['group', 'color', 'pinned', 'notes'];
    let count = 0;
    for (const acc of this.data.accounts) {
      if (!idSet.has(acc.id)) continue;
      for (const key of allowed) {
        if (patch[key] !== undefined && patch[key] !== '') {
          acc[key] = patch[key];
        }
      }
      if (typeof patch.pinned === 'boolean') {
        acc.pinned = patch.pinned;
      }
      count++;
    }
    if (count > 0) this._save();
    return count;
  }

  bulkDeleteAccounts(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return 0;
    const idSet = new Set(ids);
    const before = this.data.accounts.length;
    this.data.accounts = this.data.accounts.filter((a) => !idSet.has(a.id));
    const removed = before - this.data.accounts.length;
    if (idSet.has(this.data.lastActiveAccountId)) {
      this.data.lastActiveAccountId = this.data.accounts[0]?.id || null;
    }
    if (removed > 0) this._save();
    return removed;
  }

  getSettings() {
    return { ...this.data.settings };
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this._save();
    return this.getSettings();
  }

  getLastActiveAccountId() {
    return this.data.lastActiveAccountId;
  }

  setLastActiveAccountId(id) {
    this.data.lastActiveAccountId = id;
    this._save();
  }

  exportData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      accounts: this.data.accounts,
      settings: this.data.settings
    };
  }

  importAccounts(accountsArray) {
    if (!Array.isArray(accountsArray)) return 0;
    const existingIds = new Set(this.data.accounts.map((a) => a.id));
    let count = 0;
    for (const item of accountsArray) {
      if (!item || typeof item !== 'object') continue;
      if (item.id && existingIds.has(item.id)) continue;
      this.addAccount({
        name: item.name || '',
        email: item.email || '',
        appPassword: item.appPassword || '',
        group: item.group || 'Umum',
        color: item.color || '',
        notes: item.notes || ''
      });
      count++;
    }
    return count;
  }
}

module.exports = { Store, DEFAULT_COLORS, DEFAULT_SETTINGS };
