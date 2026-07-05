const fs = require('fs');
const https = require('https');
const http = require('http');
const path = require('path');
const { fork } = require('child_process');
const { app, BrowserWindow, ipcMain, session, shell, safeStorage, globalShortcut } = require('electron');
const { createTray } = require('./tray');
const { getManagedBotToken } = require('./token-vault');
const { createAuthService } = require('./auth-service');
const { createLicenseStore } = require('./license');
const packageMetadata = require('./package.json');
const { resolveUrl, detectPlatform } = require('./media-resolver');

const APP_EDITION = normalizeEdition(process.env.DROPZONE_EDITION || packageMetadata.dropzoneEdition || 'free');
const APP_ID = APP_EDITION === 'pro' ? 'com.dropzone.pro' : 'com.dropzone.free';
const APP_NAME = APP_EDITION === 'pro' ? 'DropZone Pro' : 'DropZone Free';

if (!app.isPackaged) {
  app.setPath('userData', path.join(__dirname, `.dropzone-user-data-${APP_EDITION}`));
}
app.setAppUserModelId(APP_ID);
app.setName(APP_NAME);
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-gpu-compositing');
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('in-process-gpu');
app.commandLine.appendSwitch('disable-features', 'VizDisplayCompositor');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const BOT_INVITE_URL = 'https://discord.com/oauth2/authorize?client_id=1510245062187946024&permissions=66560&integration_type=0&scope=bot';
const MISSING_CHANNEL_MESSAGE = 'Discord channel is not configured. Open Setup, paste a channel ID, then test the connection.';
const ENV_PATH = path.join(__dirname, '.env');

const UPDATE_CHECK_URL = (process.env.UPDATE_CHECK_URL || '').replace(/\/+$/, '');
const APP_DOWNLOAD_URL = 'https://dropzone.app';
const DEFAULT_CONFIG = {
  BOT_TOKEN: getManagedBotToken(),
  CHANNEL_ID: 'REPLACE_ME',
  WS_PORT: '3069',
  DISPLAY_DURATION_MS: '5000',
  MAX_QUEUE_SIZE: '20',
  DEFAULT_VOLUME: '0.8',
  MAX_VIDEO_DURATION_MS: '30000',
  HTTP_PORT: '3070',
  STREAM_WIDTH: '1920',
  STREAM_HEIGHT: '1080',
  RANDOMIZE_POSITION: 'true',
  DEFAULT_POSITION: 'center',
  PLAY_DROP_SOUND: 'false',
  DROP_SOUND: 'Pop',
  TEXT_TO_SPEECH_ENABLED: 'false',
  TTS_PROVIDER: 'google',
  TTS_LANGUAGE: 'auto',
  MUTE_WHEN_FOCUSED: 'false',
  ENTRY_ANIMATION: 'Pop In',
  SHOW_AUTHOR_TAG: 'true',
  AUTHOR_TAG_COLOR: '#00D0FF',
  PER_USER_COOLDOWN_ENABLED: 'false',
  PER_USER_COOLDOWN_SECONDS: '10',
  GLOBAL_COOLDOWN_ENABLED: 'false',
  GLOBAL_COOLDOWN_SECONDS: '2',
  LAUNCH_AT_STARTUP: 'false',
  START_MINIMIZED: 'false',
  SKIP_SHORTCUT: 'CmdOrCtrl+Shift+X',
  CLEAR_SHORTCUT: 'CmdOrCtrl+Shift+Z',
};

let launcherWindow = null;
let overlayWindow = null;
let botProcess = null;
let botStatus = 'stopped';
let botError = '';
let overlayClients = 0;
let connectionInfo = null;
let dropsToday = 0;
let dropsTodayKey = new Date().toDateString();
let liveFeed = [];
let history = [];
let accountState = null;
let queueState = {
  connected: false,
  waiting: 0,
  maxQueueSize: Number(DEFAULT_CONFIG.MAX_QUEUE_SIZE),
  isShowing: false,
  current: null,
  items: [],
  updatedAt: null
};
let moderationData = { bans: [], timeouts: [] };
let pendingUpdate = null;

function moderationPath() {
  return path.join(app.getPath('userData'), 'moderation.json');
}

function loadModeration() {
  try {
    const p = moderationPath();
    if (fs.existsSync(p)) {
      moderationData = JSON.parse(fs.readFileSync(p, 'utf8'));
      const now = Date.now();
      moderationData.timeouts = moderationData.timeouts.filter((t) => t.until > now);
    }
  } catch (e) {
    moderationData = { bans: [], timeouts: [] };
  }
}

function saveModeration() {
  try {
    const now = Date.now();
    moderationData.timeouts = moderationData.timeouts.filter((t) => t.until > now);
    const p = moderationPath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(moderationData, null, 2), 'utf8');
  } catch (e) {
    console.error('Failed to save moderation data:', e.message);
  }
}

function sendBotModeration() {
  if (!botProcess || !botProcess.connected) return;
  try {
    botProcess.send({
      type: 'moderation:update',
      bans: moderationData.bans,
      timeouts: moderationData.timeouts
    });
  } catch (error) {
    console.error('Failed to send moderation to bot:', error.message);
  }
}

function buildUserStats() {
  const userMap = new Map();
  const seen = new Set();
  const all = [...history, ...liveFeed];
  for (const record of all) {
    if (!record.authorId) continue;
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    if (!userMap.has(record.authorId)) {
      userMap.set(record.authorId, {
        authorId: record.authorId,
        author: record.author,
        avatar: record.avatar,
        dropCount: 0,
        firstDrop: record.timestamp,
        lastDrop: record.timestamp
      });
    }
    const u = userMap.get(record.authorId);
    u.dropCount++;
    if (record.timestamp < u.firstDrop) u.firstDrop = record.timestamp;
    if (record.timestamp > u.lastDrop) u.lastDrop = record.timestamp;
  }
  return Array.from(userMap.values()).sort((a, b) => b.lastDrop - a.lastDrop);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
const licenseStore = createLicenseStore({ app, safeStorage });
const authService = createAuthService({ app, shell, safeStorage });

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!launcherWindow || launcherWindow.isDestroyed()) {
      createLauncher();
      return;
    }

    if (launcherWindow.isMinimized()) launcherWindow.restore();
    launcherWindow.show();
    launcherWindow.focus();
  });
}

function configPath() {
  return app.isPackaged ? path.join(app.getPath('userData'), '.env') : ENV_PATH;
}

function runtimeCwd() {
  return app.isPackaged ? app.getPath('userData') : __dirname;
}

function appIconPath() {
  return path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

function normalizeEdition(value) {
  return String(value || '').trim().toLowerCase() === 'pro' ? 'pro' : 'free';
}

function isProEdition() {
  if (licenseStore.isPro()) return true;
  return APP_EDITION === 'pro';
}

function editionFeatures() {
  const pro = isProEdition();
  return {
    videoDrops: pro,
    textToSpeech: pro,
    customization: pro,
    customSounds: pro,
    cooldowns: pro,
    historyExport: pro,
    maxQueue: true,
    maxQueueSize: 1000,
    watermark: !pro
  };
}

function buildLicenseState() {
  return licenseStore.loadLicense();
}

function overlayConfigPayload(config = readConfig()) {
  const effectiveConfig = effectiveConfigForPlan(config);
  return {
    displayDurationMs: Number(effectiveConfig.DISPLAY_DURATION_MS || DEFAULT_CONFIG.DISPLAY_DURATION_MS),
    maxQueueSize: Number(effectiveConfig.MAX_QUEUE_SIZE || DEFAULT_CONFIG.MAX_QUEUE_SIZE),
    maxVideoDurationMs: Number(effectiveConfig.MAX_VIDEO_DURATION_MS || DEFAULT_CONFIG.MAX_VIDEO_DURATION_MS),
    defaultVolume: Number(effectiveConfig.DEFAULT_VOLUME || DEFAULT_CONFIG.DEFAULT_VOLUME),
    randomizePosition: effectiveConfig.RANDOMIZE_POSITION !== 'false',
    defaultPosition: effectiveConfig.DEFAULT_POSITION || DEFAULT_CONFIG.DEFAULT_POSITION,
    playDropSound: effectiveConfig.PLAY_DROP_SOUND === 'true',
    dropSound: effectiveConfig.DROP_SOUND || DEFAULT_CONFIG.DROP_SOUND,
    textToSpeechEnabled: effectiveConfig.TEXT_TO_SPEECH_ENABLED === 'true',
    textToSpeechUrl: `http://localhost:${effectiveConfig.HTTP_PORT || DEFAULT_CONFIG.HTTP_PORT}/tts`,
    textToSpeechLanguage: effectiveConfig.TTS_LANGUAGE || DEFAULT_CONFIG.TTS_LANGUAGE,
    muteWhenFocused: effectiveConfig.MUTE_WHEN_FOCUSED === 'true',
    entryAnimation: effectiveConfig.ENTRY_ANIMATION || DEFAULT_CONFIG.ENTRY_ANIMATION,
    showAuthorTag: effectiveConfig.SHOW_AUTHOR_TAG !== 'false',
    authorTagColor: effectiveConfig.AUTHOR_TAG_COLOR || DEFAULT_CONFIG.AUTHOR_TAG_COLOR,
    allowVideoDrops: isProEdition(),
    watermark: !isProEdition()
  };
}

function botRuntimeConfigPayload(config = readConfig()) {
  const runtimeConfig = {
    ...effectiveConfigForPlan(config),
    DROPZONE_EDITION: APP_EDITION,
    WATERMARK: isProEdition() ? 'false' : 'true',
    ALLOW_VIDEO_DROPS: isProEdition() ? 'true' : 'false'
  };
  delete runtimeConfig.BOT_TOKEN;
  return runtimeConfig;
}

function sendBotConfig(config = readConfig()) {
  if (!botProcess || !botProcess.connected) return;

  try {
    botProcess.send({
      type: 'config:update',
      config: botRuntimeConfigPayload(config)
    });
  } catch (error) {
    setBotError(error.message || 'Failed to update bot settings.');
  }
}

function readConfig() {
  const config = { ...DEFAULT_CONFIG };
  const targetPath = configPath();

  if (!fs.existsSync(targetPath)) {
    return config;
  }

  const contents = fs.readFileSync(targetPath, 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const index = trimmed.indexOf('=');
    if (index === -1) continue;

    const key = trimmed.slice(0, index).trim();
    const value = trimmed.slice(index + 1).trim();
    if (key === 'BOT_TOKEN') continue;
    if (Object.prototype.hasOwnProperty.call(config, key)) {
      config[key] = value;
    }
  }

  if (config.TTS_PROVIDER === 'edge' || config.TTS_PROVIDER === 'webspeech') {
    config.TTS_PROVIDER = 'google';
    fs.writeFileSync(targetPath, fs.readFileSync(targetPath, 'utf8').replace(/^TTS_PROVIDER=.+$/m, 'TTS_PROVIDER=google'), 'utf8');
  }

  config.BOT_TOKEN = getManagedBotToken();
  return config;
}

function saveConfig(nextConfig) {
  const currentConfig = readConfig();
  const config = { ...DEFAULT_CONFIG };

  for (const key of Object.keys(config)) {
    if (key === 'BOT_TOKEN') continue;
    const raw = nextConfig && typeof nextConfig[key] !== 'undefined' ? nextConfig[key] : currentConfig[key];
    config[key] = sanitizeEnvValue(raw);
  }

  config.BOT_TOKEN = getManagedBotToken();

  const body = Object.keys(DEFAULT_CONFIG)
    .filter((key) => key !== 'BOT_TOKEN')
    .map((key) => `${key}=${config[key]}`)
    .join('\n');

  const targetPath = configPath();
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, `${body}\n`, 'utf8');
  return config;
}

function sanitizeEnvValue(value) {
  return String(value == null ? '' : value).replace(/\r?\n/g, '').trim();
}

function isConfigured(value) {
  return Boolean(value && value !== 'REPLACE_ME' && !value.includes('your_'));
}

function applyStartupSettings(config) {
  try {
    app.setLoginItemSettings({
      openAtLogin: config.LAUNCH_AT_STARTUP === 'true',
      path: app.getPath('exe')
    });
  } catch (e) {
    console.error('Failed to set login item:', e.message);
  }
}

function compareVersions(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function checkForUpdates() {
  if (!UPDATE_CHECK_URL) return;
  console.log('Update check: checking', UPDATE_CHECK_URL);
  try {
    const data = await httpGetJson(UPDATE_CHECK_URL);
    console.log('Update check: server response', JSON.stringify(data));
    const serverVersion = String(data.version || '').trim();
    const currentVersion = app.getVersion();
    console.log('Update check: server=' + serverVersion + ' local=' + currentVersion);
    if (!serverVersion) return;
    if (compareVersions(serverVersion, currentVersion) > 0) {
      console.log('Update check: update available v' + serverVersion);
      pendingUpdate = {
        version: serverVersion,
        currentVersion,
        downloadUrl: data.downloadUrl || APP_DOWNLOAD_URL,
        notes: data.notes || ''
      };
      broadcastState();
    } else {
      console.log('Update check: no update needed');
    }
  } catch (e) {
    console.log('Update check failed:', e.message);
  }
}

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https') ? https : http;
    const request = mod.request(url, { method: 'GET', timeout: 10000 }, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          try { resolve(JSON.parse(body)); } catch (e) { reject(new Error('Invalid JSON: ' + e.message)); }
        } else {
          reject(new Error('HTTP ' + response.statusCode + ': ' + body.slice(0, 200)));
        }
      });
    });
    request.on('error', reject);
    request.on('timeout', () => { request.destroy(new Error('Request timed out')); });
    request.end();
  });
}

function publicConfig(config = readConfig()) {
  return {
    ...config,
    BOT_TOKEN: ''
  };
}

function isProAccount() {
  return isProEdition();
}

function planFeatures() {
  if (isProEdition()) return editionFeatures();

  return {
    maxQueueSize: 1000,
    maxQueue: true,
    videoDrops: false,
    textToSpeech: false,
    customization: false,
    customSounds: false,
    cooldowns: false,
    historyExport: false,
    watermark: true
  };
}

function effectiveConfigForPlan(config = readConfig()) {
  if (isProEdition()) return config;

  const features = planFeatures();
  return {
    ...config,
    MAX_QUEUE_SIZE: String(Math.min(Number(config.MAX_QUEUE_SIZE || DEFAULT_CONFIG.MAX_QUEUE_SIZE), features.maxQueueSize || 10)),
    TEXT_TO_SPEECH_ENABLED: 'false',
    PLAY_DROP_SOUND: 'false',
    RANDOMIZE_POSITION: DEFAULT_CONFIG.RANDOMIZE_POSITION,
    DEFAULT_POSITION: DEFAULT_CONFIG.DEFAULT_POSITION,
    DROP_SOUND: DEFAULT_CONFIG.DROP_SOUND,
    ENTRY_ANIMATION: DEFAULT_CONFIG.ENTRY_ANIMATION,
    SHOW_AUTHOR_TAG: DEFAULT_CONFIG.SHOW_AUTHOR_TAG,
    AUTHOR_TAG_COLOR: DEFAULT_CONFIG.AUTHOR_TAG_COLOR,
    PER_USER_COOLDOWN_ENABLED: 'false',
    GLOBAL_COOLDOWN_ENABLED: 'false'
  };
}

function currentDayCheck() {
  const today = new Date().toDateString();
  if (today !== dropsTodayKey) {
    dropsTodayKey = today;
    dropsToday = 0;
  }
}

function inferDropType(payload) {
  const attachments = payload && Array.isArray(payload.attachments) ? payload.attachments : [];
  if (attachments.length === 0) return 'TEXT';
  let type = 'TEXT';
  for (const attachment of attachments) {
    const haystack = `${attachment && attachment.kind ? attachment.kind : ''} ${attachment && attachment.type ? attachment.type : ''} ${attachment && attachment.url ? attachment.url : ''} ${attachment && attachment.name ? attachment.name : ''}`.toLowerCase();
    if (haystack.includes('video') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(haystack)) return 'VIDEO';
    if (haystack.includes('audio') || /\.(mp3|ogg|wav|flac|m4a|aac|opus)(\?|$)/i.test(haystack)) type = 'AUDIO';
    else if (isGifAttachment(attachment)) type = 'GIF';
    else if (haystack.includes('image') || /\.(jpe?g|png|webp|avif)(\?|$)/i.test(haystack)) type = 'IMAGE';
  }
  return type;
}

function isGifAttachment(attachment) {
  if (!attachment) return false;
  const type = `${attachment.type || ''}`.toLowerCase();
  const name = `${attachment.name || ''}`.toLowerCase();
  const url = `${attachment.url || ''}`.toLowerCase();
  if (type === 'image/gif') return true;
  if (/\.gif$/i.test(name)) return true;
  if (/\.gif(\?|$)/i.test(url)) return true;
  const urlPath = url.split('?')[0];
  if (/\.gif$/i.test(urlPath)) return true;
  return false;
}

function dropPreview(payload) {
  const attachment = payload && Array.isArray(payload.attachments) ? payload.attachments[0] : null;
  return {
    thumbnail: attachment && inferDropType(payload) !== 'VIDEO' ? attachment.url : '',
    url: attachment ? attachment.url : '',
    fileName: attachment && attachment.name ? attachment.name : payload && payload.text ? payload.text.slice(0, 42) : 'Discord drop'
  };
}

function buildDropRecord(payload) {
  const preview = dropPreview(payload);
  return {
    id: payload._dropId || `history-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    author: payload.author || 'Discord',
    authorId: payload.authorId || '',
    avatar: payload.avatar || '',
    text: payload.text || '',
    type: inferDropType(payload),
    thumbnail: preview.thumbnail,
    url: preview.url,
    fileName: preview.fileName,
    timestamp: payload.timestamp || Date.now(),
    duration: inferDropType(payload) === 'VIDEO' ? '0:14' : `${Math.round(Number(readConfig().DISPLAY_DURATION_MS || 5000) / 1000)}s`,
    payload
  };
}

function addDrop(payload) {
  currentDayCheck();
  dropsToday += 1;
  const record = buildDropRecord(payload);
  liveFeed = [record, ...liveFeed].slice(0, 50);
  history = [record, ...history].slice(0, 500);
  broadcastState();
}

function buildState() {
  const config = readConfig();
  currentDayCheck();

  return {
    version: app.getVersion(),
    appName: APP_NAME,
    edition: {
      name: APP_EDITION,
      label: APP_NAME,
      isPro: isProEdition(),
      features: editionFeatures()
    },
    license: buildLicenseState(),
    config: publicConfig(config),
    hasBotToken: isConfigured(config.BOT_TOKEN),
    setupComplete: isConfigured(config.BOT_TOKEN) && isConfigured(config.CHANNEL_ID),
    botStatus,
    botError,
    botRunning: Boolean(botProcess),
    overlayRunning: Boolean(overlayWindow && !overlayWindow.isDestroyed()),
    overlayClients,
    connectionInfo,
    browserSourceUrl: `http://localhost:${config.HTTP_PORT || DEFAULT_CONFIG.HTTP_PORT}`,
    streamResolution: {
      width: config.STREAM_WIDTH || DEFAULT_CONFIG.STREAM_WIDTH,
      height: config.STREAM_HEIGHT || DEFAULT_CONFIG.STREAM_HEIGHT
    },
    stats: {
      dropsToday,
      queueSize: queueState.waiting,
      connected: overlayClients
    },
    account: accountState || authService.getCachedAccount(config),
    queue: queueState,
    feed: liveFeed,
    history,
    moderation: {
      bans: moderationData.bans,
      timeouts: moderationData.timeouts.filter((t) => t.until > Date.now())
    },
    updateAvailable: pendingUpdate
  };
}

function sendLauncher(channel, payload) {
  if (!launcherWindow || launcherWindow.isDestroyed()) return;
  launcherWindow.webContents.send(channel, payload);
}

function broadcastState() {
  sendLauncher('launcher:state', buildState());
}

async function refreshAccountState() {
  accountState = await authService.getAccountState(readConfig());
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return accountState;
}

function setBotStatus(status) {
  botStatus = status;
  broadcastState();
}

function setBotError(message) {
  botError = message || '';
  broadcastState();
}

function boundsPath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function readWindowBounds() {
  try {
    const saved = JSON.parse(fs.readFileSync(boundsPath(), 'utf8'));
    return {
      width: Math.max(960, Number(saved.width) || 1080),
      height: Math.max(640, Number(saved.height) || 720),
      x: Number.isFinite(saved.x) ? saved.x : undefined,
      y: Number.isFinite(saved.y) ? saved.y : undefined
    };
  } catch {
    return { width: 1080, height: 720 };
  }
}

function saveWindowBounds(win) {
  if (!win || win.isDestroyed()) return;
  fs.mkdirSync(path.dirname(boundsPath()), { recursive: true });
  fs.writeFileSync(boundsPath(), JSON.stringify(win.getBounds(), null, 2), 'utf8');
}

function installCsp() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          [
            "default-src 'self'",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' data: https://fonts.gstatic.com",
            "img-src 'self' data: https: http:",
            "media-src 'self' data: blob: https: http:",
            "connect-src 'self' ws://localhost:* http://localhost:* https://discord.com https:",
            "object-src 'none'",
            "base-uri 'self'"
          ].join('; ')
        ]
      }
    });
  });
}

function createLauncher() {
  if (launcherWindow && !launcherWindow.isDestroyed()) {
    launcherWindow.show();
    launcherWindow.focus();
    broadcastState();
    return launcherWindow;
  }

  const savedBounds = readWindowBounds();
  launcherWindow = new BrowserWindow({
    title: APP_NAME,
    ...savedBounds,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    backgroundColor: '#020511',
    icon: appIconPath(),
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  launcherWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
  launcherWindow.once('ready-to-show', () => {
    const cfg = readConfig();
    applyStartupSettings(cfg);
    if (cfg.START_MINIMIZED === 'true') {
      launcherWindow.minimize();
    } else {
      launcherWindow.show();
    }
  });
  launcherWindow.webContents.once('did-finish-load', broadcastState);
  launcherWindow.on('resize', () => saveWindowBounds(launcherWindow));
  launcherWindow.on('move', () => saveWindowBounds(launcherWindow));
  launcherWindow.on('closed', () => {
    launcherWindow = null;
  });

  return launcherWindow;
}

function createOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.show();
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    broadcastState();
    return overlayWindow;
  }

  overlayWindow = new BrowserWindow({
    title: 'meme-overlay',
    fullscreen: true,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    icon: appIconPath(),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  overlayWindow.setIgnoreMouseEvents(true);
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    queueState = {
      connected: false,
      waiting: 0,
      maxQueueSize: Number(readConfig().MAX_QUEUE_SIZE || DEFAULT_CONFIG.MAX_QUEUE_SIZE),
      isShowing: false,
      current: null,
      items: [],
      updatedAt: new Date().toISOString()
    };
    broadcastState();
  });

  createTray(overlayWindow, {
    openLauncher: createLauncher,
    getState: buildState,
    skipCurrent: () => sendToOverlay('overlay:skip-current'),
    clearQueue: () => sendToOverlay('overlay:clear-queue')
  });
  broadcastState();
  return overlayWindow;
}

function closeOverlay() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.close();
}

function sendToOverlay(channel, payload) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return false;
  overlayWindow.webContents.send(channel, payload);
  return true;
}

function startBot() {
  if (botProcess) {
    setBotStatus('running');
    return;
  }

  const config = readConfig();
  if (!isConfigured(config.CHANNEL_ID)) {
    setBotError(MISSING_CHANNEL_MESSAGE);
    setBotStatus('stopped');
    return;
  }

  const runtimeConfig = botRuntimeConfigPayload(config);
  botError = '';
  setBotStatus('starting');

  botProcess = fork(path.join(__dirname, 'bot.js'), [], {
    cwd: runtimeCwd(),
    env: {
      ...process.env,
      ...runtimeConfig
    },
    silent: true,
    windowsHide: true
  });

  botProcess.on('message', (message) => {
    if (!message || typeof message !== 'object') return;

    if (message.type === 'drop' && message.payload) {
      addDrop(message.payload);
      return;
    }

    if (message.type === 'overlay_clients') {
      overlayClients = Number(message.count) || 0;
      broadcastState();
      return;
    }

    if (message.type === 'queue_size') {
      queueState = {
        ...queueState,
        waiting: Number(message.size) || 0,
        updatedAt: new Date().toISOString()
      };
      broadcastState();
      return;
    }

    if (message.type === 'fatal') {
      setBotError(message.message || 'Bot process failed.');
      setBotStatus('stopped');
    }
  });

  botProcess.stdout.on('data', () => {});
  botProcess.stderr.on('data', (chunk) => {
    const text = String(chunk || '').trim();
    if (text.includes('EADDRINUSE')) {
      setBotError('DropZone is already running or ports 3069/3070 are in use. Close other DropZone windows from the tray or Task Manager, then start again.');
    } else if (text) {
      setBotError(text.split(/\r?\n/)[0]);
    }
  });

  botProcess.on('spawn', () => {
    botError = '';
    setBotStatus('running');
    sendBotModeration();
  });
  botProcess.on('error', (error) => {
    botProcess = null;
    setBotError(error.message || 'Bot process failed to start.');
    setBotStatus('stopped');
  });
  botProcess.on('exit', (code) => {
    botProcess = null;
    overlayClients = 0;
    if (botStatus !== 'stopping' && code) {
      if (!botError) setBotError(`Bot process stopped with code ${code}.`);
    }
    setBotStatus('stopped');
  });
}

function stopBot() {
  if (!botProcess) {
    setBotStatus('stopped');
    return;
  }

  setBotStatus('stopping');
  botProcess.kill();
}

function discordRequest(pathname, token) {
  return new Promise((resolve, reject) => {
    const request = https.request({
      hostname: 'discord.com',
      path: `/api/v10${pathname}`,
      method: 'GET',
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': 'DropZone/1.0'
      }
    }, (response) => {
      let body = '';
      response.on('data', (chunk) => {
        body += chunk;
      });
      response.on('end', () => {
        const parsed = body ? safeJson(body) : {};
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(parsed);
          return;
        }

        reject(new Error(parsed.message || `Discord returned HTTP ${response.statusCode}`));
      });
    });

    request.on('error', reject);
    request.setTimeout(12000, () => {
      request.destroy(new Error('Discord connection timed out'));
    });
    request.end();
  });
}

function safeJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

function discordGuildIconUrl(guild) {
  if (!guild || !guild.id || !guild.icon) return '';
  const extension = String(guild.icon).startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${extension}?size=128`;
}

async function testDiscordConnection(configPatch) {
  const current = readConfig();
  const token = getManagedBotToken();
  const hasChannelPatch = configPatch && Object.prototype.hasOwnProperty.call(configPatch, 'CHANNEL_ID');
  const channelId = sanitizeEnvValue(hasChannelPatch ? configPatch.CHANNEL_ID : current.CHANNEL_ID);

  if (!isConfigured(token)) {
    return { ok: false, message: 'Managed Discord credential failed to load. Reinstall DropZone.' };
  }

  if (!isConfigured(channelId)) {
    return { ok: false, message: 'Channel ID is missing.' };
  }

  try {
    const [bot, channel] = await Promise.all([
      discordRequest('/users/@me', token),
      discordRequest(`/channels/${channelId}`, token)
    ]);

    let guild = null;
    if (channel.guild_id) {
      try {
        guild = await discordRequest(`/guilds/${channel.guild_id}`, token);
      } catch {
        guild = null;
      }
    }

    connectionInfo = {
      channelId,
      botUsername: bot.username || 'DropZone Bot',
      botAvatar: bot.id && bot.avatar ? `https://cdn.discordapp.com/avatars/${bot.id}/${bot.avatar}.png` : '',
      channelName: channel.name ? `#${channel.name}` : `#${channelId}`,
      serverName: guild && guild.name ? guild.name : 'Discord server',
      serverIcon: discordGuildIconUrl(guild),
      serverId: guild && guild.id ? guild.id : channel.guild_id || '',
      channelType: channel.type
    };
    broadcastState();

    return {
      ok: true,
      message: `Connected to ${connectionInfo.channelName} in ${connectionInfo.serverName}`,
      connectionInfo
    };
  } catch (error) {
    return { ok: false, message: error.message || 'Discord connection failed.' };
  }
}

function postTestDrop() {
  const config = readConfig();
  const port = Number(config.HTTP_PORT || DEFAULT_CONFIG.HTTP_PORT);

  return new Promise((resolve, reject) => {
    const body = '{}';
    const request = http.request({
      hostname: 'localhost',
      port,
      path: '/test',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (response) => {
      let data = '';
      response.on('data', (chunk) => {
        data += chunk;
      });
      response.on('end', () => {
        resolve({ statusCode: response.statusCode, body: data });
      });
    });

    request.on('error', reject);
    request.write(body);
    request.end();
  });
}

ipcMain.handle('window:action', (event, action) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return false;

  if (action === 'minimize') win.minimize();
  if (action === 'maximize') {
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  }
  if (action === 'close') win.close();
  return true;
});

ipcMain.handle('launcher:get-state', () => buildState());

ipcMain.handle('launcher:auth-discord', async () => {
  accountState = await authService.signInWithDiscord(readConfig());
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return buildState();
});

ipcMain.handle('launcher:auth-logout', async () => {
  await authService.signOut();
  accountState = await authService.getAccountState(readConfig());
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return buildState();
});

ipcMain.handle('launcher:billing-refresh', async () => {
  await refreshAccountState();
  return buildState();
});

ipcMain.handle('launcher:billing-checkout', async () => {
  const session = await authService.createCheckoutSession(readConfig());
  if (session && session.url) await shell.openExternal(session.url);
  return { ok: true, url: session && session.url ? session.url : '' };
});

ipcMain.handle('launcher:save-config', (_event, config) => {
  const previous = readConfig();
  const saved = saveConfig(config);
  if (saved.CHANNEL_ID !== previous.CHANNEL_ID && (!connectionInfo || connectionInfo.channelId !== saved.CHANNEL_ID)) {
    connectionInfo = null;
  }
  sendToOverlay('overlay:config', overlayConfigPayload(saved));
  sendBotConfig(saved);
  broadcastState();
  registerGlobalShortcuts(saved);
  applyStartupSettings(saved);
  return {
    ok: true,
    config: publicConfig(saved),
    hasBotToken: isConfigured(saved.BOT_TOKEN)
  };
});

ipcMain.handle('launcher:test-connection', (_event, config) => testDiscordConnection(config));

ipcMain.handle('launcher:start-bot', () => {
  startBot();
  return buildState();
});

ipcMain.handle('launcher:stop-bot', () => {
  stopBot();
  return buildState();
});

ipcMain.handle('launcher:launch-overlay', () => {
  createOverlay();
  return buildState();
});

ipcMain.handle('launcher:close-overlay', () => {
  closeOverlay();
  return buildState();
});

ipcMain.handle('launcher:skip-current', () => {
  sendToOverlay('overlay:skip-current');
  return buildState();
});

ipcMain.handle('launcher:clear-queue', () => {
  sendToOverlay('overlay:clear-queue');
  return buildState();
});

ipcMain.handle('launcher:move-queue-item', (_event, payload) => {
  sendToOverlay('overlay:move-queued', payload);
  return buildState();
});

ipcMain.handle('launcher:remove-queue-item', (_event, id) => {
  sendToOverlay('overlay:remove-queued', id);
  return buildState();
});

ipcMain.handle('moderation:get-users', () => buildUserStats());

ipcMain.handle('moderation:ban-user', (_event, { userId, reason }) => {
  if (moderationData.bans.find((b) => b.userId === userId)) {
    return { ok: false, error: 'User is already banned.' };
  }
  moderationData.bans.push({ userId, reason: reason || '', bannedAt: Date.now() });
  saveModeration();
  sendBotModeration();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('moderation:unban-user', (_event, { userId }) => {
  moderationData.bans = moderationData.bans.filter((b) => b.userId !== userId);
  saveModeration();
  sendBotModeration();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('moderation:timeout-user', (_event, { userId, reason, durationMinutes }) => {
  const existing = moderationData.timeouts.find((t) => t.userId === userId);
  const until = Date.now() + (Number(durationMinutes) || 10) * 60 * 1000;
  if (existing) {
    existing.until = until;
    existing.reason = reason || existing.reason;
  } else {
    moderationData.timeouts.push({ userId, reason: reason || '', until, timedOutAt: Date.now() });
  }
  saveModeration();
  sendBotModeration();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('moderation:remove-timeout', (_event, { userId }) => {
  moderationData.timeouts = moderationData.timeouts.filter((t) => t.userId !== userId);
  saveModeration();
  sendBotModeration();
  broadcastState();
  return { ok: true };
});

ipcMain.handle('launcher:replay-drop', async (_event, id) => {
  const record = history.find((item) => item.id === id) || liveFeed.find((item) => item.id === id);
  if (record && record.payload) {
    const payload = JSON.parse(JSON.stringify(record.payload));
    if (Array.isArray(payload.attachments)) {
      await Promise.all(payload.attachments.map(async (attachment) => {
        if (attachment.originalUrl && detectPlatform(attachment.originalUrl)) {
          try {
            const resolved = await resolveUrl(attachment.originalUrl);
            if (resolved && resolved.url) {
              attachment.url = resolved.url;
              attachment.kind = resolved.kind;
              attachment.type = resolved.kind;
              if (resolved.width) attachment.width = resolved.width;
              if (resolved.height) attachment.height = resolved.height;
              if (resolved.title) attachment.name = resolved.title;
              if (resolved.duration) attachment.duration = resolved.duration;
            }
          } catch (error) {
            console.warn(`Re-resolve failed for ${attachment.originalUrl}: ${error.message}`);
          }
        }
      }));
    }
    sendToOverlay('overlay:enqueue-drop', payload);
  }
  return buildState();
});

ipcMain.handle('launcher:seed-feed', () => {
  const now = Date.now();
  const samples = [
    {
      author: 'StarlightGamer',
      authorId: '112233445566778800',
      avatar: 'https://cdn.discordapp.com/avatars/112233445566778800/abc123def456.png',
      text: 'Let\'s gooo first drop of the stream! 🔥',
      attachments: []
    },
    {
      author: 'PixelQueen',
      authorId: '223344556677889900',
      avatar: 'https://cdn.discordapp.com/avatars/223344556677889900/789abc012def.png',
      text: 'Check out this sick edit',
      attachments: [
        { url: 'https://picsum.photos/id/1/400/300', name: 'sunset-edit.png', kind: 'image', type: 'image/png' }
      ]
    },
    {
      author: 'RageQuitter99',
      authorId: '334455667788990011',
      avatar: 'https://cdn.discordapp.com/avatars/334455667788990011/def789abc012.png',
      text: 'me when the dev pushes to prod on Friday',
      attachments: [
        { url: 'https://media.giphy.com/media/l0HlNQ03J5JxX6lva/giphy.gif', name: 'friday-deploy.gif', kind: 'image', type: 'image/gif' }
      ]
    },
    {
      author: 'ClipHarvest',
      authorId: '445566778899001122',
      avatar: 'https://cdn.discordapp.com/avatars/445566778899001122/012def789abc.png',
      text: 'Best moment from tonight\'s stream',
      attachments: [
        { url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4', name: 'clip.mp4', kind: 'video', type: 'video/mp4', width: 1920, height: 1080 }
      ]
    },
    {
      author: 'SoundByte',
      authorId: '556677889900112233',
      avatar: 'https://cdn.discordapp.com/avatars/556677889900112233/abc789def012.png',
      text: 'new intro sound drop',
      attachments: [
        { url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', name: 'intro.mp3', kind: 'audio', type: 'audio/mp3' }
      ]
    },
    {
      author: 'MemeLord42',
      authorId: '667788990011223344',
      avatar: 'https://cdn.discordapp.com/avatars/667788990011223344/def012abc789.png',
      text: 'chat absolutely cooked this one 💀',
      attachments: [
        { url: 'https://picsum.photos/id/237/400/300', name: 'dog-meme.png', kind: 'image', type: 'image/png' }
      ]
    },
    {
      author: 'VibeChecker',
      authorId: '778899001122334455',
      avatar: 'https://cdn.discordapp.com/avatars/778899001122334455/012abc789def.png',
      text: 'POG',
      attachments: []
    },
    {
      author: 'StreamFiend',
      authorId: '889900112233445566',
      avatar: 'https://cdn.discordapp.com/avatars/889900112233445566/789def012abc.png',
      text: 'raid incoming 🚀',
      attachments: [
        { url: 'https://media.giphy.com/media/ICOgUNjpvO0PC/giphy.gif', name: 'raid.gif', kind: 'image', type: 'image/gif' }
      ]
    },
    {
      author: 'DJ_Dropzone',
      authorId: '990011223344556677',
      avatar: 'https://cdn.discordapp.com/avatars/990011223344556677/abc012def789.png',
      text: 'feel the bass',
      attachments: [
        { url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', name: 'bass.mp3', kind: 'audio', type: 'audio/mp3' }
      ]
    }
  ];

  const records = samples.map((sample, i) => {
    const payload = {
      _dropId: `seed-${now}-${i}`,
      ...sample,
      timestamp: now - (samples.length - 1 - i) * 30000
    };
    return buildDropRecord(payload);
  });

  liveFeed = [...records, ...liveFeed].slice(0, 50);
  history = [...records, ...history].slice(0, 500);
  dropsToday += records.length;
  broadcastState();
  return buildState();
});

ipcMain.handle('launcher:test-drop', async () => {
  const sent = sendToOverlay('overlay:test-drop');
  return { ok: sent, error: sent ? null : 'Overlay is not running' };
});

ipcMain.handle('launcher:open-invite', async () => {
  await shell.openExternal(BOT_INVITE_URL);
  return { ok: true };
});

ipcMain.handle('launcher:open-url', async (_event, url) => {
  const value = String(url || '');
  if (!/^https?:\/\//i.test(value)) return { ok: false };
  await shell.openExternal(value);
  return { ok: true };
});

ipcMain.handle('launcher:resolve-url', async (_event, url) => {
  const value = String(url || '').trim();
  if (!value) return { ok: false, error: 'No URL provided' };
  try {
    const result = await resolveUrl(value);
    if (result && result.url) {
      return { ok: true, url: result.url, kind: result.kind, title: result.title, platform: result.platform };
    }
    return { ok: false, error: 'Could not resolve URL' };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

ipcMain.handle('launcher:license-load', () => {
  return licenseStore.loadLicense();
});

ipcMain.handle('launcher:license-activate', async (_event, token) => {
  const result = await licenseStore.activateLicense(token);
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return result;
});

ipcMain.handle('launcher:license-deactivate', async () => {
  const result = await licenseStore.deactivateLicense();
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return result;
});

ipcMain.handle('launcher:license-verify', (_event, token) => {
  return licenseStore.verifyCode(String(token || '').trim());
});

ipcMain.handle('launcher:license-refresh', async () => {
  const result = await licenseStore.refreshLicense();
  broadcastState();
  sendToOverlay('overlay:config', overlayConfigPayload());
  sendBotConfig();
  return result;
});

ipcMain.on('overlay:queue-state', (_event, state) => {
  queueState = {
    connected: Boolean(state && state.connected),
    waiting: Number(state && state.waiting) || 0,
    maxQueueSize: Number(state && state.maxQueueSize) || Number(readConfig().MAX_QUEUE_SIZE || DEFAULT_CONFIG.MAX_QUEUE_SIZE),
    isShowing: Boolean(state && state.isShowing),
    current: state && state.current ? state.current : null,
    items: Array.isArray(state && state.items) ? state.items : [],
    updatedAt: state && state.updatedAt ? state.updatedAt : new Date().toISOString()
  };
  broadcastState();
});

if (gotSingleInstanceLock) {
  app.whenReady().then(async () => {
    installCsp();
    accountState = await authService.getAccountState(readConfig());
    loadModeration();

    if (process.argv.includes('--overlay-only')) {
      createOverlay();
    } else {
      createLauncher();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createLauncher();
      }
    });

    registerGlobalShortcuts(readConfig());
    checkForUpdates();
  });
}

function registerGlobalShortcuts(config) {
  const cfg = config || readConfig();
  globalShortcut.unregisterAll();

  const shortcuts = {
    [cfg.SKIP_SHORTCUT || 'CmdOrCtrl+Shift+X']: () => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('overlay:skip-current');
      }
    },
    [cfg.CLEAR_SHORTCUT || 'CmdOrCtrl+Shift+Z']: () => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('overlay:clear-queue');
      }
    }
  };

  for (const [accelerator, callback] of Object.entries(shortcuts)) {
    try {
      const registered = globalShortcut.register(accelerator, callback);
      if (!registered) {
        console.warn(`Failed to register global shortcut: ${accelerator}`);
      }
    } catch (err) {
      console.warn(`Invalid shortcut key: ${accelerator} (${err.message})`);
    }
  }
}

app.on('before-quit', () => {
  globalShortcut.unregisterAll();
  if (botProcess) {
    botProcess.kill();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
