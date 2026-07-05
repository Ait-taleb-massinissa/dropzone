/**
 * DropZone license server.
 *
 * Config via environment variables:
 *   PORT                        — HTTP port (default 3456)
 *   DZ_PRIVATE_KEY              — base64 Ed25519 private key for signing tokens
 *   ADMIN_SECRET                — secret key for /api/generate endpoint
 *   LEMON_SQUEEZY_CHECKOUT_URL  — Lemon Squeezy checkout URL for the Buy button
 *
 * Endpoints:
 *   POST /api/generate  — Admin: create license codes
 *   POST /api/purchase  — Public: buy & generate a license code (simulated)
 *   POST /api/activate  — Public: redeem a code, returns signed token
 *   GET  /api/codes     — Admin: list all generated codes
 *   GET  /api/config    — Public: returns website config (checkout URL)
 *   GET  /api/health    — Health check
 */
const express = require('express');
require('dotenv').config({ path: __dirname + '/.env' });
const initSqlJs = require('sql.js');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const nacl = require('tweetnacl');

// ---------- helpers ----------
const PRIVATE_KEY = (process.env.DZ_PRIVATE_KEY || '').trim();
const ADMIN_SECRET = (process.env.ADMIN_SECRET || 'change-me').trim();
const LEMON_SQUEEZY_CHECKOUT_URL = (process.env.LEMON_SQUEEZY_CHECKOUT_URL || '').trim();

function b64ToBytes(s) { return Buffer.from(s, 'base64'); }

function randomBase36(length) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let num = 0n;
  for (const b of crypto.randomBytes(Math.ceil(length * 6 / 8))) num = (num << 8n) + BigInt(b);
  let result = '';
  for (let i = 0; i < length; i++) { result = chars[Number(num % 36n)] + result; num /= 36n; }
  return result;
}

function generateShortCode() {
  const raw = randomBase36(8);
  return 'DZPR-' + raw.slice(0, 4) + '-' + raw.slice(4);
}

function generateToken(expiresAtSeconds) {
  if (!PRIVATE_KEY) throw new Error('DZ_PRIVATE_KEY not set');

  const expiry = expiresAtSeconds || 0;
  const nonce = crypto.randomBytes(2).readUInt16BE(0);

  const payload = new Uint8Array(8);
  const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  dv.setUint32(0, expiry);
  dv.setUint16(4, nonce);
  payload[6] = 2; // version 2 = server-signed
  payload[7] = 0;

  const secretKey = b64ToBytes(PRIVATE_KEY);
  const signature = nacl.sign.detached(payload, secretKey);

  const combined = new Uint8Array(72);
  combined.set(payload, 0);
  combined.set(signature, 8);

  let num = 0n;
  for (const b of combined) num = (num << 8n) + BigInt(b);
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let base36 = '';
  while (num > 0n) { base36 = chars[Number(num % 36n)] + base36; num /= 36n; }
  base36 = base36.padStart(112, '0');

  const groups = [];
  for (let i = 0; i < base36.length; i += 4) groups.push(base36.slice(i, i + 4));
  return 'DZPR-' + groups.join('-');
}

// ---------- main ----------
async function main() {
  const SQL = await initSqlJs();

  const dbPath = process.env.DB_PATH || path.join(__dirname, 'licenses.db');
  let db;

  // Load or create database
  if (fs.existsSync(dbPath)) {
    const buf = fs.readFileSync(dbPath);
    db = new SQL.Database(buf);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS licenses (
      code TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER DEFAULT 0,
      used_at INTEGER,
      activated_token TEXT
    )
  `);
  db.run('PRAGMA journal_mode=WAL');

  function generateUniqueCode() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = generateShortCode();
      const stmt = db.prepare('SELECT 1 FROM licenses WHERE code = ?');
      stmt.bind([code]);
      const exists = stmt.step();
      stmt.free();
      if (!exists) return code;
    }
    throw new Error('Could not generate unique code after 100 attempts');
  }

  function saveDb() {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }

  const app = express();
  app.use(express.json());

  // Serve the website built from ../website/dist
  app.use(express.static(path.join(__dirname, '..', 'website', 'dist')));

  // Legal pages
  app.get('/terms', (_req, res) => res.sendFile(path.join(__dirname, '..', 'website', 'dist', 'terms.html')));
  app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, '..', 'website', 'dist', 'privacy.html')));
  app.get('/refund', (_req, res) => res.sendFile(path.join(__dirname, '..', 'website', 'dist', 'refund.html')));

  // Health
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: 1 }));

  // Public config for the website
  app.get('/api/config', (_req, res) => {
    res.json({
      checkoutUrl: LEMON_SQUEEZY_CHECKOUT_URL || null
    });
  });

  // Version — returns latest app version for update checks
  app.get('/api/version', (_req, res) => {
    res.json({
      version: process.env.APP_VERSION || '1.1.0',
      downloadUrl: process.env.APP_DOWNLOAD_URL || 'https://dropzone.app'
    });
  });

  // Download — serves the latest installer
  app.get('/api/download', (_req, res) => {
    const installerPath = path.join(__dirname, '..', 'dist', 'DropZone-Setup-1.1.0-x64.exe');
    if (fs.existsSync(installerPath)) {
      res.download(installerPath, 'DropZone-Setup-1.1.0-x64.exe');
    } else {
      res.status(404).json({ error: 'Installer not found' });
    }
  });

  // Purchase — simulates payment, generates a lifetime code
  app.post('/api/purchase', (_req, res) => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const code = generateUniqueCode();
      db.run('INSERT INTO licenses (code, created_at, expires_at) VALUES (?, ?, ?)', [code, now, 0]);
      saveDb();
      res.json({ ok: true, code });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Generate license codes (admin only)
  app.post('/api/generate', (req, res) => {
    const { secret, count = 1, days = 365 } = req.body || {};
    if (!secret || secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Invalid admin secret' });
    }
    if (typeof count !== 'number' || count < 1 || count > 100) {
      return res.status(400).json({ error: 'count must be 1-100' });
    }

    const now = Math.floor(Date.now() / 1000);
    const expiresAt = days > 0 ? now + days * 86400 : 0;
    const codes = [];

    db.run('BEGIN TRANSACTION');
    try {
      for (let i = 0; i < count; i++) {
        const code = generateUniqueCode();
        db.run('INSERT INTO licenses (code, created_at, expires_at) VALUES (?, ?, ?)', [code, now, expiresAt]);
        codes.push(code);
      }
      db.run('COMMIT');
      saveDb();
    } catch (e) {
      db.run('ROLLBACK');
      return res.status(500).json({ error: e.message });
    }

    res.json({ ok: true, codes });
  });

  // List all generated codes (admin only)
  app.get('/api/codes', (req, res) => {
    const secret = String(req.query.secret || req.headers['x-admin-secret'] || '');
    if (!secret || secret !== ADMIN_SECRET) {
      return res.status(401).json({ error: 'Invalid admin secret' });
    }
    try {
      const stmt = db.prepare('SELECT code, created_at, expires_at, used, used_at FROM licenses ORDER BY created_at DESC');
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      stmt.free();
      res.json({ ok: true, codes: rows });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Activate a license code (public)
  app.post('/api/activate', (req, res) => {
    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'code is required' });
    }

    // Normalize
    const normalized = code.trim().toUpperCase().replace(/^DZPR[-\s]*/i, '').replace(/[^0-9A-Z]/g, '');
    const fullCode = 'DZPR-' + normalized.slice(0, 4) + '-' + normalized.slice(4, 8);

    const stmt = db.prepare('SELECT * FROM licenses WHERE code = ?');
    stmt.bind([fullCode]);
    let row = null;
    if (stmt.step()) row = stmt.getAsObject();
    stmt.free();

    if (!row) {
      return res.status(404).json({ error: 'Invalid license code' });
    }
    if (row.used) {
      return res.status(409).json({ error: 'License already used' });
    }
    if (row.expires_at !== 0 && row.expires_at * 1000 < Date.now()) {
      return res.status(410).json({ error: 'License has expired' });
    }

    try {
      const token = generateToken(row.expires_at);
      const now = Math.floor(Date.now() / 1000);
      db.run('UPDATE licenses SET used = 1, used_at = ?, activated_token = ? WHERE code = ?', [now, token, fullCode]);
      saveDb();
      res.json({ ok: true, token, expiresAt: row.expires_at });
    } catch (e) {
      res.status(500).json({ error: 'Token generation failed: ' + e.message });
    }
  });

  const PORT = process.env.PORT || 3456;
  app.listen(PORT, () => {
    console.log(`DropZone license server running on http://localhost:${PORT}`);
    if (!PRIVATE_KEY) console.warn('WARNING: DZ_PRIVATE_KEY not set — activation will fail');
    if (ADMIN_SECRET === 'change-me') console.warn('WARNING: ADMIN_SECRET is default — change it in production');
  });
}

main().catch(e => {
  console.error('Failed to start:', e);
  process.exit(1);
});
