const http = require('http');
const https = require('https');
const { URLSearchParams } = require('url');
const { shell } = require('electron');

const OAUTH_SCOPES = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
].join(' ');

function postForm(urlStr, paramsObj) {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams(paramsObj).toString();
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: 15000
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error_description || parsed.error || `HTTP ${res.statusCode}`));
            }
          } catch {
            reject(new Error(`Respon OAuth tidak valid (HTTP ${res.statusCode})`));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Koneksi OAuth timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function getJsonWithBearer(urlStr, accessToken) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`
        },
        timeout: 15000
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch {
            reject(new Error('Gagal membaca profil user Google'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Timeout membaca profil Google')));
    req.on('error', reject);
    req.end();
  });
}

async function refreshAccessToken({ clientId, clientSecret, refreshToken }) {
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Konfigurasi Google OAuth2 (Client ID / Secret / Refresh Token) belum lengkap.');
  }
  const tokens = await postForm('https://oauth2.googleapis.com/token', {
    client_id: clientId.trim(),
    client_secret: clientSecret.trim(),
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });

  return {
    accessToken: tokens.access_token,
    expiresAt: Date.now() + (Number(tokens.expires_in) || 3500) * 1000
  };
}

/**
 * Jalankan alur resmi "Sign in with Google" (OAuth2 Desktop Loopback — persis seperti Thunderbird)
 * Tanpa 2FA, tanpa App Password, dan menghasilkan refresh_token permanen!
 */
function startGoogleOAuthLogin({ clientId, clientSecret }) {
  const cleanId = String(clientId || '').trim();
  const cleanSecret = String(clientSecret || '').trim();

  if (!cleanId || !cleanSecret) {
    return Promise.resolve({
      ok: false,
      needsConfig: true,
      error: 'Google OAuth2 Client ID & Client Secret belum diisi. Silakan isi 1x di Pengaturan (⚙️).'
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const server = http.createServer();

    const finish = (result) => {
      if (settled) return;
      settled = true;
      try { server.close(); } catch {}
      resolve(result);
    };

    // Timeout 3 menit jika user tidak melanjutkan login
    const timeout = setTimeout(() => {
      finish({ ok: false, error: 'Login Google dibatalkan (timeout 3 menit).' });
    }, 180000);

    server.on('request', async (req, res) => {
      try {
        const reqUrl = new URL(req.url, 'http://127.0.0.1');
        if (reqUrl.pathname !== '/oauth2callback') {
          res.writeHead(404);
          return res.end('Not found');
        }

        const error = reqUrl.searchParams.get('error');
        const code = reqUrl.searchParams.get('code');

        if (error || !code) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            '<html><body style="font-family:sans-serif;background:#0f1117;color:#fff;text-align:center;padding:60px;"><h2>❌ Login Dibatalkan</h2><p>Kamu bisa menutup tab ini dan kembali ke VIC GMAIL.</p></body></html>'
          );
          clearTimeout(timeout);
          return finish({ ok: false, error: error || 'Kode otorisasi tidak diterima.' });
        }

        const { port } = server.address();
        const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;

        const tokens = await postForm('https://oauth2.googleapis.com/token', {
          code,
          client_id: cleanId,
          client_secret: cleanSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code'
        });

        const accessToken = tokens.access_token;
        const refreshToken = tokens.refresh_token || '';
        const expiresAt = Date.now() + (Number(tokens.expires_in) || 3500) * 1000;

        let email = '';
        let name = '';
        try {
          const profile = await getJsonWithBearer('https://www.googleapis.com/oauth2/v2/userinfo', accessToken);
          email = profile.email || '';
          name = profile.name || (email ? email.split('@')[0] : '');
        } catch {}

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          `<html><body style="font-family:-apple-system,sans-serif;background:#0f1117;color:#edf1f7;text-align:center;padding:70px;">
            <div style="max-width:440px;margin:0 auto;background:#141821;border:1px solid #262e40;border-radius:16px;padding:32px;">
              <div style="font-size:46px;margin-bottom:10px;">✅</div>
              <h2 style="margin:0 0 8px;">Login Berhasil!</h2>
              <p style="color:#94a3b8;margin:0 0 12px;">Akun <strong>${email || 'Gmail'}</strong> sudah terhubung permanen ke <strong>VIC GMAIL</strong>.</p>
              <p style="color:#4ade80;font-size:13px;margin:0;">Silakan tutup tab ini dan kembali ke aplikasi VIC GMAIL.</p>
            </div>
          </body></html>`
        );

        clearTimeout(timeout);
        finish({
          ok: true,
          email,
          name,
          accessToken,
          refreshToken,
          expiresAt
        });
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<html><body><h3>Gagal menukar token OAuth2</h3><p>${err.message}</p></body></html>`);
        clearTimeout(timeout);
        finish({ ok: false, error: err.message });
      }
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
      const authUrl =
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          client_id: cleanId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: OAUTH_SCOPES,
          access_type: 'offline',
          prompt: 'consent select_account'
        }).toString();

      shell.openExternal(authUrl);
    });

    server.on('error', (err) => {
      clearTimeout(timeout);
      finish({ ok: false, error: err.message });
    });
  });
}

module.exports = {
  startGoogleOAuthLogin,
  refreshAccessToken
};
