const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const nodemailer = require('nodemailer');

function normalizeAppPassword(pass) {
  return String(pass || '').replace(/\s+/g, '').trim();
}

function createImapClient(email, appPassword) {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: {
      user: String(email || '').trim(),
      pass: normalizeAppPassword(appPassword)
    },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000
  });
}

function formatFriendlyError(err) {
  const msg = String(err?.responseText || err?.message || err || 'Gagal terhubung ke Gmail');
  if (
    msg.includes('AUTHENTICATIONFAILED') ||
    msg.includes('Invalid credentials') ||
    msg.includes('Application-specific password required')
  ) {
    return 'Email atau App Password salah. Pastikan 2-Step Verification aktif dan gunakan 16 digit App Password Google (bukan password login biasa).';
  }
  if (msg.includes('ETIMEDOUT') || msg.includes('ENOTFOUND') || msg.includes('ECONNREFUSED')) {
    return 'Tidak dapat terhubung ke server Gmail (imap.gmail.com). Periksa koneksi internet kamu.';
  }
  return msg;
}

function formatAddress(addrObj) {
  if (!addrObj) return '';
  if (Array.isArray(addrObj)) {
    return addrObj
      .map((a) => (a.name ? `${a.name} <${a.address}>` : a.address || ''))
      .filter(Boolean)
      .join(', ');
  }
  if (addrObj.text) return addrObj.text;
  return '';
}

async function testConnection(email, appPassword) {
  const client = createImapClient(email, appPassword);
  try {
    await client.connect();
    const status = await client.status('INBOX', { messages: true, unseen: true });
    await client.logout();
    return {
      ok: true,
      total: status.messages || 0,
      unseen: status.unseen || 0
    };
  } catch (err) {
    try { await client.close(); } catch {}
    return { ok: false, error: formatFriendlyError(err) };
  }
}

async function listFolders(account) {
  const client = createImapClient(account.email, account.appPassword);
  try {
    await client.connect();
    const list = await client.list();
    await client.logout();

    const preferredOrder = ['\\Inbox', '\\Sent', '\\All', '\\Drafts', '\\Junk', '\\Trash'];
    const labels = {
      '\\Inbox': 'Kotak Masuk (Inbox)',
      '\\Sent': 'Terkirim',
      '\\All': 'Semua Email',
      '\\Drafts': 'Draf',
      '\\Junk': 'Spam',
      '\\Trash': 'Sampah'
    };

    const folders = [];
    for (const f of list) {
      if (f.flags && f.flags.has('\\Noselect')) continue;
      const special = f.specialUse || (f.path === 'INBOX' ? '\\Inbox' : '');
      folders.push({
        path: f.path,
        name: labels[special] || f.name,
        specialUse: special
      });
    }

    folders.sort((a, b) => {
      const ia = preferredOrder.indexOf(a.specialUse);
      const ib = preferredOrder.indexOf(b.specialUse);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.name.localeCompare(b.name);
    });

    return { ok: true, folders };
  } catch (err) {
    try { await client.close(); } catch {}
    return { ok: false, error: formatFriendlyError(err), folders: [] };
  }
}

async function fetchMessages(account, mailboxPath = 'INBOX', limit = 50, searchQuery = '') {
  const client = createImapClient(account.email, account.appPassword);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(mailboxPath);
    try {
      const total = client.mailbox.exists || 0;
      const messages = [];

      if (total > 0) {
        let rangeOrUids;
        let useUid = false;

        if (searchQuery && searchQuery.trim()) {
          const q = searchQuery.trim();
          const uids = await client.search(
            { or: [{ subject: q }, { from: q }, { body: q }] },
            { uid: true }
          );
          const sliced = uids.slice(-limit);
          if (sliced.length === 0) {
            return { ok: true, messages: [], total, unseen: 0 };
          }
          rangeOrUids = sliced;
          useUid = true;
        } else {
          const startSeq = Math.max(1, total - limit + 1);
          rangeOrUids = `${startSeq}:*`;
        }

        for await (const msg of client.fetch(
          rangeOrUids,
          { uid: true, flags: true, envelope: true, internalDate: true },
          { uid: useUid }
        )) {
          const env = msg.envelope || {};
          const fromList = env.from || [];
          const fromFirst = fromList[0] || {};
          const seen = msg.flags ? msg.flags.has('\\Seen') : false;

          messages.push({
            uid: msg.uid,
            subject: env.subject || '(Tanpa Subjek)',
            fromName: fromFirst.name || fromFirst.address || 'Tidak diketahui',
            fromAddress: fromFirst.address || '',
            date: (env.date || msg.internalDate || new Date()).toISOString(),
            seen
          });
        }
      }

      // Terbaru di paling atas
      messages.sort((a, b) => new Date(b.date) - new Date(a.date));
      const unseen = messages.filter((m) => !m.seen).length;
      return { ok: true, messages, total, unseen };
    } finally {
      lock.release();
      await client.logout();
    }
  } catch (err) {
    try { await client.close(); } catch {}
    return { ok: false, error: formatFriendlyError(err), messages: [] };
  }
}

async function fetchMessageBody(account, mailboxPath = 'INBOX', uid) {
  const client = createImapClient(account.email, account.appPassword);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(mailboxPath);
    try {
      const msg = await client.fetchOne(
        uid,
        { uid: true, source: true, flags: true },
        { uid: true }
      );
      if (!msg || !msg.source) {
        return { ok: false, error: 'Email tidak ditemukan atau sudah dihapus.' };
      }

      // Tandai sudah dibaca
      try {
        await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
      } catch {}

      const parsed = await simpleParser(msg.source);

      // Buat versi teks bersih fallback jika email hanya punya HTML
      let plainText = parsed.text || '';
      if (!plainText && parsed.html) {
        plainText = String(parsed.html)
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/(p|div|tr|li|h[1-6])>/gi, '\n')
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }

      return {
        ok: true,
        email: {
          uid,
          messageId: parsed.messageId || '',
          subject: parsed.subject || '(Tanpa Subjek)',
          from: formatAddress(parsed.from),
          fromAddress: parsed.from?.value?.[0]?.address || '',
          to: formatAddress(parsed.to),
          cc: formatAddress(parsed.cc),
          date: (parsed.date || new Date()).toISOString(),
          text: plainText,
          html: typeof parsed.html === 'string' ? parsed.html : '',
          attachments: (parsed.attachments || []).map((a) => ({
            filename: a.filename || 'lampiran',
            contentType: a.contentType || 'application/octet-stream',
            size: a.size || 0
          }))
        }
      };
    } finally {
      lock.release();
      await client.logout();
    }
  } catch (err) {
    try { await client.close(); } catch {}
    return { ok: false, error: formatFriendlyError(err) };
  }
}

async function deleteMessage(account, mailboxPath = 'INBOX', uid) {
  const client = createImapClient(account.email, account.appPassword);
  try {
    await client.connect();
    const lock = await client.getMailboxLock(mailboxPath);
    try {
      await client.messageDelete(uid, { uid: true });
      return { ok: true };
    } finally {
      lock.release();
      await client.logout();
    }
  } catch (err) {
    try { await client.close(); } catch {}
    return { ok: false, error: formatFriendlyError(err) };
  }
}

async function sendEmail(account, { to, subject, text, inReplyTo, references }) {
  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: String(account.email || '').trim(),
        pass: normalizeAppPassword(account.appPassword)
      }
    });

    const info = await transporter.sendMail({
      from: account.name ? `"${account.name}" <${account.email}>` : account.email,
      to,
      subject,
      text,
      inReplyTo: inReplyTo || undefined,
      references: references || undefined
    });

    return { ok: true, messageId: info.messageId };
  } catch (err) {
    return { ok: false, error: formatFriendlyError(err) };
  }
}

module.exports = {
  testConnection,
  listFolders,
  fetchMessages,
  fetchMessageBody,
  deleteMessage,
  sendEmail,
  normalizeAppPassword
};
