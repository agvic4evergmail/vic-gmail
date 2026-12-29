const state = {
  accounts: [],
  settings: {
    blockMedia: true,
    textOnlyMode: true,
    sidebarCollapsed: false,
    browserPath: ''
  },
  activeAccountId: null,
  loadedAccountIds: [],
  installedBrowsers: [],
  activeBrowserName: null,
  searchQuery: '',
  groupFilter: 'ALL'
};

// DOM elements
const sidebarEl = document.getElementById('sidebar');
const accountListEl = document.getElementById('account-list');
const accountCountLabel = document.getElementById('account-count-label');
const searchInput = document.getElementById('search-input');
const groupFilterEl = document.getElementById('group-filter');
const ramStatusText = document.getElementById('ram-status-text');
const emptyState = document.getElementById('empty-state');
const accountDashboard = document.getElementById('account-dashboard');

const browserEngineName = document.getElementById('browser-engine-name');
const btnToggleMedia = document.getElementById('toggle-media');
const toggleMediaState = document.getElementById('toggle-media-state');
const btnToggleTextOnly = document.getElementById('toggle-text-only');
const toggleTextOnlyState = document.getElementById('toggle-text-only-state');

const dashAvatar = document.getElementById('dash-avatar');
const dashName = document.getElementById('dash-name');
const dashGroup = document.getElementById('dash-group');
const dashEmail = document.getElementById('dash-email');
const dashStatus = document.getElementById('dash-status');
const dashNotes = document.getElementById('dash-notes');
const chipBrowser = document.getElementById('chip-browser');
const chipMedia = document.getElementById('chip-media');
const chipText = document.getElementById('chip-text');
const btnLaunchGmail = document.getElementById('btn-launch-gmail');
const btnCloseGmail = document.getElementById('btn-close-gmail');
const btnDashPin = document.getElementById('btn-dash-pin');

const browserSelectEl = document.getElementById('set-browser-select');
const toastEl = document.getElementById('toast');

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3000);
}

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close')));
});

document.querySelectorAll('.modal-overlay').forEach((overlay) => {
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal(overlay.id);
  });
});

function renderGroups() {
  const groups = Array.from(new Set(state.accounts.map((a) => a.group || 'Umum'))).sort();
  const prev = state.groupFilter;
  groupFilterEl.innerHTML = `<option value="ALL">Semua Grup (${state.accounts.length})</option>`;
  for (const g of groups) {
    const count = state.accounts.filter((a) => (a.group || 'Umum') === g).length;
    const opt = document.createElement('option');
    opt.value = g;
    opt.textContent = `${g} (${count})`;
    groupFilterEl.appendChild(opt);
  }
  if (prev === 'ALL' || groups.includes(prev)) {
    groupFilterEl.value = prev;
  } else {
    state.groupFilter = 'ALL';
    groupFilterEl.value = 'ALL';
  }
}

function renderBrowserSelect() {
  const prev = state.settings.browserPath || '';
  browserSelectEl.innerHTML = '<option value="">Otomatis (Disarankan)</option>';
  for (const b of state.installedBrowsers) {
    const opt = document.createElement('option');
    opt.value = b.path;
    opt.textContent = b.name;
    browserSelectEl.appendChild(opt);
  }
  browserSelectEl.value = prev;
}

function renderAccounts() {
  const q = state.searchQuery.trim().toLowerCase();
  const runningSet = new Set(state.loadedAccountIds);

  const filtered = state.accounts
    .filter((a) => {
      if (state.groupFilter !== 'ALL' && (a.group || 'Umum') !== state.groupFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (a.name || '').toLowerCase().includes(q) ||
        (a.email || '').toLowerCase().includes(q) ||
        (a.group || '').toLowerCase().includes(q) ||
        (a.notes || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.pinned && !b.pinned) return -1;
      if (!a.pinned && b.pinned) return 1;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });

  accountCountLabel.textContent = `${state.accounts.length} akun tersimpan`;
  ramStatusText.textContent = `Terbuka: ${state.loadedAccountIds.length}`;

  accountListEl.innerHTML = '';

  if (filtered.length === 0) {
    accountListEl.innerHTML = `<div class="list-empty">${
      state.accounts.length === 0
        ? 'Belum ada akun.<br/>Klik <b>+ Tambah</b> atau <b>+ Import Banyak</b>.'
        : 'Tidak ada akun yang cocok dengan pencarian.'
    }</div>`;
    return;
  }

  const frag = document.createDocumentFragment();
  for (const acc of filtered) {
    const isActive = acc.id === state.activeAccountId;
    const isRunning = runningSet.has(acc.id);

    const item = document.createElement('div');
    item.className = `account-item${isActive ? ' active' : ''}`;
    item.dataset.id = acc.id;

    const initial = (acc.name || acc.email || 'G').trim().charAt(0).toUpperCase();

    item.innerHTML = `
      <div class="acc-avatar" style="background:${acc.color || '#ea4335'}">
        ${initial}
        ${isRunning ? '<span class="acc-loaded-dot" title="Jendela Gmail sedang terbuka"></span>' : ''}
      </div>
      <div class="acc-info">
        <div class="acc-top-row">
          ${acc.pinned ? '<span class="acc-pin">📌</span>' : ''}
          <span class="acc-name"></span>
        </div>
        <div class="acc-email"></div>
      </div>
      <div class="acc-right">
        <div class="acc-hover-actions">
          <button class="mini-btn" data-act="launch" title="Buka Gmail di Chromium">🚀</button>
          ${isRunning ? '<button class="mini-btn" data-act="sleep" title="Tutup Jendela">💤</button>' : ''}
          <button class="mini-btn" data-act="edit" title="Edit Akun">✏️</button>
          <button class="mini-btn" data-act="delete" title="Hapus Akun">🗑️</button>
        </div>
      </div>
    `;

    item.querySelector('.acc-name').textContent = acc.name;
    item.querySelector('.acc-email').textContent = acc.email || 'Klik 2x untuk buka & login Gmail';

    item.addEventListener('click', (e) => {
      const actionBtn = e.target.closest('[data-act]');
      if (actionBtn) {
        e.stopPropagation();
        handleAccountAction(actionBtn.getAttribute('data-act'), acc);
        return;
      }
      window.vicGmail.selectAccount(acc.id);
    });

    item.addEventListener('dblclick', () => {
      launchGmailAccount(acc);
    });

    frag.appendChild(item);
  }

  accountListEl.appendChild(frag);
}

async function launchGmailAccount(acc) {
  const res = await window.vicGmail.launchAccount(acc.id);
  if (res && res.ok) {
    showToast(`Membuka "${acc.name}" di ${res.browserName}...`);
  } else {
    showToast(res?.error || 'Gagal membuka browser Chromium.');
  }
}

async function handleAccountAction(act, acc) {
  if (act === 'launch') {
    await launchGmailAccount(acc);
  } else if (act === 'pin') {
    await window.vicGmail.updateAccount(acc.id, { pinned: !acc.pinned });
  } else if (act === 'edit') {
    document.getElementById('modal-account-title').textContent = 'Edit Akun Gmail';
    document.getElementById('acc-id').value = acc.id;
    document.getElementById('acc-name').value = acc.name || '';
    document.getElementById('acc-email').value = acc.email || '';
    document.getElementById('acc-group').value = acc.group || 'Umum';
    document.getElementById('acc-color').value = acc.color || '#ea4335';
    document.getElementById('acc-notes').value = acc.notes || '';
    openModal('modal-account');
  } else if (act === 'sleep') {
    await window.vicGmail.hibernateAccount(acc.id);
    showToast(`Jendela "${acc.name}" ditutup (RAM bebas, sesi login tetap aman)`);
  } else if (act === 'delete') {
    const ok = await window.vicGmail.confirmDialog({
      title: 'Hapus Akun Gmail',
      message: `Hapus akun "${acc.name}" dari daftar?`,
      detail: 'Folder profil & cookies login untuk akun ini juga akan dihapus dari penyimpanan lokal.'
    });
    if (ok) {
      await window.vicGmail.deleteAccount(acc.id, true);
      showToast(`Akun "${acc.name}" dihapus`);
    }
  }
}

function renderTopbarAndDashboard() {
  const s = state.settings;
  const engineLabel = state.activeBrowserName || 'Belum ada Chrome/Edge terdeteksi';

  sidebarEl.classList.toggle('collapsed', Boolean(s.sidebarCollapsed));
  browserEngineName.textContent = engineLabel;

  if (s.blockMedia) {
    btnToggleMedia.classList.add('is-lightweight');
    btnToggleMedia.classList.remove('is-full');
    toggleMediaState.textContent = 'OFF (Ringan)';
  } else {
    btnToggleMedia.classList.remove('is-lightweight');
    btnToggleMedia.classList.add('is-full');
    toggleMediaState.textContent = 'ON (Tampil)';
  }

  if (s.textOnlyMode) {
    btnToggleTextOnly.classList.add('is-lightweight');
    btnToggleTextOnly.classList.remove('is-full');
    toggleTextOnlyState.textContent = 'ON (Tulisan)';
  } else {
    btnToggleTextOnly.classList.remove('is-lightweight');
    btnToggleTextOnly.classList.add('is-full');
    toggleTextOnlyState.textContent = 'OFF (HTML)';
  }

  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (!active) {
    emptyState.classList.remove('hidden');
    accountDashboard.classList.add('hidden');
    return;
  }

  emptyState.classList.add('hidden');
  accountDashboard.classList.remove('hidden');

  const isRunning = state.loadedAccountIds.includes(active.id);
  dashAvatar.style.background = active.color || '#ea4335';
  dashAvatar.textContent = (active.name || active.email || 'G').trim().charAt(0).toUpperCase();
  dashName.textContent = active.name;
  dashGroup.textContent = active.group || 'Umum';
  dashEmail.textContent = active.email || 'Alamat email belum diisi (opsional)';
  dashStatus.textContent = isRunning
    ? `🟢 Sedang terbuka di ${engineLabel} — sesi tersimpan otomatis`
    : '⚪ Siap dibuka — sesi login tersimpan permanen (anti-logout)';

  if (active.notes) {
    dashNotes.textContent = `📝 ${active.notes}`;
    dashNotes.classList.remove('hidden');
  } else {
    dashNotes.classList.add('hidden');
  }

  chipBrowser.textContent = `🌐 Engine: ${engineLabel}`;
  chipMedia.textContent = s.blockMedia ? '🖼️ Gambar/Video: OFF (Ringan)' : '🖼️ Gambar/Video: ON (Tampil)';
  chipText.textContent = s.textOnlyMode ? '📄 Mode Teks Saja: ON' : '📄 Mode Teks Saja: OFF (HTML)';

  btnLaunchGmail.textContent = isRunning
    ? `🚀 Buka / Tambah Jendela di ${engineLabel}`
    : `🚀 Buka Gmail di ${engineLabel}`;
  btnCloseGmail.classList.toggle('hidden', !isRunning);
  btnDashPin.textContent = active.pinned ? '📌 Lepas Pin' : '📌 Sematkan';
}

function renderAll() {
  renderGroups();
  renderBrowserSelect();
  renderAccounts();
  renderTopbarAndDashboard();
}

// Event Listeners
searchInput.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderAccounts();
});

groupFilterEl.addEventListener('change', (e) => {
  state.groupFilter = e.target.value;
  renderAccounts();
});

function openAddModal() {
  document.getElementById('modal-account-title').textContent = 'Tambah Akun Gmail';
  document.getElementById('acc-id').value = '';
  document.getElementById('acc-name').value = '';
  document.getElementById('acc-email').value = '';
  document.getElementById('acc-group').value = 'Umum';
  document.getElementById('acc-color').value = '#ea4335';
  document.getElementById('acc-notes').value = '';
  openModal('modal-account');
  setTimeout(() => document.getElementById('acc-name').focus(), 40);
}

document.getElementById('btn-add-account').addEventListener('click', openAddModal);
document.getElementById('empty-btn-add').addEventListener('click', openAddModal);

function openBulkModal() {
  document.getElementById('bulk-textarea').value = '';
  openModal('modal-bulk');
  setTimeout(() => document.getElementById('bulk-textarea').focus(), 40);
}

document.getElementById('btn-bulk-add').addEventListener('click', openBulkModal);
document.getElementById('empty-btn-bulk').addEventListener('click', openBulkModal);

document.getElementById('form-account').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('acc-id').value;
  const payload = {
    name: document.getElementById('acc-name').value.trim(),
    email: document.getElementById('acc-email').value.trim(),
    group: document.getElementById('acc-group').value.trim() || 'Umum',
    color: document.getElementById('acc-color').value,
    notes: document.getElementById('acc-notes').value.trim()
  };

  if (id) {
    await window.vicGmail.updateAccount(id, payload);
    showToast('Akun diperbarui');
  } else {
    const acc = await window.vicGmail.addAccount(payload);
    showToast('Akun Gmail baru ditambahkan — klik Buka Gmail untuk login');
    if (acc) await launchGmailAccount(acc);
  }
  closeModal('modal-account');
});

document.getElementById('form-bulk').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawText = document.getElementById('bulk-textarea').value;
  const defaultGroup = document.getElementById('bulk-group').value.trim() || 'Umum';
  const res = await window.vicGmail.bulkAddAccounts({ rawText, defaultGroup });
  closeModal('modal-bulk');
  showToast(`Berhasil menambahkan ${res.count} akun!`);
});

// Dashboard buttons
btnLaunchGmail.addEventListener('click', () => {
  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) launchGmailAccount(active);
});

btnCloseGmail.addEventListener('click', () => {
  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) handleAccountAction('sleep', active);
});

document.getElementById('btn-dash-edit').addEventListener('click', () => {
  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) handleAccountAction('edit', active);
});

btnDashPin.addEventListener('click', () => {
  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) handleAccountAction('pin', active);
});

document.getElementById('btn-dash-delete').addEventListener('click', () => {
  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) handleAccountAction('delete', active);
});

// Toggle Gambar/Video ON/OFF
btnToggleMedia.addEventListener('click', async () => {
  const next = !state.settings.blockMedia;
  await window.vicGmail.updateSettings({ blockMedia: next });
  showToast(
    next
      ? 'Gambar & Video OFF (Mode Ringan) — berlaku saat jendela Gmail dibuka'
      : 'Gambar & Video ON — buka ulang jendela Gmail untuk menampilkan gambar'
  );
});

// Toggle Teks Saja ON/OFF
btnToggleTextOnly.addEventListener('click', async () => {
  const next = !state.settings.textOnlyMode;
  await window.vicGmail.updateSettings({ textOnlyMode: next });
  showToast(
    next
      ? 'Mode Teks Saja ON (HTML & font berat dinonaktifkan)'
      : 'Mode HTML Penuh aktif'
  );
});

document.getElementById('btn-toggle-sidebar').addEventListener('click', async () => {
  await window.vicGmail.updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed });
});

document.getElementById('btn-hibernate-all').addEventListener('click', async () => {
  const res = await window.vicGmail.hibernateAllInactive();
  showToast(
    res.hibernated > 0
      ? `${res.hibernated} jendela Gmail ditutup — RAM lebih lega (login tetap aman)!`
      : 'Tidak ada jendela Gmail yang sedang terbuka'
  );
});

// Settings Modal
document.getElementById('btn-settings').addEventListener('click', () => openModal('modal-settings'));

browserSelectEl.addEventListener('change', async (e) => {
  await window.vicGmail.updateSettings({ browserPath: e.target.value });
  showToast('Engine browser Chromium diperbarui');
});

document.getElementById('btn-export-json').addEventListener('click', async () => {
  const res = await window.vicGmail.exportAccounts();
  if (!res.canceled) showToast('Backup daftar akun berhasil disimpan');
});

document.getElementById('btn-import-json').addEventListener('click', async () => {
  const res = await window.vicGmail.importAccounts();
  if (res.error) {
    showToast(`Gagal import: ${res.error}`);
  } else if (!res.canceled) {
    showToast(`Berhasil import ${res.imported} akun baru`);
  }
});

document.getElementById('btn-open-folder').addEventListener('click', () => {
  window.vicGmail.openDataFolder();
});

// Auto-Updater UI Logic
const btnUpdatePill = document.getElementById('btn-update-pill');
const updatePillText = document.getElementById('update-pill-text');
const updCurrentVer = document.getElementById('upd-current-ver');
const updLatestVer = document.getElementById('upd-latest-ver');
const updNotes = document.getElementById('upd-notes');
const updProgressWrap = document.getElementById('upd-progress-wrap');
const updProgressFill = document.getElementById('upd-progress-fill');
const updProgressText = document.getElementById('upd-progress-text');
const updErrorText = document.getElementById('upd-error-text');
const btnStartDownload = document.getElementById('btn-start-download');
const btnInstallNow = document.getElementById('btn-install-now');

btnUpdatePill.addEventListener('click', () => openModal('modal-update'));

document.getElementById('btn-check-update').addEventListener('click', async () => {
  showToast('Memeriksa versi terbaru...');
  const res = await window.vicGmail.checkForUpdates();
  if (res.status === 'available') {
    closeModal('modal-settings');
    openModal('modal-update');
  } else if (res.status === 'up-to-date') {
    showToast(`VIC GMAIL v${res.currentVersion} sudah versi terbaru!`);
  } else if (res.status === 'error') {
    showToast(`Gagal cek update: ${res.error}`);
  }
});

btnStartDownload.addEventListener('click', async () => {
  btnStartDownload.disabled = true;
  btnStartDownload.textContent = 'Mengunduh...';
  updErrorText.classList.add('hidden');
  updProgressWrap.classList.remove('hidden');
  await window.vicGmail.downloadUpdate();
});

btnInstallNow.addEventListener('click', async () => {
  btnInstallNow.disabled = true;
  btnInstallNow.textContent = 'Membuka Installer...';
  await window.vicGmail.installUpdate();
});

window.vicGmail.onUpdaterEvent((ev) => {
  if (!ev) return;
  if (ev.status === 'available') {
    btnUpdatePill.classList.remove('hidden');
    updatePillText.textContent = `Update v${ev.latestVersion}`;
    updCurrentVer.textContent = `v${ev.currentVersion}`;
    updLatestVer.textContent = `v${ev.latestVersion}`;
    updNotes.textContent = ev.notes || `Versi v${ev.latestVersion} siap diunduh.`;
    updErrorText.classList.add('hidden');
    if (ev.silent) {
      showToast(`🚀 Update VIC GMAIL v${ev.latestVersion} tersedia! Klik tombol Update di atas.`);
    }
  } else if (ev.status === 'downloading') {
    updProgressWrap.classList.remove('hidden');
    updProgressFill.style.width = `${ev.percent || 0}%`;
    updProgressText.textContent = `Mengunduh ${ev.percent || 0}% (${ev.receivedMB} MB / ${ev.totalMB} MB)`;
  } else if (ev.status === 'downloaded') {
    updProgressFill.style.width = '100%';
    updProgressText.textContent = 'Download selesai 100% — siap dipasang!';
    btnStartDownload.classList.add('hidden');
    btnInstallNow.classList.remove('hidden');
    btnInstallNow.disabled = false;
    btnInstallNow.textContent =
      document.body.classList.contains('platform-win32')
        ? '✨ Install & Restart Sekarang'
        : '✨ Buka Installer (.dmg)';
  } else if (ev.status === 'error' && !ev.silent) {
    btnStartDownload.disabled = false;
    btnStartDownload.textContent = '⬇ Coba Download Lagi';
    updErrorText.textContent = ev.error || 'Terjadi kesalahan saat update.';
    updErrorText.classList.remove('hidden');
  }
});

// IPC Listeners
window.vicGmail.onStateSync((payload) => {
  state.accounts = payload.accounts || [];
  state.settings = { ...state.settings, ...(payload.settings || {}) };
  state.activeAccountId = payload.activeAccountId || null;
  state.loadedAccountIds = payload.loadedAccountIds || [];
  state.installedBrowsers = payload.installedBrowsers || [];
  state.activeBrowserName = payload.activeBrowserName || null;
  renderAll();
});

// Init
(async function init() {
  const stats = await window.vicGmail.getStats();
  if (stats && stats.platform) {
    document.body.classList.add(`platform-${stats.platform}`);
  }
  if (stats && stats.appVersion) {
    const verEl = document.getElementById('app-version-label');
    if (verEl) verEl.textContent = `v${stats.appVersion}`;
  }
  const initial = await window.vicGmail.listAccounts();
  state.accounts = initial.accounts || [];
  state.settings = { ...state.settings, ...(initial.settings || {}) };
  state.activeAccountId = initial.activeAccountId || null;
  state.loadedAccountIds = initial.loadedAccountIds || [];
  state.installedBrowsers = initial.installedBrowsers || [];
  state.activeBrowserName = initial.activeBrowserName || null;
  renderAll();
})();
