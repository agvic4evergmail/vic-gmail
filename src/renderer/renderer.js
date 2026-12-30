const state = {
  accounts: [],
  settings: {
    blockMedia: true,
    textOnlyMode: true,
    sidebarCollapsed: false,
    googleClientId: '',
    googleClientSecret: ''
  },
  activeAccountId: null,
  unreadMap: {},
  searchQuery: '',
  groupFilter: 'ALL',
  bulkMode: false,
  selectedIds: new Set(),

  // Mail state
  currentMailbox: 'INBOX',
  folders: [],
  messages: [],
  selectedUid: null,
  currentEmail: null,
  mailSearch: ''
};

// DOM Elements
const sidebarEl = document.getElementById('sidebar');
const accountListEl = document.getElementById('account-list');
const accountCountLabel = document.getElementById('account-count-label');
const searchInput = document.getElementById('search-input');
const groupFilterEl = document.getElementById('group-filter');
const emptyState = document.getElementById('empty-state');
const mailWorkspace = document.getElementById('mail-workspace');

const folderSelect = document.getElementById('folder-select');
const btnRefreshMail = document.getElementById('btn-refresh-mail');
const btnCompose = document.getElementById('btn-compose');

const btnToggleMedia = document.getElementById('toggle-media');
const toggleMediaState = document.getElementById('toggle-media-state');
const btnToggleTextOnly = document.getElementById('toggle-text-only');
const toggleTextOnlyState = document.getElementById('toggle-text-only-state');

const btnBulkMode = document.getElementById('btn-bulk-mode');
const bulkBar = document.getElementById('bulk-bar');
const bulkSelectAll = document.getElementById('bulk-select-all');
const bulkSelectedCount = document.getElementById('bulk-selected-count');

const metricsPill = document.getElementById('metrics-pill');
const metricsDot = document.getElementById('metrics-dot');
const metricsCpu = document.getElementById('metrics-cpu');
const metricsRam = document.getElementById('metrics-ram');

const mailAccAvatar = document.getElementById('mail-acc-avatar');
const mailAccName = document.getElementById('mail-acc-name');
const mailAccEmail = document.getElementById('mail-acc-email');
const mailLoadingSpinner = document.getElementById('mail-loading-spinner');
const mailErrorBanner = document.getElementById('mail-error-banner');
const mailListEl = document.getElementById('mail-list');
const mailSearchInput = document.getElementById('mail-search-input');

const readerEmpty = document.getElementById('reader-empty');
const readerContent = document.getElementById('reader-content');
const readerSubject = document.getElementById('reader-subject');
const readerFrom = document.getElementById('reader-from');
const readerTo = document.getElementById('reader-to');
const readerDate = document.getElementById('reader-date');
const readerAttachments = document.getElementById('reader-attachments');
const readerTextBody = document.getElementById('reader-text-body');
const readerHtmlFrame = document.getElementById('reader-html-frame');

const toastEl = document.getElementById('toast');

let toastTimer = null;
function showToast(msg, duration = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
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

function formatShortDate(iso) {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function linkifyText(plainText) {
  const escaped = escapeHtml(plainText);
  return escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" data-ext-link="$1">$1</a>'
  );
}

// Render Accounts & Groups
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

  const validIds = new Set(state.accounts.map((a) => a.id));
  for (const id of Array.from(state.selectedIds)) {
    if (!validIds.has(id)) state.selectedIds.delete(id);
  }

  bulkSelectedCount.textContent = `${state.selectedIds.size} dipilih`;
  bulkSelectAll.checked =
    filtered.length > 0 && filtered.every((a) => state.selectedIds.has(a.id));
}

function renderAccounts() {
  const filtered = getFilteredAccounts();
  accountCountLabel.textContent = `${state.accounts.length} akun tersimpan`;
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
    const isSelected = state.selectedIds.has(acc.id);
    const hasAuth = Boolean(acc.refreshToken || acc.appPassword);
    const unread = state.unreadMap[acc.id] || 0;

    const item = document.createElement('div');
    item.className = `account-item${isActive ? ' active' : ''}`;
    item.dataset.id = acc.id;

    const initial = (acc.name || acc.email || 'G').trim().charAt(0).toUpperCase();

    item.innerHTML = `
      ${state.bulkMode ? `<input type="checkbox" class="acc-checkbox" ${isSelected ? 'checked' : ''} />` : ''}
      <div class="acc-avatar" style="background:${acc.color || '#ea4335'}">
        ${initial}
        ${hasAuth ? `<span class="acc-loaded-dot" title="${acc.refreshToken ? 'Terhubung permanen via Google OAuth2' : 'App Password tersimpan'}"></span>` : ''}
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
          <button class="mini-btn" data-act="pin" title="${acc.pinned ? 'Lepas Pin' : 'Sematkan'}">📌</button>
          <button class="mini-btn" data-act="edit" title="Edit Akun & App Password">✏️</button>
          <button class="mini-btn" data-act="delete" title="Hapus Akun">🗑️</button>
        </div>
      </div>
    `;

    item.querySelector('.acc-name').textContent = acc.name;
    item.querySelector('.acc-email').textContent = acc.email || 'Email belum diisi';

    item.addEventListener('click', (e) => {
      if (state.bulkMode) {
        if (state.selectedIds.has(acc.id)) state.selectedIds.delete(acc.id);
        else state.selectedIds.add(acc.id);
        renderAccounts();
        return;
      }
      const actionBtn = e.target.closest('[data-act]');
      if (actionBtn) {
        e.stopPropagation();
        handleAccountAction(actionBtn.getAttribute('data-act'), acc);
        return;
      }
      switchAccount(acc.id);
    });

    frag.appendChild(item);
  }
  accountListEl.appendChild(frag);
}

async function handleAccountAction(act, acc) {
  if (act === 'pin') {
    await window.vicGmail.updateAccount(acc.id, { pinned: !acc.pinned });
  } else if (act === 'edit') {
    document.getElementById('modal-account-title').textContent = 'Edit Akun Gmail (IMAP)';
    document.getElementById('acc-id').value = acc.id;
    document.getElementById('acc-name').value = acc.name || '';
    document.getElementById('acc-email').value = acc.email || '';
    document.getElementById('acc-app-password').value = acc.appPassword || '';
    document.getElementById('acc-group').value = acc.group || 'Umum';
    document.getElementById('acc-color').value = acc.color || '#ea4335';
    document.getElementById('acc-notes').value = acc.notes || '';
    document.getElementById('test-conn-result').classList.add('hidden');
    openModal('modal-account');
  } else if (act === 'delete') {
    const ok = await window.vicGmail.confirmDialog({
      title: 'Hapus Akun Gmail',
      message: `Hapus akun "${acc.name}" dari daftar?`,
      detail: 'Data akun dan App Password lokal akan dihapus (email di server Gmail tetap aman).'
    });
    if (ok) {
      await window.vicGmail.deleteAccount(acc.id);
      showToast(`Akun "${acc.name}" dihapus`);
    }
  }
}

function renderTopbar() {
  const s = state.settings;
  sidebarEl.classList.toggle('collapsed', Boolean(s.sidebarCollapsed));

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
  const hasActive = Boolean(active);
  emptyState.classList.toggle('hidden', hasActive);
  mailWorkspace.classList.toggle('hidden', !hasActive);
  folderSelect.classList.toggle('hidden', !hasActive);
  btnRefreshMail.classList.toggle('hidden', !hasActive);
  btnCompose.classList.toggle('hidden', !hasActive);

  if (active) {
    mailAccAvatar.style.background = active.color || '#ea4335';
    mailAccAvatar.textContent = (active.name || active.email || 'G').charAt(0).toUpperCase();
    mailAccName.textContent = active.name;
    mailAccEmail.textContent = active.email || 'Belum diisi';
  }
}

// Render Email List & Reader
function renderMailList() {
  mailListEl.innerHTML = '';
  if (state.messages.length === 0) {
    mailListEl.innerHTML = '<div class="list-empty">Tidak ada email di folder ini.</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const m of state.messages) {
    const row = document.createElement('div');
    row.className = `mail-row${m.uid === state.selectedUid ? ' active' : ''}${!m.seen ? ' unread' : ''}`;
    row.innerHTML = `
      <div class="mail-row-top">
        <div class="mail-sender">
          ${!m.seen ? '<span class="unread-dot"></span>' : ''}
          <span class="sender-text"></span>
        </div>
        <span class="mail-date">${formatShortDate(m.date)}</span>
      </div>
      <div class="mail-subject"></div>
    `;
    row.querySelector('.sender-text').textContent = m.fromName;
    row.querySelector('.mail-subject').textContent = m.subject;
    row.addEventListener('click', () => openEmailBody(m.uid));
    frag.appendChild(row);
  }
  mailListEl.appendChild(frag);
}

function renderEmailReader() {
  const email = state.currentEmail;
  if (!email) {
    readerEmpty.classList.remove('hidden');
    readerContent.classList.add('hidden');
    return;
  }

  readerEmpty.classList.add('hidden');
  readerContent.classList.remove('hidden');

  readerSubject.textContent = email.subject || '(Tanpa Subjek)';
  readerFrom.textContent = email.from || '-';
  readerTo.textContent = email.to || '-';
  try {
    readerDate.textContent = new Date(email.date).toLocaleString('id-ID');
  } catch {
    readerDate.textContent = email.date || '-';
  }

  if (email.attachments && email.attachments.length > 0) {
    readerAttachments.innerHTML = '';
    for (const att of email.attachments) {
      const chip = document.createElement('span');
      chip.className = 'att-chip';
      const kb = Math.max(1, Math.round((att.size || 0) / 1024));
      chip.textContent = `📎 ${att.filename} (${kb} KB)`;
      readerAttachments.appendChild(chip);
    }
    readerAttachments.classList.remove('hidden');
  } else {
    readerAttachments.classList.add('hidden');
  }

  // INSTANT TOGGLE: Mode Teks Saja vs HTML (dengan atau tanpa Gambar/Video)
  if (state.settings.textOnlyMode || !email.html) {
    readerHtmlFrame.classList.add('hidden');
    readerTextBody.classList.remove('hidden');
    readerTextBody.innerHTML = linkifyText(email.text || '(Email kosong)');
  } else {
    readerTextBody.classList.add('hidden');
    readerHtmlFrame.classList.remove('hidden');

    const blockMedia = Boolean(state.settings.blockMedia);
    const csp = blockMedia
      ? "default-src 'none'; style-src 'unsafe-inline'; img-src 'none'; media-src 'none'; font-src 'none';"
      : "default-src 'none'; style-src 'unsafe-inline' https: http:; img-src https: http: data: cid:; media-src https: http:; font-src https: http: data:;";

    const blockCss = blockMedia
      ? 'img, picture, video, audio, iframe, embed, object, svg { display: none !important; } * { background-image: none !important; }'
      : 'img { max-width: 100%; height: auto; }';

    const doc = `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<base target="_blank">
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 14px; line-height: 1.6; color: #1f2937; padding: 18px 22px; margin: 0; word-break: break-word; }
  a { color: #2563eb; }
  ${blockCss}
</style>
</head>
<body>${email.html}</body>
</html>`;

    readerHtmlFrame.srcdoc = doc;
  }
}

// Clickable links inside Plain Text Reader
readerTextBody.addEventListener('click', (e) => {
  const link = e.target.closest('a[data-ext-link]');
  if (link) {
    e.preventDefault();
    window.vicGmail.openExternal(link.getAttribute('data-ext-link'));
  }
});

// Load Inbox & Folders via IMAP
async function loadActiveAccountMail(loadFoldersToo = true) {
  const accountId = state.activeAccountId;
  if (!accountId) return;

  mailLoadingSpinner.classList.remove('hidden');
  mailErrorBanner.classList.add('hidden');

  if (loadFoldersToo) {
    const fRes = await window.vicGmail.listFolders(accountId);
    if (accountId !== state.activeAccountId) return;
    if (fRes.ok && fRes.folders.length > 0) {
      state.folders = fRes.folders;
      folderSelect.innerHTML = '';
      for (const f of fRes.folders) {
        const opt = document.createElement('option');
        opt.value = f.path;
        opt.textContent = f.name;
        folderSelect.appendChild(opt);
      }
      folderSelect.value = state.currentMailbox;
    }
  }

  const res = await window.vicGmail.fetchMessages({
    accountId,
    mailbox: state.currentMailbox,
    limit: 50,
    search: state.mailSearch
  });

  if (accountId !== state.activeAccountId) return;
  mailLoadingSpinner.classList.add('hidden');

  if (!res.ok) {
    mailErrorBanner.textContent = `⚠️ ${res.error}`;
    mailErrorBanner.classList.remove('hidden');
    state.messages = [];
    renderMailList();
    return;
  }

  state.messages = res.messages || [];
  renderMailList();
}

async function switchAccount(accountId) {
  await window.vicGmail.selectAccount(accountId);
  state.activeAccountId = accountId;
  state.currentMailbox = 'INBOX';
  state.mailSearch = '';
  mailSearchInput.value = '';
  state.selectedUid = null;
  state.currentEmail = null;
  state.messages = [];
  renderAll();
  renderMailList();
  renderEmailReader();
  await loadActiveAccountMail(true);
}

async function openEmailBody(uid) {
  state.selectedUid = uid;
  const targetMsg = state.messages.find((m) => m.uid === uid);
  if (targetMsg) targetMsg.seen = true;
  renderMailList();

  mailLoadingSpinner.classList.remove('hidden');
  const res = await window.vicGmail.fetchMessageBody(
    state.activeAccountId,
    state.currentMailbox,
    uid
  );
  mailLoadingSpinner.classList.add('hidden');

  if (!res.ok) {
    showToast(`Gagal memuat isi email: ${res.error}`, 4000);
    return;
  }

  state.currentEmail = res.email;
  renderEmailReader();
}

function renderAll() {
  renderGroups();
  renderAccounts();
  renderTopbar();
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

folderSelect.addEventListener('change', (e) => {
  state.currentMailbox = e.target.value;
  state.selectedUid = null;
  state.currentEmail = null;
  renderEmailReader();
  loadActiveAccountMail(false);
});

btnRefreshMail.addEventListener('click', () => loadActiveAccountMail(false));

document.getElementById('mail-search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  state.mailSearch = mailSearchInput.value.trim();
  loadActiveAccountMail(false);
});

// Toggle Gambar/Video & Teks Saja (INSTAN 1ms!)
btnToggleMedia.addEventListener('click', async () => {
  const next = !state.settings.blockMedia;
  await window.vicGmail.updateSettings({ blockMedia: next });
  state.settings.blockMedia = next;
  renderTopbar();
  renderEmailReader();
  showToast(next ? 'Gambar & Video dimatikan (Mode Ringan)' : 'Gambar & Video diaktifkan');
});

btnToggleTextOnly.addEventListener('click', async () => {
  const next = !state.settings.textOnlyMode;
  await window.vicGmail.updateSettings({ textOnlyMode: next });
  state.settings.textOnlyMode = next;
  renderTopbar();
  renderEmailReader();
  showToast(next ? 'Mode Teks Saja ON (Hanya Tulisan)' : 'Mode HTML Penuh aktif');
});

document.getElementById('btn-toggle-sidebar').addEventListener('click', async () => {
  await window.vicGmail.updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed });
});

// Google OAuth2 Sign-In (Seperti Thunderbird — Tanpa 2FA & Tanpa App Password!)
async function handleGoogleOAuthLogin() {
  showToast('Membuka halaman resmi Sign in with Google di browser...', 4500);
  const res = await window.vicGmail.googleOAuthLogin({
    group: state.groupFilter !== 'ALL' ? state.groupFilter : 'Umum'
  });
  if (res && res.ok && res.account) {
    showToast(`✅ Berhasil login ${res.account.email}! Sesi tersimpan permanen.`, 4000);
    switchAccount(res.account.id);
  } else if (res && res.needsConfig) {
    showToast('Isi Google OAuth Client ID & Secret 1x di Pengaturan terlebih dahulu.', 4500);
    openModal('modal-settings');
  } else if (res && res.error) {
    showToast(`Login Google gagal: ${res.error}`, 4500);
  }
}

document.getElementById('btn-google-oauth').addEventListener('click', handleGoogleOAuthLogin);
document.getElementById('empty-btn-oauth').addEventListener('click', handleGoogleOAuthLogin);

document.getElementById('btn-open-gcloud').addEventListener('click', () => {
  window.vicGmail.openExternal('https://console.cloud.google.com/apis/credentials');
});

document.getElementById('btn-save-oauth').addEventListener('click', async () => {
  const googleClientId = document.getElementById('set-google-client-id').value.trim();
  const googleClientSecret = document.getElementById('set-google-client-secret').value.trim();
  await window.vicGmail.updateSettings({ googleClientId, googleClientSecret });
  showToast('✅ Konfigurasi Google OAuth2 disimpan! Sekarang bisa klik "Sign in with Google".', 4000);
});

// Add / Edit Account Modal
function openAddModal() {
  document.getElementById('modal-account-title').textContent = 'Tambah Akun Gmail (IMAP)';
  document.getElementById('acc-id').value = '';
  document.getElementById('acc-name').value = '';
  document.getElementById('acc-email').value = '';
  document.getElementById('acc-app-password').value = '';
  document.getElementById('acc-group').value = 'Umum';
  document.getElementById('acc-color').value = '#ea4335';
  document.getElementById('acc-notes').value = '';
  document.getElementById('test-conn-result').classList.add('hidden');
  openModal('modal-account');
  setTimeout(() => document.getElementById('acc-name').focus(), 40);
}

document.getElementById('btn-add-account').addEventListener('click', openAddModal);
document.getElementById('empty-btn-add').addEventListener('click', openAddModal);

document.getElementById('btn-open-apppass-guide').addEventListener('click', () => {
  window.vicGmail.openExternal('https://myaccount.google.com/apppasswords');
});

document.getElementById('btn-test-conn').addEventListener('click', async () => {
  const email = document.getElementById('acc-email').value.trim();
  const appPassword = document.getElementById('acc-app-password').value.trim();
  const resEl = document.getElementById('test-conn-result');
  if (!email || !appPassword) {
    resEl.textContent = 'Isi Alamat Gmail dan App Password terlebih dahulu.';
    resEl.style.color = '#fbbf24';
    resEl.classList.remove('hidden');
    return;
  }
  resEl.textContent = 'Menghubungkan ke imap.gmail.com...';
  resEl.style.color = '#94a3b8';
  resEl.classList.remove('hidden');

  const res = await window.vicGmail.testMailConnection(email, appPassword);
  if (res.ok) {
    resEl.textContent = `✅ Berhasil terhubung! (${res.total} email di Inbox, ${res.unseen} belum dibaca)`;
    resEl.style.color = '#4ade80';
  } else {
    resEl.textContent = `❌ Gagal: ${res.error}`;
    resEl.style.color = '#f87171';
  }
});

document.getElementById('form-account').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('acc-id').value;
  const payload = {
    name: document.getElementById('acc-name').value.trim(),
    email: document.getElementById('acc-email').value.trim(),
    appPassword: document.getElementById('acc-app-password').value.trim(),
    group: document.getElementById('acc-group').value.trim() || 'Umum',
    color: document.getElementById('acc-color').value,
    notes: document.getElementById('acc-notes').value.trim()
  };

  if (id) {
    await window.vicGmail.updateAccount(id, payload);
    closeModal('modal-account');
    showToast('Akun diperbarui');
    if (id === state.activeAccountId) loadActiveAccountMail(true);
  } else {
    const acc = await window.vicGmail.addAccount(payload);
    closeModal('modal-account');
    showToast('Akun Gmail berhasil disimpan!');
    if (acc) switchAccount(acc.id);
  }
});

// Bulk Import Modal
function openBulkModal() {
  document.getElementById('bulk-textarea').value = '';
  openModal('modal-bulk');
  setTimeout(() => document.getElementById('bulk-textarea').focus(), 40);
}
document.getElementById('btn-bulk-add').addEventListener('click', openBulkModal);
document.getElementById('empty-btn-bulk').addEventListener('click', openBulkModal);

document.getElementById('form-bulk').addEventListener('submit', async (e) => {
  e.preventDefault();
  const rawText = document.getElementById('bulk-textarea').value;
  const defaultGroup = document.getElementById('bulk-group').value.trim() || 'Umum';
  const res = await window.vicGmail.bulkAddAccounts({ rawText, defaultGroup });
  closeModal('modal-bulk');
  showToast(`Berhasil menambahkan ${res.count} akun!`);
  if (res.accounts && res.accounts.length > 0 && !state.activeAccountId) {
    switchAccount(res.accounts[0].id);
  }
});

// Bulk Selection / Bulk Edit / Bulk Delete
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
  if (state.selectedIds.size === 0) return showToast('Pilih minimal 1 akun terlebih dahulu');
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

document.getElementById('btn-bulk-delete').addEventListener('click', async () => {
  const ids = Array.from(state.selectedIds);
  if (ids.length === 0) return showToast('Pilih minimal 1 akun terlebih dahulu');
  const ok = await window.vicGmail.confirmDialog({
    title: 'Hapus Massal Akun Gmail',
    message: `Hapus ${ids.length} akun Gmail yang dipilih?`,
    detail: 'Data akun lokal akan dihapus (email di server Gmail tetap aman).'
  });
  if (ok) {
    const res = await window.vicGmail.bulkDeleteAccounts(ids);
    state.bulkMode = false;
    state.selectedIds.clear();
    showToast(`Berhasil menghapus ${res.count} akun!`);
  }
});

// Compose / Reply / Delete Email
btnCompose.addEventListener('click', () => {
  document.getElementById('modal-compose-title').textContent = '✉️ Tulis Email Baru';
  document.getElementById('compose-in-reply-to').value = '';
  document.getElementById('compose-to').value = '';
  document.getElementById('compose-subject').value = '';
  document.getElementById('compose-body').value = '';
  openModal('modal-compose');
});

document.getElementById('btn-reply-mail').addEventListener('click', () => {
  if (!state.currentEmail) return;
  document.getElementById('modal-compose-title').textContent = '↩ Balas Email';
  document.getElementById('compose-in-reply-to').value = state.currentEmail.messageId || '';
  document.getElementById('compose-to').value = state.currentEmail.fromAddress || '';
  const subj = state.currentEmail.subject || '';
  document.getElementById('compose-subject').value = subj.startsWith('Re:') ? subj : `Re: ${subj}`;
  document.getElementById('compose-body').value = '';
  openModal('modal-compose');
});

document.getElementById('form-compose').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-send-mail');
  btn.disabled = true;
  btn.textContent = 'Mengirim...';
  const res = await window.vicGmail.sendEmail({
    accountId: state.activeAccountId,
    to: document.getElementById('compose-to').value.trim(),
    subject: document.getElementById('compose-subject').value.trim(),
    text: document.getElementById('compose-body').value,
    inReplyTo: document.getElementById('compose-in-reply-to').value
  });
  btn.disabled = false;
  btn.textContent = '🚀 Kirim Email';
  if (res.ok) {
    closeModal('modal-compose');
    showToast('✅ Email berhasil terkirim!');
  } else {
    showToast(`Gagal mengirim email: ${res.error}`, 4500);
  }
});

document.getElementById('btn-delete-mail').addEventListener('click', async () => {
  if (!state.currentEmail || !state.selectedUid) return;
  const ok = await window.vicGmail.confirmDialog({
    title: 'Hapus Email',
    message: 'Hapus email ini dari Gmail?',
    detail: state.currentEmail.subject || ''
  });
  if (!ok) return;
  const res = await window.vicGmail.deleteMessage(
    state.activeAccountId,
    state.currentMailbox,
    state.selectedUid
  );
  if (res.ok) {
    state.messages = state.messages.filter((m) => m.uid !== state.selectedUid);
    state.selectedUid = null;
    state.currentEmail = null;
    renderMailList();
    renderEmailReader();
    showToast('Email dihapus');
  } else {
    showToast(`Gagal menghapus email: ${res.error}`, 4000);
  }
});

// Settings & Backup
document.getElementById('btn-settings').addEventListener('click', () => {
  document.getElementById('set-google-client-id').value = state.settings.googleClientId || '';
  document.getElementById('set-google-client-secret').value = state.settings.googleClientSecret || '';
  openModal('modal-settings');
});
document.getElementById('btn-export-json').addEventListener('click', async () => {
  const res = await window.vicGmail.exportAccounts();
  if (!res.canceled) showToast('Backup daftar akun berhasil disimpan');
});
document.getElementById('btn-import-json').addEventListener('click', async () => {
  const res = await window.vicGmail.importAccounts();
  if (res.error) showToast(`Gagal import: ${res.error}`);
  else if (!res.canceled) showToast(`Berhasil import ${res.imported} akun baru`);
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
    if (ev.silent) showToast(`🚀 Update VIC GMAIL v${ev.latestVersion} tersedia!`);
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
    btnInstallNow.textContent = document.body.classList.contains('platform-win32')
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
  const prevActive = state.activeAccountId;
  state.accounts = payload.accounts || [];
  state.settings = { ...state.settings, ...(payload.settings || {}) };
  state.activeAccountId = payload.activeAccountId || null;
  state.unreadMap = payload.unreadMap || {};
  renderAll();
  if (state.activeAccountId && state.activeAccountId !== prevActive) {
    loadActiveAccountMail(true);
  }
});

window.vicGmail.onAppMetrics((m) => {
  if (!m) return;
  metricsCpu.textContent = `CPU ${m.cpuPercent.toFixed(1)}%`;
  const ramLabel =
    m.appRamMB >= 1024 ? `${(m.appRamMB / 1024).toFixed(2)} GB` : `${m.appRamMB} MB`;
  metricsRam.textContent = `RAM ${ramLabel}`;

  metricsDot.classList.remove('ok', 'warn', 'high');
  if (m.appRamMB >= 2048) metricsDot.classList.add('high');
  else if (m.appRamMB >= 1024) metricsDot.classList.add('warn');
  else metricsDot.classList.add('ok');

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
  state.unreadMap = initial.unreadMap || {};
  renderAll();
  if (state.activeAccountId) {
    loadActiveAccountMail(true);
  }
})();
