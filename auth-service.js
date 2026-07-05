const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');

const AUTH_CALLBACK_PATH = '/auth/callback';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_AUTH_REDIRECT_PORT = 38997;
const DEFAULT_BILLING_RETURN_URL = 'https://dropzone.app/billing/return';

function trimTrailingSlash(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function htmlResponse(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #020511; color: #f4f8ff; font-family: Arial, sans-serif; }
    main { width: min(520px, calc(100vw - 32px)); padding: 28px; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; background: #080d22; }
    h1 { margin: 0 0 10px; font-size: 24px; }
    p { margin: 0; color: #aeb8d4; line-height: 1.5; }
  </style>
</head>
<body><main><h1>${title}</h1><p>${body}</p></main></body>
</html>`;
}

function describeAuthCallbackError(error) {
  const message = String(error || '').trim();
  if (/unable to exchange external code/i.test(message)) {
    return [
      message,
      '',
      'Discord OAuth is reaching Supabase, but Supabase cannot exchange Discord\'s code.',
      'Check that Discord has the Supabase callback URL, and that Supabase has the matching Discord Client ID and Client Secret.'
    ].join('\n');
  }

  return message;
}

function createDefaultAccount(config, overrides = {}) {
  const configured = Boolean(trimTrailingSlash(config.SUPABASE_URL) && String(config.SUPABASE_ANON_KEY || '').trim());
  const active = Boolean(overrides.active);

  return {
    configured,
    authenticated: false,
    user: null,
    plan: active ? 'pro' : 'free',
    status: active ? 'active' : 'free',
    active,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    checkoutAvailable: configured,
    portalAvailable: false,
    lastSyncedAt: null,
    error: '',
    features: {
      maxQueueSize: active ? 1000 : 10,
      maxQueue: active,
      textToSpeech: active,
      customSounds: active,
      cooldowns: active,
      historyExport: active,
      watermark: !active
    },
    ...overrides
  };
}

function profileFromUser(user) {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  return {
    id: user.id,
    email: user.email || metadata.email || '',
    name: metadata.full_name || metadata.name || metadata.user_name || metadata.preferred_username || user.email || 'Discord user',
    avatarUrl: metadata.avatar_url || metadata.picture || ''
  };
}

function createAuthService({ app, shell, safeStorage }) {
  let cachedSession = null;
  let cachedAccount = null;

  function sessionPath() {
    return path.join(app.getPath('userData'), 'auth-session.json');
  }

  function sessionEnvelope(session) {
    const body = JSON.stringify(session);
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return {
        encrypted: true,
        data: safeStorage.encryptString(body).toString('base64')
      };
    }

    return {
      encrypted: false,
      data: body
    };
  }

  function unpackSessionEnvelope(envelope) {
    if (!envelope || typeof envelope !== 'object') return null;
    if (envelope.encrypted) {
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      return JSON.parse(safeStorage.decryptString(Buffer.from(String(envelope.data || ''), 'base64')));
    }

    return JSON.parse(String(envelope.data || '{}'));
  }

  function readStoredSession() {
    if (cachedSession) return cachedSession;

    try {
      const raw = fs.readFileSync(sessionPath(), 'utf8');
      cachedSession = unpackSessionEnvelope(JSON.parse(raw));
      return cachedSession;
    } catch {
      cachedSession = null;
      return null;
    }
  }

  function writeStoredSession(session) {
    cachedSession = session;
    fs.mkdirSync(path.dirname(sessionPath()), { recursive: true });
    fs.writeFileSync(sessionPath(), JSON.stringify(sessionEnvelope(session), null, 2), 'utf8');
  }

  function clearStoredSession() {
    cachedSession = null;
    cachedAccount = null;
    try {
      fs.unlinkSync(sessionPath());
    } catch {
      // Session file is already gone.
    }
  }

  function getSupabaseUrl(config) {
    return trimTrailingSlash(config.SUPABASE_URL);
  }

  function getFunctionsUrl(config) {
    const explicit = trimTrailingSlash(config.SUPABASE_FUNCTIONS_URL);
    return explicit || `${getSupabaseUrl(config)}/functions/v1`;
  }

  function getAuthRedirectPort(config) {
    const value = Number(config.AUTH_REDIRECT_PORT || DEFAULT_AUTH_REDIRECT_PORT);
    return Number.isFinite(value) && value > 0 ? value : DEFAULT_AUTH_REDIRECT_PORT;
  }

  function getReturnUrl(config) {
    return String(config.BILLING_RETURN_URL || DEFAULT_BILLING_RETURN_URL).trim() || DEFAULT_BILLING_RETURN_URL;
  }

  function hasSupabaseConfig(config) {
    return Boolean(getSupabaseUrl(config) && String(config.SUPABASE_ANON_KEY || '').trim());
  }

  async function requestJson(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);

    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      const text = await response.text();
      let parsed = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { message: text };
      }

      if (!response.ok) {
        const message = parsed.error_description || parsed.error || parsed.message || `HTTP ${response.status}`;
        throw new Error(message);
      }

      return parsed;
    } finally {
      clearTimeout(timer);
    }
  }

  async function exchangeCodeForSession(config, code, codeVerifier) {
    return requestJson(`${getSupabaseUrl(config)}/auth/v1/token?grant_type=pkce`, {
      method: 'POST',
      headers: {
        apikey: config.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        auth_code: code,
        code_verifier: codeVerifier
      })
    });
  }

  async function refreshStoredSession(config, session) {
    if (!session || !session.refresh_token) return null;

    const refreshed = await requestJson(`${getSupabaseUrl(config)}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: config.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        refresh_token: session.refresh_token
      })
    });

    writeStoredSession(refreshed);
    return refreshed;
  }

  async function getValidSession(config) {
    if (!hasSupabaseConfig(config)) return null;

    const session = readStoredSession();
    if (!session || !session.access_token) return null;

    const expiresAt = Number(session.expires_at || 0);
    const expiresSoon = expiresAt && expiresAt * 1000 < Date.now() + 60000;
    if (!expiresSoon) return session;

    try {
      return await refreshStoredSession(config, session);
    } catch (error) {
      clearStoredSession();
      throw error;
    }
  }

  async function invokeFunction(config, name, payload = {}, retry = true) {
    const session = await getValidSession(config);
    if (!session || !session.access_token) {
      throw new Error('Sign in with Discord first.');
    }

    try {
      return await requestJson(`${getFunctionsUrl(config)}/${name}`, {
        method: 'POST',
        headers: {
          apikey: config.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
    } catch (error) {
      if (!retry || !session.refresh_token || !/401|jwt|token|unauthorized/i.test(error.message)) {
        throw error;
      }

      await refreshStoredSession(config, session);
      return invokeFunction(config, name, payload, false);
    }
  }

  async function fetchLicense(config) {
    return invokeFunction(config, 'license-status', {}, true);
  }

  async function getAccountState(config) {
    if (!hasSupabaseConfig(config)) {
      cachedAccount = createDefaultAccount(config, {
        error: 'Supabase URL and anon key are not configured.'
      });
      return cachedAccount;
    }

    try {
      const session = await getValidSession(config);
      if (!session) {
        cachedAccount = createDefaultAccount(config);
        return cachedAccount;
      }

      let license = null;
      try {
        license = await fetchLicense(config);
      } catch (error) {
        license = {
          plan: 'free',
          status: 'unknown',
          active: false,
          error: error.message || 'Could not refresh license.'
        };
      }

      cachedAccount = createDefaultAccount(config, {
        authenticated: true,
        user: profileFromUser(session.user),
        plan: license.plan || (license.active ? 'pro' : 'free'),
        status: license.status || 'free',
        active: Boolean(license.active),
        currentPeriodEnd: license.currentPeriodEnd || null,
        cancelAtPeriodEnd: Boolean(license.cancelAtPeriodEnd),
        lastSyncedAt: new Date().toISOString(),
        error: license.error || ''
      });

      return cachedAccount;
    } catch (error) {
      cachedAccount = createDefaultAccount(config, {
        error: error.message || 'Could not load account.'
      });
      return cachedAccount;
    }
  }

  function getCachedAccount(config) {
    return cachedAccount || createDefaultAccount(config);
  }

  async function signInWithDiscord(config) {
    if (!hasSupabaseConfig(config)) {
      throw new Error('Configure SUPABASE_URL and SUPABASE_ANON_KEY first.');
    }

    const port = getAuthRedirectPort(config);
    const redirectUrl = `http://127.0.0.1:${port}${AUTH_CALLBACK_PATH}`;
    const codeVerifier = base64Url(crypto.randomBytes(64));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
    const params = new URLSearchParams({
      provider: 'discord',
      redirect_to: redirectUrl,
      scopes: 'identify email',
      code_challenge: codeChallenge,
      code_challenge_method: 's256'
    });
    const loginUrl = `${getSupabaseUrl(config)}/auth/v1/authorize?${params.toString()}`;

    let settled = false;
    let server = null;

    const callbackPromise = new Promise((resolve, reject) => {
      server = http.createServer(async (request, response) => {
        if (settled) {
          response.writeHead(409, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(htmlResponse('DropZone Sign In', 'This sign-in request has already been handled.'));
          return;
        }

        const requestUrl = new URL(request.url || '/', redirectUrl);
        if (requestUrl.pathname !== AUTH_CALLBACK_PATH) {
          response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(htmlResponse('DropZone Sign In', 'Unknown callback path.'));
          return;
        }

        const error = describeAuthCallbackError(requestUrl.searchParams.get('error_description') || requestUrl.searchParams.get('error'));
        const code = requestUrl.searchParams.get('code');

        if (error || !code) {
          settled = true;
          response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(htmlResponse('Sign In Failed', error || 'Supabase did not return an auth code.'));
          reject(new Error(error || 'Supabase did not return an auth code.'));
          return;
        }

        try {
          const session = await exchangeCodeForSession(config, code, codeVerifier);
          writeStoredSession(session);
          settled = true;
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(htmlResponse('Signed In', 'You can close this tab and return to DropZone.'));
          resolve(session);
        } catch (exchangeError) {
          settled = true;
          response.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(htmlResponse('Sign In Failed', exchangeError.message || 'Could not finish sign in.'));
          reject(exchangeError);
        }
      });

      server.once('error', reject);
      server.listen(port, '127.0.0.1', async () => {
        try {
          await shell.openExternal(loginUrl);
        } catch (openError) {
          reject(openError);
        }
      });
    });

    const timeout = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Discord sign in timed out.')), LOGIN_TIMEOUT_MS);
    });

    try {
      await Promise.race([callbackPromise, timeout]);
      return getAccountState(config);
    } finally {
      if (server) server.close();
    }
  }

  async function signOut() {
    clearStoredSession();
    return true;
  }

  async function createCheckoutSession(config) {
    return invokeFunction(config, 'create-payment-checkout', {
      variantId: config.LEMON_SQUEEZY_VARIANT_ID || undefined,
      returnUrl: getReturnUrl(config)
    });
  }

  return {
    getAccountState,
    getCachedAccount,
    signInWithDiscord,
    signOut,
    createCheckoutSession
  };
}

module.exports = {
  createAuthService
};
