const state = {
  accounts: [],
  settings: {
    blockMedia: true,
    textOnlyMode: true,
    maxActiveViews: 5,
    sidebarCollapsed: false,
    zoomFactor: 1.0,
    loginBrowserPath: ''
  },
  activeAccountId: null,
  loadedAccountIds: [],
  unreadMap: {},
  installedBrowsers: [],
  isChromeLoginRunning: false,
  needsLogin: false,
  searchQuery: '',
  groupFilter: 'ALL',
  bulkMode: false,
  selectedIds: new Set()
};

// DOM elements
const sidebarEl = document.getElementById('sidebar');
const accountListEl = document.getElementById('account-list');
const accountCountLabel = document.getElementById('account-count-label');
const searchInput = document.getElementById('search-input');
const groupFilterEl = document.getElementById('group-filter');
const ramStatusText = document.getElementById('ram-status-text');
const viewportHost = document.getElementById('viewport-host');
const emptyState = document.getElementById('empty-state');

const activeAccountPill = document.getElementById('active-account-pill');
const activeAvatar = document.getElementById('active-avatar');
const activeName = document.getElementById('active-name');
const activeEmail = document.getElementById('active-email');
const loadingSpinner = document.getElementById('loading-spinner');

const btnChromeLogin = document.getElementById('btn-chrome-login');
const chromeLoginLabel = document.getElementById('chrome-login-label');
const btnChromeSyncNow = document.getElementById('btn-chrome-sync-now');
const btnChromeCancel = document.getElementById('btn-chrome-cancel');
const btnToggleMedia = document.getElementById('toggle-media');
const toggleMediaState = document.getElementById('toggle-media-state');
const btnToggleTextOnly = document.getElementById('toggle-text-only');
const toggleTextOnlyState = document.getElementById('toggle-text-only-state');
const zoomLabel = document.getElementById('zoom-label');

const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const toastEl = document.getElementById('toast');

const btnBulkMode = document.getElementById('btn-bulk-mode');
const bulkBar = document.getElementById('bulk-bar');
const bulkSelectAll = document.getElementById('bulk-select-all');
const bulkSelectedCount = document.getElementById('bulk-selected-count');

const metricsPill = document.getElementById('metrics-pill');
const metricsDot = document.getElementById('metrics-dot');
const metricsCpu = document.getElementById('metrics-cpu');
const metricsRam = document.getElementById('metrics-ram');

let toastTimer = null;
function showToast(msg, duration = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
}

function syncLayoutBounds() {
  const rect = viewportHost.getBoundingClientRect();
  window.vicGmail.setLayout({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.width),
    height: Math.round(rect.height)
  });
}

const resizeObserver = new ResizeObserver(() => syncLayoutBounds());
resizeObserver.observe(viewportHost);
window.addEventListener('resize', syncLayoutBounds);

function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  window.vicGmail.setModalOpen(true);
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  const anyOpen = document.querySelectorAll('.modal-overlay:not(.hidden)').length > 0;
  window.vicGmail.setModalOpen(anyOpen);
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

function getFilteredAccounts() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.accounts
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
}

function updateBulkBarUI(filtered) {
  btnBulkMode.classList.toggle('active', state.bulkMode);
  bulkBar.classList.toggle('hidden', !state.bulkMode);
  if (!state.bulkMode) return;

  // Bersihkan ID yang sudah tidak ada di daftar akun
  const validIds = new Set(state.accounts.map((a) => a.id));
  for (const id of Array.from(state.selectedIds)) {
    if (!validIds.has(id)) state.selectedIds.delete(id);
  }

  bulkSelectedCount.textContent = `${state.selectedIds.size} dipilih`;
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((a) => state.selectedIds.has(a.id));
  bulkSelectAll.checked = allFilteredSelected;
}

function renderAccounts() {
  const loadedSet = new Set(state.loadedAccountIds);
  const filtered = getFilteredAccounts();

  accountCountLabel.textContent = `${state.accounts.length} akun tersimpan`;
  ramStatusText.textContent = `Aktif: ${state.loadedAccountIds.length}/${state.settings.maxActiveViews}`;
  updateBulkBarUI(filtered);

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
    const isLoaded = loadedSet.has(acc.id);
    const isSelected = state.selectedIds.has(acc.id);
    const unread = state.unreadMap[acc.id] || 0;

    const item = document.createElement('div');
    item.className = `account-item${isActive ? ' active' : ''}`;
    item.dataset.id = acc.id;

    const initial = (acc.name || acc.email || 'G').trim().charAt(0).toUpperCase();

    item.innerHTML = `
      ${state.bulkMode ? `<input type="checkbox" class="acc-checkbox" ${isSelected ? 'checked' : ''} />` : ''}
      <div class="acc-avatar" style="background:${acc.color || '#ea4335'}">
        ${initial}
        ${isLoaded ? '<span class="acc-loaded-dot" title="Sedang aktif di RAM"></span>' : ''}
      </div>
      <div class="acc-info">
        <div class="acc-top-row">
          ${acc.pinned ? '<span class="acc-pin">📌</span>' : ''}
          <span class="acc-name"></span>
        </div>
        <div class="acc-email"></div>
      </div>
      <div class="acc-right">
        ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
        <div class="acc-hover-actions">
          <button class="mini-btn" data-act="pin" title="${acc.pinned ? 'Lepas Pin' : 'Sematkan ke Atas'}">📌</button>
          <button class="mini-btn" data-act="edit" title="Edit Akun">✏️</button>
          ${isLoaded ? '<button class="mini-btn" data-act="sleep" title="Tidurkan (Bebaskan RAM)">💤</button>' : ''}
          <button class="mini-btn" data-act="delete" title="Hapus Akun">🗑️</button>
        </div>
      </div>
    `;

    item.querySelector('.acc-name').textContent = acc.name;
    item.querySelector('.acc-email').textContent = acc.email || 'Klik untuk buka & login Gmail...';

    item.addEventListener('click', (e) => {
      if (state.bulkMode) {
        if (state.selectedIds.has(acc.id)) {
          state.selectedIds.delete(acc.id);
        } else {
          state.selectedIds.add(acc.id);
        }
        renderAccounts();
        return;
      }
      const actionBtn = e.target.closest('[data-act]');
      if (actionBtn) {
        e.stopPropagation();
        handleAccountAction(actionBtn.getAttribute('data-act'), acc);
        return;
      }
      window.vicGmail.selectAccount(acc.id);
    });

    frag.appendChild(item);
  }

  accountListEl.appendChild(frag);
}

async function handleAccountAction(act, acc) {
  if (act === 'pin') {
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
    showToast(`Akun "${acc.name}" ditidurkan (RAM bebas, login aman)`);
  } else if (act === 'delete') {
    const ok = await window.vicGmail.confirmDialog({
      title: 'Hapus Akun Gmail',
      message: `Hapus akun "${acc.name}" dari daftar?`,
      detail: 'Sesi login dan cookies untuk akun ini juga akan dihapus dari penyimpanan lokal.'
    });
    if (ok) {
      await window.vicGmail.deleteAccount(acc.id, true);
      showToast(`Akun "${acc.name}" dihapus`);
    }
  }
}

function renderTopbarAndSettings() {
  const s = state.settings;

  sidebarEl.classList.toggle('collapsed', Boolean(s.sidebarCollapsed));
  setTimeout(syncLayoutBounds, 160);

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

  zoomLabel.textContent = `${Math.round((s.zoomFactor || 1.0) * 100)}%`;
  document.getElementById('set-max-views').value = s.maxActiveViews || 5;

  const active = state.accounts.find((a) => a.id === state.activeAccountId);
  if (active) {
    activeAccountPill.classList.remove('hidden');
    emptyState.classList.add('hidden');
    activeAvatar.style.background = active.color || '#ea4335';
    activeAvatar.textContent = (active.name || 'G').charAt(0).toUpperCase();
    activeName.textContent = active.name;
    activeEmail.textContent = active.email || 'Belum login';

    btnChromeLogin.classList.toggle('hidden', !state.needsLogin || state.isChromeLoginRunning);
    btnChromeSyncNow.classList.toggle('hidden', !state.isChromeLoginRunning);
    btnChromeCancel.classList.toggle('hidden', !state.isChromeLoginRunning);
  } else {
    activeAccountPill.classList.add('hidden');
    btnChromeLogin.classList.add('hidden');
    btnChromeSyncNow.classList.add('hidden');
    btnChromeCancel.classList.add('hidden');
    emptyState.classList.remove('hidden');
  }
}

function renderAll() {
  renderGroups();
  renderAccounts();
  renderTopbarAndSettings();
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
    await window.vicGmail.addAccount(payload);
    showToast('Akun Gmail baru ditambahkan');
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

// Bulk Selection / Bulk Edit / Bulk Delete / Bulk Sleep
btnBulkMode.addEventListener('click', () => {
  state.bulkMode = !state.bulkMode;
  if (!state.bulkMode) state.selectedIds.clear();
  renderAccounts();
});

document.getElementById('btn-bulk-cancel').addEventListener('click', () => {
  state.bulkMode = false;
  state.selectedIds.clear();
  renderAccounts();
});

bulkSelectAll.addEventListener('change', (e) => {
  const filtered = getFilteredAccounts();
  if (e.target.checked) {
    for (const acc of filtered) state.selectedIds.add(acc.id);
  } else {
    for (const acc of filtered) state.selectedIds.delete(acc.id);
  }
  renderAccounts();
});

document.getElementById('btn-bulk-edit').addEventListener('click', () => {
  if (state.selectedIds.size === 0) {
    showToast('Pilih minimal 1 akun terlebih dahulu');
    return;
  }
  document.getElementById('modal-bulk-edit-title').textContent = `Edit Massal (${state.selectedIds.size} Akun)`;
  document.getElementById('bulk-edit-group').value = '';
  document.getElementById('bulk-edit-pin').value = 'UNCHANGED';
  document.getElementById('bulk-edit-use-color').checked = false;
  document.getElementById('bulk-edit-notes').value = '';
  openModal('modal-bulk-edit');
});

document.getElementById('form-bulk-edit').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ids = Array.from(state.selectedIds);
  if (ids.length === 0) return;

  const patch = {};
  const groupVal = document.getElementById('bulk-edit-group').value.trim();
  const pinVal = document.getElementById('bulk-edit-pin').value;
  const useColor = document.getElementById('bulk-edit-use-color').checked;
  const colorVal = document.getElementById('bulk-edit-color').value;
  const notesVal = document.getElementById('bulk-edit-notes').value.trim();

  if (groupVal) patch.group = groupVal;
  if (pinVal === 'PIN') patch.pinned = true;
  if (pinVal === 'UNPIN') patch.pinned = false;
  if (useColor) patch.color = colorVal;
  if (notesVal) patch.notes = notesVal;

  const res = await window.vicGmail.bulkUpdateAccounts(ids, patch);
  closeModal('modal-bulk-edit');
  state.bulkMode = false;
  state.selectedIds.clear();
  showToast(`Berhasil mengedit ${res.count} akun sekaligus!`);
});

document.getElementById('btn-bulk-sleep').addEventListener('click', async () => {
  const ids = Array.from(state.selectedIds);
  if (ids.length === 0) {
    showToast('Pilih minimal 1 akun terlebih dahulu');
    return;
  }
  const res = await window.vicGmail.bulkHibernateAccounts(ids);
  state.bulkMode = false;
  state.selectedIds.clear();
  renderAccounts();
  showToast(`${res.count} akun ditidurkan (RAM lebih lega, login aman)`);
});

document.getElementById('btn-bulk-delete').addEventListener('click', async () => {
  const ids = Array.from(state.selectedIds);
  if (ids.length === 0) {
    showToast('Pilih minimal 1 akun terlebih dahulu');
    return;
  }
  const ok = await window.vicGmail.confirmDialog({
    title: 'Hapus Massal Akun Gmail',
    message: `Hapus ${ids.length} akun Gmail yang dipilih?`,
    detail: 'Seluruh sesi login dan cookies untuk akun-akun yang dipilih akan ikut dihapus.'
  });
  if (ok) {
    const res = await window.vicGmail.bulkDeleteAccounts(ids, true);
    state.bulkMode = false;
    state.selectedIds.clear();
    showToast(`Berhasil menghapus ${res.count} akun!`);
  }
});

// 1-Click Chrome Login -> Auto-Sync Cookie into VIC GMAIL!
btnChromeLogin.addEventListener('click', async () => {
  if (!state.activeAccountId) return;
  showToast('Membuka form login Google Chrome — begitu masuk Inbox otomatis pindah ke dalam VIC GMAIL (atau klik "✅ Ambil Sesi")!', 5000);
  const res = await window.vicGmail.chromeLogin(state.activeAccountId);
  if (res && res.ok) {
    showToast(`✅ Login berhasil! (${res.importedCookies} sesi cookie tersimpan permanen di VIC GMAIL)`, 4000);
  } else if (res && !res.canceled) {
    showToast(`Gagal login Chrome: ${res.error || 'Terjadi kesalahan'}`, 4500);
  }
});

btnChromeSyncNow.addEventListener('click', async () => {
  showToast('Mengambil sesi login dari Chrome...');
  const res = await window.vicGmail.chromeLoginSyncNow();
  if (res && !res.ok && res.error) {
    showToast(res.error, 4000);
  }
});

btnChromeCancel.addEventListener('click', async () => {
  await window.vicGmail.chromeLoginCancel();
  showToast('Login Chrome dibatalkan');
});

// Toggles
btnToggleMedia.addEventListener('click', async () => {
  const next = !state.settings.blockMedia;
  await window.vicGmail.updateSettings({ blockMedia: next });
  showToast(next ? 'Gambar & Video dimatikan (Mode Ringan)' : 'Gambar & Video diaktifkan');
});

btnToggleTextOnly.addEventListener('click', async () => {
  const next = !state.settings.textOnlyMode;
  await window.vicGmail.updateSettings({ textOnlyMode: next });
  showToast(next ? 'Mode Teks Saja aktif (HTML berat disembunyikan)' : 'Mode HTML Penuh aktif');
});

document.getElementById('btn-toggle-sidebar').addEventListener('click', async () => {
  await window.vicGmail.updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed });
});

btnBack.addEventListener('click', () => window.vicGmail.navAction('back'));
btnForward.addEventListener('click', () => window.vicGmail.navAction('forward'));
document.getElementById('btn-reload').addEventListener('click', () => window.vicGmail.navAction('reload'));
document.getElementById('btn-home').addEventListener('click', () => window.vicGmail.navAction('home'));

document.getElementById('btn-zoom-out').addEventListener('click', async () => {
  const next = Math.max(0.7, Math.round(((state.settings.zoomFactor || 1.0) - 0.1) * 10) / 10);
  await window.vicGmail.updateSettings({ zoomFactor: next });
});
document.getElementById('btn-zoom-in').addEventListener('click', async () => {
  const next = Math.min(1.5, Math.round(((state.settings.zoomFactor || 1.0) + 0.1) * 10) / 10);
  await window.vicGmail.updateSettings({ zoomFactor: next });
});

document.getElementById('btn-hibernate-all').addEventListener('click', async () => {
  const res = await window.vicGmail.hibernateAllInactive();
  showToast(
    res.hibernated > 0
      ? `${res.hibernated} akun ditidurkan — RAM lebih lega!`
      : 'Semua akun lain sudah dalam kondisi hemat RAM'
  );
});

document.getElementById('btn-settings').addEventListener('click', () => openModal('modal-settings'));

document.getElementById('set-max-views').addEventListener('change', async (e) => {
  const val = Math.min(15, Math.max(1, parseInt(e.target.value, 10) || 5));
  await window.vicGmail.updateSettings({ maxActiveViews: val });
  showToast(`Maksimal akun aktif di RAM: ${val}`);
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

// Auto-Updater UI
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
  state.unreadMap = payload.unreadMap || {};
  state.installedBrowsers = payload.installedBrowsers || [];
  state.isChromeLoginRunning = Boolean(payload.isChromeLoginRunning);
  renderAll();
});

window.vicGmail.onViewStatus((status) => {
  loadingSpinner.classList.toggle('hidden', !status.isLoading);
  btnBack.disabled = !status.canGoBack;
  btnForward.disabled = !status.canGoForward;
  const prevNeedsLogin = state.needsLogin;
  state.needsLogin = Boolean(status.needsLogin);
  renderTopbarAndSettings();
  if (!prevNeedsLogin && state.needsLogin && !state.isChromeLoginRunning) {
    showToast('Klik tombol "🔑 Login via Chrome (1x)" di bar atas — setelah login otomatis masuk ke dalam VIC GMAIL!', 4500);
  }
});

window.vicGmail.onWindowResized(() => {
  syncLayoutBounds();
});

window.vicGmail.onChromeLoginStatus((msg) => {
  if (msg) showToast(msg, 4000);
});

window.vicGmail.onAppMetrics((m) => {
  if (!m) return;
  metricsCpu.textContent = `CPU ${m.cpuPercent.toFixed(1)}%`;
  const ramLabel =
    m.appRamMB >= 1024 ? `${(m.appRamMB / 1024).toFixed(2)} GB` : `${m.appRamMB} MB`;
  metricsRam.textContent = `RAM ${ramLabel}`;

  metricsDot.classList.remove('ok', 'warn', 'high');
  if (m.appRamMB >= 3072) {
    metricsDot.classList.add('high');
  } else if (m.appRamMB >= 1536) {
    metricsDot.classList.add('warn');
  } else {
    metricsDot.classList.add('ok');
  }

  metricsPill.title =
    `VIC GMAIL: CPU ${m.cpuPercent.toFixed(1)}% • RAM ${ramLabel} (${m.processCount} proses)\n` +
    `RAM Sistem: ${m.usedSysGB} GB / ${m.totalSysGB} GB terpakai (Sisa ${m.freeSysGB} GB)`;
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
  renderAll();
  syncLayoutBounds();
})();
