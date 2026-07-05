const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const nacl = require('tweetnacl');

const KEY_PREFIX = 'DZPR-';
const LICENSE_FILE = 'license.json';
const LS_API_BASE = 'https://api.lemonsqueezy.com/v1/licenses';

// Ed25519 public key — embedded in the app, used to verify legacy licenses.
const PUBLIC_KEY_B64 = 'LzYluEFxpouUUF4wWDvTd5pT24r7D9pD8al2iHjCkKk=';

function b64ToBytes(s) {
  return Buffer.from(s, 'base64');
}

function bytesToBase36(bytes) {
  let num = 0n;
  for (const b of bytes) num = (num << 8n) + BigInt(b);
  if (num === 0n) return '0';
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let r = '';
  while (num > 0n) { r = chars[Number(num % 36n)] + r; num /= 36n; }
  return r;
}

function base36ToArray(s, len) {
  let num = 0n;
  for (const c of s) {
    const d = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'.indexOf(c);
    if (d === -1) throw new Error('Invalid base36 char');
    num = num * 36n + BigInt(d);
  }
  const out = new Uint8Array(len);
  for (let i = len - 1; i >= 0; i--) { out[i] = Number(num & 0xFFn); num >>= 8n; }
  return out;
}

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase().replace(/^DZPR[-\s]*/i, '').replace(/[^0-9A-Z]/g, '');
}

function formatDisplay(hex) {
  const g = [];
  for (let i = 0; i < hex.length; i += 4) g.push(hex.slice(i, i + 4));
  return KEY_PREFIX + g.join('-');
}

function verifyCode(code) {
  try {
    const raw = normalizeCode(code);
    if (raw.length < 10) return { valid: false, reason: 'Code too short.' };

    const decoded = base36ToArray(raw, 72);

    const payload = decoded.slice(0, 8);
    const signature = decoded.slice(8, 72);

    const publicKey = b64ToBytes(PUBLIC_KEY_B64);

    const ok = nacl.sign.detached.verify(payload, signature, publicKey);
    if (!ok) return { valid: false, reason: 'Invalid signature.' };

    const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const expiresAt = dv.getUint32(0);
    const nonce = dv.getUint16(4);
    const ver = payload[6];
    const flags = payload[7];

    if (expiresAt !== 0 && expiresAt * 1000 < Date.now()) {
      return { valid: false, reason: 'License has expired.', expired: true };
    }

    return {
      valid: true,
      plan: 'pro',
      edition: 'pro',
      type: expiresAt === 0 ? 'lifetime' : 'subscription',
      customerId: '',
      issuedAt: null,
      expiresAt: expiresAt || null,
      active: true,
      nonce,
      version: ver,
      flags
    };
  } catch (e) {
    return { valid: false, reason: 'Invalid code format.' };
  }
}

function generateCode(expiresAtSeconds, privateKeyB64) {
  const now = Math.floor(Date.now() / 1000);
  const expiry = expiresAtSeconds || 0;
  const nonce = crypto.randomBytes(2).readUInt16BE(0);

  const payload = new Uint8Array(8);
  const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  dv.setUint32(0, expiry);
  dv.setUint16(4, nonce);
  payload[6] = 1;
  payload[7] = 0;

  const secretKey = b64ToBytes(privateKeyB64 || '');
  const signature = nacl.sign.detached(payload, secretKey);

  const combined = new Uint8Array(72);
  combined.set(payload, 0);
  combined.set(signature, 8);

  return formatDisplay(bytesToBase36(combined));
}

// ---------- Lemon Squeezy API ----------

const LS_HEADERS = {
  'Accept': 'application/json',
  'Content-Type': 'application/x-www-form-urlencoded'
};

function isLemonSqueezyKey(code) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(code).trim());
}

function lsResultToLicenseState(data, instanceId) {
  const lk = data.license_key;
  const expiresAt = lk.expires_at ? new Date(lk.expires_at).getTime() / 1000 : 0;
  return {
    valid: true,
    plan: 'pro',
    edition: 'pro',
    type: lk.expires_at ? 'subscription' : 'lifetime',
    customerId: String(data.meta.customer_id || ''),
    customerName: data.meta.customer_name || '',
    customerEmail: data.meta.customer_email || '',
    issuedAt: lk.created_at ? new Date(lk.created_at).getTime() : null,
    expiresAt: expiresAt || null,
    active: lk.status === 'active' || lk.status === 'inactive',
    lsKeyId: lk.id,
    lsInstanceId: instanceId || null,
    productName: data.meta.product_name || '',
    variantName: data.meta.variant_name || ''
  };
}

async function lsActivate(licenseKey, instanceName) {
  const params = new URLSearchParams();
  params.append('license_key', licenseKey);
  params.append('instance_name', instanceName);
  const res = await fetch(LS_API_BASE + '/activate', {
    method: 'POST',
    headers: LS_HEADERS,
    body: params
  });
  const data = await res.json();
  if (!data.activated) return { valid: false, reason: data.error || 'Activation failed' };
  return lsResultToLicenseState(data, data.instance.id);
}

async function lsDeactivate(licenseKey, instanceId) {
  const params = new URLSearchParams();
  params.append('license_key', licenseKey);
  params.append('instance_id', instanceId);
  const res = await fetch(LS_API_BASE + '/deactivate', {
    method: 'POST',
    headers: LS_HEADERS,
    body: params
  });
  const data = await res.json();
  return { deactivated: data.deactivated, error: data.error };
}

async function lsValidate(licenseKey, instanceId) {
  const params = new URLSearchParams();
  params.append('license_key', licenseKey);
  if (instanceId) params.append('instance_id', instanceId);
  const res = await fetch(LS_API_BASE + '/validate', {
    method: 'POST',
    headers: LS_HEADERS,
    body: params
  });
  const data = await res.json();
  if (!data.valid) {
    if (data.license_key && data.license_key.status === 'expired') {
      return { valid: false, reason: 'License has expired.', expired: true };
    }
    if (data.license_key && data.license_key.status === 'disabled') {
      return { valid: false, reason: 'License has been disabled.' };
    }
    return { valid: false, reason: data.error || 'License not valid' };
  }
  return lsResultToLicenseState(data, data.instance ? data.instance.id : null);
}

// ---------- persistence ----------

function licensePath(userDataPath) {
  return path.join(userDataPath, LICENSE_FILE);
}

function licenseStateFromResult(result) {
  if (!result || !result.valid) {
    return {
      active: false, valid: false, plan: 'free', edition: 'free',
      type: null, customerId: '', issuedAt: null, expiresAt: null,
      reason: (result && result.reason) || '', hasLicense: false
    };
  }
  return {
    active: Boolean(result.active), valid: true, plan: result.plan,
    edition: result.edition, type: result.type, customerId: result.customerId || '',
    issuedAt: result.issuedAt || null, expiresAt: result.expiresAt || null,
    reason: '', hasLicense: true,
    lsInstanceId: result.lsInstanceId || null,
    productName: result.productName || '',
    variantName: result.variantName || '',
    customerName: result.customerName || '',
    customerEmail: result.customerEmail || ''
  };
}

function createLicenseStore({ app, safeStorage }) {
  let cachedData = null;
  let cachedResult = null;

  function dataFilePath() { return licensePath(app.getPath('userData')); }

  function envelopeFor(data) {
    const body = JSON.stringify(data);
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return { encrypted: true, data: safeStorage.encryptString(body).toString('base64') };
    }
    return { encrypted: false, data: body };
  }

  function unwrapEnvelope(envelope) {
    if (!envelope || typeof envelope !== 'object') return null;
    if (envelope.encrypted) {
      if (!safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      try { return JSON.parse(safeStorage.decryptString(Buffer.from(String(envelope.data || ''), 'base64'))); } catch { return null; }
    }
    try { return JSON.parse(String(envelope.data || '{}')); } catch { return null; }
  }

  function readStored() {
    if (cachedData) return cachedData;
    try {
      const raw = fs.readFileSync(dataFilePath(), 'utf8');
      const parsed = unwrapEnvelope(JSON.parse(raw));
      cachedData = parsed && parsed.token ? parsed : null;
      return cachedData;
    } catch { cachedData = null; return null; }
  }

  function writeStored(data) {
    cachedData = data;
    fs.mkdirSync(path.dirname(dataFilePath()), { recursive: true });
    fs.writeFileSync(dataFilePath(), JSON.stringify(envelopeFor(data), null, 2), 'utf8');
  }

  function clearStored() {
    cachedData = null; cachedResult = null;
    try { fs.unlinkSync(dataFilePath()); } catch {}
  }

  function loadLicense() {
    const stored = readStored();
    if (!stored || !stored.token) { cachedResult = null; return licenseStateFromResult(null); }
    if (cachedResult) return licenseStateFromResult(cachedResult);
    // Re-verify locally if we have a cached result
    if (stored.resultCache) {
      cachedResult = stored.resultCache;
      return licenseStateFromResult(cachedResult);
    }
    // Fallback: Ed25519 verification for legacy keys
    cachedResult = verifyCode(stored.token);
    return licenseStateFromResult(cachedResult);
  }

  async function activateLicense(token) {
    const code = String(token || '').trim();

    if (isLemonSqueezyKey(code)) {
      try {
        const instanceName = os.hostname() || 'DropZone';
        const result = await lsActivate(code, instanceName);
        if (result.valid) {
          writeStored({ token: code, lsInstanceId: result.lsInstanceId, resultCache: result });
          cachedResult = result;
          return licenseStateFromResult(result);
        }
        return licenseStateFromResult(result);
      } catch (e) {
        return licenseStateFromResult({ valid: false, reason: 'Could not reach license server: ' + e.message });
      }
    }

    const result = verifyCode(code);
    if (!result.valid) return licenseStateFromResult(result);
    writeStored({ token: code, resultCache: result });
    cachedResult = result;
    return licenseStateFromResult(result);
  }

  async function deactivateLicense() {
    const stored = readStored();
    if (stored && stored.token && stored.lsInstanceId && isLemonSqueezyKey(stored.token)) {
      try { await lsDeactivate(stored.token, stored.lsInstanceId); } catch {}
    }
    clearStored();
    return licenseStateFromResult(null);
  }

  async function refreshLicense() {
    const stored = readStored();
    if (!stored || !stored.token) { cachedResult = null; return licenseStateFromResult(null); }
    if (isLemonSqueezyKey(stored.token)) {
      try {
        const result = await lsValidate(stored.token, stored.lsInstanceId);
        if (result.valid) {
          writeStored({ ...stored, resultCache: result });
          cachedResult = result;
          return licenseStateFromResult(result);
        }
        // If validation fails (expired/disabled), clear the license
        clearStored();
        return licenseStateFromResult(result);
      } catch {
        // Can't reach LS API — trust cached result
        if (cachedResult) return licenseStateFromResult(cachedResult);
        return loadLicense();
      }
    }
    return loadLicense();
  }

  function isPro() {
    const state = loadLicense();
    return Boolean(state.active && state.valid);
  }

  function getCachedToken() {
    const data = readStored();
    return data ? data.token : null;
  }

  return { loadLicense, activateLicense, deactivateLicense, refreshLicense, isPro, verifyCode, getCachedToken };
}

module.exports = { verifyCode, generateCode, formatDisplay, normalizeCode, licenseStateFromResult, createLicenseStore, isLemonSqueezyKey };
