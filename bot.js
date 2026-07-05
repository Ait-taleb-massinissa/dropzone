require('dotenv').config();

const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');
const crypto = require('crypto');
const { Client, Events, GatewayIntentBits, Partials } = require('discord.js');
const WebSocket = require('ws');
const { getManagedBotToken } = require('./token-vault');
const { resolveUrlsInText, stripSocialUrls, detectPlatform } = require('./media-resolver');

const WS_PORT = parseInt(process.env.WS_PORT || '3069', 10);
const HTTP_PORT = parseInt(process.env.HTTP_PORT || '3070', 10);
const BOT_TOKEN = getManagedBotToken();
const EDGE_TTS_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_TTS_VERSION = '1-130.0.2849.68';
const TTS_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const GOOGLE_TTS_TIMEOUT_MS = 18000;
const ttsCache = new Map();
let runtimeConfig = buildRuntimeConfig(process.env);
const userCooldowns = new Map();
let lastGlobalDropAt = 0;

const clients = new Set();
const wss = new WebSocket.Server({ port: WS_PORT });

function clampNumber(value, min, max, fallback = min) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function readBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  const normalized = String(value || '').trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

function buildRuntimeConfig(source = {}) {
  return {
    CHANNEL_ID: String(source.CHANNEL_ID || ''),
    HTTP_PORT: clampNumber(parseInt(source.HTTP_PORT || String(HTTP_PORT), 10), 1024, 65535, HTTP_PORT),
    DISPLAY_DURATION_MS: clampNumber(parseInt(source.DISPLAY_DURATION_MS || '5000', 10), 1000, 60000, 5000),
    MAX_QUEUE_SIZE: clampNumber(parseInt(source.MAX_QUEUE_SIZE || '20', 10), 1, 1000, 20),
    MAX_VIDEO_DURATION_MS: clampNumber(parseInt(source.MAX_VIDEO_DURATION_MS || '30000', 10), 1000, 300000, 30000),
    DEFAULT_VOLUME: clampNumber(parseFloat(source.DEFAULT_VOLUME || '0.8'), 0, 1, 0.8),
    RANDOMIZE_POSITION: readBoolean(source.RANDOMIZE_POSITION, true),
    DEFAULT_POSITION: String(source.DEFAULT_POSITION || 'center'),
    PLAY_DROP_SOUND: readBoolean(source.PLAY_DROP_SOUND, false),
    DROP_SOUND: String(source.DROP_SOUND || 'Pop'),
    TEXT_TO_SPEECH_ENABLED: readBoolean(source.TEXT_TO_SPEECH_ENABLED, false),
    TTS_PROVIDER: String(source.TTS_PROVIDER || 'google').trim().toLowerCase(),
    TTS_LANGUAGE: String(source.TTS_LANGUAGE || 'auto').trim(),
    MUTE_WHEN_FOCUSED: readBoolean(source.MUTE_WHEN_FOCUSED, false),
    ENTRY_ANIMATION: String(source.ENTRY_ANIMATION || 'Pop In'),
    SHOW_AUTHOR_TAG: readBoolean(source.SHOW_AUTHOR_TAG, true),
    AUTHOR_TAG_COLOR: String(source.AUTHOR_TAG_COLOR || '#5865F2'),
    WATERMARK: readBoolean(source.WATERMARK, true),
    ALLOW_VIDEO_DROPS: readBoolean(source.ALLOW_VIDEO_DROPS, false),
    PER_USER_COOLDOWN_ENABLED: readBoolean(source.PER_USER_COOLDOWN_ENABLED, false),
    PER_USER_COOLDOWN_SECONDS: clampNumber(parseInt(source.PER_USER_COOLDOWN_SECONDS || '10', 10), 1, 86400, 10),
    GLOBAL_COOLDOWN_ENABLED: readBoolean(source.GLOBAL_COOLDOWN_ENABLED, false),
    GLOBAL_COOLDOWN_SECONDS: clampNumber(parseInt(source.GLOBAL_COOLDOWN_SECONDS || '2', 10), 1, 86400, 2)
  };
}

function overlayConfigPayload() {
  return {
    displayDurationMs: runtimeConfig.DISPLAY_DURATION_MS,
    maxQueueSize: runtimeConfig.MAX_QUEUE_SIZE,
    defaultVolume: runtimeConfig.DEFAULT_VOLUME,
    randomizePosition: runtimeConfig.RANDOMIZE_POSITION,
    defaultPosition: runtimeConfig.DEFAULT_POSITION,
    playDropSound: runtimeConfig.PLAY_DROP_SOUND,
    dropSound: runtimeConfig.DROP_SOUND,
    textToSpeechEnabled: runtimeConfig.TEXT_TO_SPEECH_ENABLED,
    textToSpeechUrl: `http://localhost:${runtimeConfig.HTTP_PORT || HTTP_PORT}/tts`,
    textToSpeechLanguage: runtimeConfig.TTS_LANGUAGE,
    muteWhenFocused: runtimeConfig.MUTE_WHEN_FOCUSED,
    entryAnimation: runtimeConfig.ENTRY_ANIMATION,
    showAuthorTag: runtimeConfig.SHOW_AUTHOR_TAG,
    authorTagColor: runtimeConfig.AUTHOR_TAG_COLOR,
    watermark: runtimeConfig.WATERMARK,
    maxVideoDurationMs: runtimeConfig.MAX_VIDEO_DURATION_MS,
    allowVideoDrops: runtimeConfig.ALLOW_VIDEO_DROPS
  };
}

function safeJsonParse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function send(client, data) {
  if (client.readyState !== WebSocket.OPEN) return;
  client.send(JSON.stringify(data));
}

function broadcast(data) {
  const message = JSON.stringify(data);
  let sent = 0;

  for (const client of clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    client.send(message);
    sent += 1;
  }

  return sent;
}

function notifyParent(data) {
  if (typeof process.send === 'function') {
    process.send(data);
  }
}

function describeError(error) {
  if (!error) return 'Unknown error';
  const parts = [error.message, error.code, error.name]
    .map((part) => String(part || '').trim())
    .filter(Boolean);

  if (Array.isArray(error.errors)) {
    for (const item of error.errors) {
      if (item && item.message) parts.push(String(item.message).trim());
      if (item && item.code) parts.push(String(item.code).trim());
    }
  }

  return [...new Set(parts)].join(' ') || 'Unknown error';
}

const NEURAL_VOICES = {
  'ar-SA': 'ar-SA-ZariyahNeural',
  'de-DE': 'de-DE-KatjaNeural',
  'el-GR': 'el-GR-AthinaNeural',
  'en-US': 'en-US-AriaNeural',
  'es-ES': 'es-ES-ElviraNeural',
  'es-MX': 'es-MX-DaliaNeural',
  'fr-FR': 'fr-FR-DeniseNeural',
  'he-IL': 'he-IL-HilaNeural',
  'hi-IN': 'hi-IN-SwaraNeural',
  'id-ID': 'id-ID-GadisNeural',
  'it-IT': 'it-IT-ElsaNeural',
  'ja-JP': 'ja-JP-NanamiNeural',
  'ko-KR': 'ko-KR-SunHiNeural',
  'nl-NL': 'nl-NL-ColetteNeural',
  'pl-PL': 'pl-PL-ZofiaNeural',
  'pt-BR': 'pt-BR-FranciscaNeural',
  'pt-PT': 'pt-PT-RaquelNeural',
  'ru-RU': 'ru-RU-SvetlanaNeural',
  'sv-SE': 'sv-SE-SofieNeural',
  'th-TH': 'th-TH-PremwadeeNeural',
  'tr-TR': 'tr-TR-EmelNeural',
  'uk-UA': 'uk-UA-PolinaNeural',
  'vi-VN': 'vi-VN-HoaiMyNeural',
  'yo-NG': 'yo-NG-AdeolaNeural',
  'zh-CN': 'zh-CN-XiaoxiaoNeural',
  'zh-TW': 'zh-TW-HsiaoChenNeural'
};

const LANGUAGE_DEFAULTS = {
  ar: 'ar-SA',
  de: 'de-DE',
  el: 'el-GR',
  en: 'en-US',
  es: 'es-ES',
  fr: 'fr-FR',
  he: 'he-IL',
  hi: 'hi-IN',
  id: 'id-ID',
  it: 'it-IT',
  ja: 'ja-JP',
  ko: 'ko-KR',
  nl: 'nl-NL',
  pl: 'pl-PL',
  pt: 'pt-BR',
  ru: 'ru-RU',
  sv: 'sv-SE',
  th: 'th-TH',
  tr: 'tr-TR',
  uk: 'uk-UA',
  vi: 'vi-VN',
  yo: 'yo-NG',
  zh: 'zh-CN'
};

function cleanTtsText(value) {
  return String(value || '')
    .replace(/https?:\/\/[^\s<>"')]+/gi, ' link ')
    .replace(/<@!?\d+>/g, ' user ')
    .replace(/<#\d+>/g, ' channel ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E0}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, ' ')
    .replace(/<a?:\w+:\d+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function resolveSpeechLocale(value) {
  const normalized = String(value || '').trim().replace(/_/g, '-');
  if (!normalized || normalized.toLowerCase() === 'auto') return '';

  const exact = Object.keys(NEURAL_VOICES).find((locale) => locale.toLowerCase() === normalized.toLowerCase());
  if (exact) return exact;

  const base = normalized.split('-')[0].toLowerCase();
  return LANGUAGE_DEFAULTS[base] || '';
}

function wordScore(value, words) {
  const padded = ` ${value} `;
  return words.reduce((score, word) => score + (padded.includes(` ${word} `) ? 1 : 0), 0);
}

function hasWord(value, words) {
  const padded = ` ${value} `;
  return words.some((word) => padded.includes(` ${word} `));
}

function detectSpeechLocale(value) {
  const text = String(value || '');
  const lower = text.toLowerCase();

  if (/[\u0600-\u06ff]/.test(text)) return 'ar-SA';
  if (/[\u0590-\u05ff]/.test(text)) return 'he-IL';
  if (/[\u0900-\u097f]/.test(text)) return 'hi-IN';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja-JP';
  if (/[\uac00-\ud7af]/.test(text)) return 'ko-KR';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th-TH';
  if (/[\u0400-\u04ff]/.test(text)) {
    if (/[\u0456\u0457\u0454\u0491]/i.test(text)) return 'uk-UA';
    return 'ru-RU';
  }
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh-CN';
  if (/[\u1eb9\u1ecd\u1e63]/i.test(text)) return 'yo-NG';

  if (/[àâæçéèêëîïôœùûüÿ]/i.test(text) || hasWord(lower, ['bonjour', 'merci', 'salut', 'oui', 'non'])) return 'fr-FR';
  if (/[¿¡ñ]/i.test(text) || hasWord(lower, ['hola', 'gracias', 'adios', 'porfavor'])) return 'es-ES';
  if (/[ãõ]/i.test(text) || hasWord(lower, ['obrigado', 'obrigada', 'voce', 'você', 'ola', 'olá'])) return 'pt-BR';
  if (/[äöüß]/i.test(text) || hasWord(lower, ['hallo', 'danke', 'bitte', 'tschuss', 'tschüss'])) return 'de-DE';
  if (/[ąćęłńóśźż]/i.test(text) || hasWord(lower, ['czesc', 'cześć', 'dziekuje', 'dziękuję'])) return 'pl-PL';
  if (/[ğışİçöü]/i.test(text) || hasWord(lower, ['merhaba', 'tesekkur', 'teşekkür'])) return 'tr-TR';
  if (/[ạảấầẩẫậắằẳẵặẹẻẽếềểễệịỉọỏốồổỗộớờởỡợụủứừửữựỳỷỹđ]/i.test(text) || hasWord(lower, ['xin', 'chao', 'chào'])) return 'vi-VN';

  const scores = {
    'en-US': wordScore(lower, ['the', 'and', 'is', 'are', 'you', 'your', 'hello', 'thanks', 'please', 'what', 'where']),
    'de-DE': wordScore(lower, ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'du']),
    'es-ES': wordScore(lower, ['el', 'la', 'los', 'las', 'que', 'para', 'hola', 'gracias', 'como']),
    'fr-FR': wordScore(lower, ['le', 'la', 'les', 'des', 'est', 'bonjour', 'merci', 'avec', 'pour']),
    'id-ID': wordScore(lower, ['yang', 'dan', 'aku', 'kamu', 'tidak', 'terima', 'kasih']),
    'it-IT': wordScore(lower, ['il', 'lo', 'la', 'gli', 'che', 'ciao', 'grazie', 'per']),
    'nl-NL': wordScore(lower, ['het', 'een', 'niet', 'dank', 'jij', 'voor', 'met']),
    'pl-PL': wordScore(lower, ['jest', 'nie', 'dziekuje', 'czesc', 'dla', 'oraz']),
    'pt-BR': wordScore(lower, ['que', 'voce', 'obrigado', 'obrigada', 'nao', 'para', 'com']),
    'tr-TR': wordScore(lower, ['merhaba', 'tesekkur', 'icin', 'degil', 'ben', 'sen']),
    'vi-VN': wordScore(lower, ['xin', 'chao', 'cam', 'on', 'khong', 'toi', 'ban']),
    'yo-NG': wordScore(lower, ['bawo', 'e', 'se', 'ni', 'mo', 'wa', 'fun'])
  };

  const [locale, score] = Object.entries(scores).sort((left, right) => right[1] - left[1])[0] || [];
  if (score >= 2) return locale;
  if (locale === 'en-US' && score > 0) return locale;
  return '';
}

function speechLocaleFor(text, requestedLanguage) {
  const selected = resolveSpeechLocale(requestedLanguage);
  if (selected) return selected;
  return detectSpeechLocale(text) || 'en-US';
}

function edgeMessage(pathName, contentType, body, requestId) {
  const lines = [
    `X-Timestamp:${new Date().toISOString()}`
  ];
  if (requestId) lines.push(`X-RequestId:${requestId}`);
  if (contentType) lines.push(`Content-Type:${contentType}`);
  lines.push(`Path:${pathName}`);
  return `${lines.join('\r\n')}\r\n\r\n${body}`;
}

function parseEdgeMessage(data) {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);

  if (buffer.length > 2) {
    const headerLength = buffer.readUInt16BE(0);
    if (headerLength > 0 && headerLength < buffer.length) {
      const header = buffer.slice(2, 2 + headerLength).toString('utf8');
      return {
        header,
        audio: buffer.slice(2 + headerLength)
      };
    }
  }

  return {
    header: buffer.toString('utf8'),
    audio: Buffer.alloc(0)
  };
}

function setTtsCache(key, value) {
  ttsCache.set(key, value);
  while (ttsCache.size > 40) {
    ttsCache.delete(ttsCache.keys().next().value);
  }
}

function edgeSecMsGec() {
  const winEpochOffsetSeconds = 11644473600n;
  const roundedSeconds = BigInt(Math.floor(Date.now() / 1000 / 300) * 300);
  const ticks = ((roundedSeconds + winEpochOffsetSeconds) * 10000000n).toString();
  return crypto.createHash('sha256').update(`${ticks}${EDGE_TTS_TOKEN}`).digest('hex').toUpperCase();
}

function edgeTtsUrl() {
  const query = new URLSearchParams({
    TrustedClientToken: EDGE_TTS_TOKEN,
    'Sec-MS-GEC': edgeSecMsGec(),
    'Sec-MS-GEC-Version': EDGE_TTS_VERSION
  });
  return `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?${query.toString()}`;
}

function googleLanguageFor(locale) {
  const exact = {
    'pt-BR': 'pt-BR',
    'pt-PT': 'pt-PT',
    'zh-CN': 'zh-CN',
    'zh-TW': 'zh-TW',
    'he-IL': 'iw'
  };
  if (exact[locale]) return exact[locale];
  return String(locale || 'en-US').split('-')[0].toLowerCase() || 'en';
}

function splitTtsText(value, maxLength = 180) {
  const words = String(value || '').split(/\s+/).filter(Boolean);
  const chunks = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }

    if (`${current} ${word}`.length > maxLength) {
      chunks.push(current);
      current = word;
      continue;
    }

    current = `${current} ${word}`;
  }

  if (current) chunks.push(current);
  return chunks.length ? chunks : [String(value || '').slice(0, maxLength)];
}

function fetchBuffer(url, headers = {}, redirects = 3, timeoutMs = GOOGLE_TTS_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers }, (response) => {
      const location = response.headers.location;
      if (location && response.statusCode >= 300 && response.statusCode < 400 && redirects > 0) {
        response.resume();
        const nextUrl = new URL(location, url).toString();
        fetchBuffer(nextUrl, headers, redirects - 1, timeoutMs).then(resolve, reject);
        return;
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.resume();
        reject(new Error(`HTTP ${response.statusCode}`));
        return;
      }

      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve(Buffer.concat(chunks)));
    });

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error('Request timed out.'));
    });
    request.on('error', reject);
  });
}

async function synthesizeGoogleSpeech(text, locale) {
  const lang = googleLanguageFor(locale);
  const cacheKey = `google:${lang}:${text}`;
  if (ttsCache.has(cacheKey)) return ttsCache.get(cacheKey);

  const chunks = [];
  for (const chunk of splitTtsText(text)) {
    const url = new URL('https://translate.google.com/translate_tts');
    url.searchParams.set('ie', 'UTF-8');
    url.searchParams.set('client', 'tw-ob');
    url.searchParams.set('tl', lang);
    url.searchParams.set('q', chunk);

    chunks.push(await fetchBuffer(url.toString(), {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      Referer: 'https://translate.google.com/'
    }));
  }

  const audio = Buffer.concat(chunks);
  setTtsCache(cacheKey, audio);
  return audio;
}

async function synthesizeOnlineSpeech(text, requestedLanguage) {
  const speechText = cleanTtsText(text);
  if (!speechText) {
    throw new Error('Text is empty.');
  }

  const locale = speechLocaleFor(speechText, requestedLanguage);
  const provider = runtimeConfig.TTS_PROVIDER === 'edge' ? 'edge' : 'google';
  const providers = provider === 'edge' ? ['edge', 'google'] : ['google', 'edge'];
  let lastError = null;

  for (const item of providers) {
    try {
      if (item === 'google') return await synthesizeGoogleSpeech(speechText, locale);
      return await synthesizeEdgeSpeech(speechText, locale);
    } catch (error) {
      lastError = error;
      console.warn(`${item} TTS failed for ${locale}: ${error.message}`);
    }
  }

  throw lastError || new Error('Online speech is unavailable.');
}

function synthesizeEdgeSpeech(text, locale) {
  const voice = NEURAL_VOICES[locale] || NEURAL_VOICES['en-US'];
  const cacheKey = `${voice}:${text}`;
  if (ttsCache.has(cacheKey)) return Promise.resolve(ttsCache.get(cacheKey));

  return new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID().replace(/-/g, '');
    const chunks = [];
    let settled = false;

    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {}

      if (error) {
        reject(error);
        return;
      }

      if (chunks.length === 0) {
        reject(new Error('No speech audio was returned.'));
        return;
      }

      const audio = Buffer.concat(chunks);
      setTtsCache(cacheKey, audio);
      resolve(audio);
    };

    const timer = setTimeout(() => finish(new Error('Edge TTS timed out.')), 15000);
    const socket = new WebSocket(edgeTtsUrl(), {
      headers: {
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120'
      }
    });

    socket.on('open', () => {
      const config = {
        context: {
          synthesis: {
            audio: {
              metadataoptions: {
                sentenceBoundaryEnabled: false,
                wordBoundaryEnabled: false
              },
              outputFormat: TTS_OUTPUT_FORMAT
            }
          }
        }
      };
      const ssml = `<speak version="1.0" xml:lang="${locale}" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${voice}">${escapeXml(text)}</voice></speak>`;

      socket.send(edgeMessage('speech.config', 'application/json; charset=utf-8', JSON.stringify(config)));
      socket.send(edgeMessage('ssml', 'application/ssml+xml', ssml, requestId));
    });

    socket.on('message', (data) => {
      const message = parseEdgeMessage(data);
      if (message.header.includes('Path:audio') && message.audio.length > 0) {
        chunks.push(message.audio);
        return;
      }

      if (message.header.includes('Path:turn.end')) {
        finish();
      }
    });

    socket.on('error', (error) => finish(error));
    socket.on('close', () => {
      if (!settled) finish(new Error('Edge TTS connection closed early.'));
    });
  });
}

function sendConfig(client) {
  send(client, {
    type: 'config',
    payload: overlayConfigPayload()
  });
}

wss.on('connection', (client) => {
  clients.add(client);
  console.log(`Overlay connected (${clients.size} client${clients.size === 1 ? '' : 's'})`);
  notifyParent({ type: 'overlay_clients', count: clients.size });
  sendConfig(client);

  client.on('message', (raw) => {
    const message = safeJsonParse(raw.toString());
    if (!message) return;

    if (message.type === 'queue_size') {
      console.log(`Overlay queue size: ${message.size}`);
      notifyParent({ type: 'queue_size', size: message.size });
    }
  });

  client.on('close', () => {
    clients.delete(client);
    console.log(`Overlay disconnected (${clients.size} client${clients.size === 1 ? '' : 's'})`);
    notifyParent({ type: 'overlay_clients', count: clients.size });
  });

  client.on('error', (error) => {
    clients.delete(client);
    console.warn(`Overlay socket error: ${error.message}`);
    notifyParent({ type: 'overlay_clients', count: clients.size });
  });
});

wss.on('listening', () => {
  console.log(`WebSocket server running on ws://localhost:${WS_PORT}`);
});

wss.on('error', (error) => {
  console.error(`WebSocket server error: ${error.message}`);
  notifyParent({ type: 'fatal', message: `WebSocket port ${WS_PORT} is already in use.` });
  process.exit(1);
});

let bannedUserIds = new Set();
let timedOutUntil = new Map();

function isUserBlocked(userId) {
  if (bannedUserIds.has(userId)) return true;
  const until = timedOutUntil.get(userId);
  if (until && until > Date.now()) return true;
  if (until && until <= Date.now()) {
    timedOutUntil.delete(userId);
  }
  return false;
}

process.on('message', (message) => {
  if (!message || typeof message !== 'object') return;

  if (message.type === 'config:update') {
    runtimeConfig = buildRuntimeConfig({
      ...process.env,
      ...(message.config || {})
    });

    broadcast({
      type: 'config',
      payload: overlayConfigPayload()
    });
    return;
  }

  if (message.type === 'moderation:update') {
    bannedUserIds = new Set((message.bans || []).map((b) => b.userId));
    timedOutUntil = new Map();
    const now = Date.now();
    for (const t of (message.timeouts || [])) {
      if (t.until > now) {
        timedOutUntil.set(t.userId, t.until);
      }
    }
  }
});

setInterval(() => {
  broadcast({ type: 'ping', timestamp: Date.now() });
}, 30000).unref();

function isConfigured(value) {
  return Boolean(value && value !== 'REPLACE_ME' && !value.includes('your_'));
}

function guessKindFromUrl(url) {
  const cleanUrl = String(url || '').split('?')[0].toLowerCase();

  if (/\.(mp4|webm|mov|m4v)$/i.test(cleanUrl)) return 'video';
  if (/\.(mp3|ogg|wav|flac|m4a|aac|opus|wma)$/i.test(cleanUrl)) return 'audio';
  if (/\.(gif|jpe?g|png|webp|avif)$/i.test(cleanUrl)) return 'image';
  return 'link';
}

function mediaFromUrl(url, preferredKind, extra = {}) {
  if (!url) return null;
  const kind = preferredKind || guessKindFromUrl(url);

  return {
    url,
    type: extra.type || kind,
    kind,
    width: extra.width || null,
    height: extra.height || null,
    name: extra.name || null,
    size: extra.size || null
  };
}

function mediaFromAttachment(attachment) {
  const contentType = attachment.contentType || '';
  const name = attachment.name || '';
  let kind = guessKindFromUrl(attachment.url);

  if (contentType.startsWith('image/')) kind = 'image';
  if (contentType.startsWith('video/')) kind = 'video';
  if (contentType.startsWith('audio/')) kind = 'audio';

  if (!['image', 'video', 'audio', 'link'].includes(kind)) return null;

  let type = contentType || kind;
  if (!contentType && /\.gif/i.test(name)) {
    type = 'image/gif';
    kind = 'image';
  }

  return mediaFromUrl(attachment.url, kind, {
    type,
    width: attachment.width,
    height: attachment.height,
    name: attachment.name,
    size: attachment.size
  });
}

function mediaFromEmbed(embed) {
  const items = [];

  if (embed.video && embed.video.url) {
    items.push(mediaFromUrl(embed.video.url, 'video', {
      type: 'video',
      width: embed.video.width,
      height: embed.video.height
    }));
  }

  if (embed.image && embed.image.url) {
    items.push(mediaFromUrl(embed.image.url, 'image', {
      type: 'image',
      width: embed.image.width,
      height: embed.image.height
    }));
  }

  if (embed.thumbnail && embed.thumbnail.url) {
    items.push(mediaFromUrl(embed.thumbnail.url, 'image', {
      type: 'image',
      width: embed.thumbnail.width,
      height: embed.thumbnail.height
    }));
  }

  if (items.length === 0 && embed.url) {
    items.push(mediaFromUrl(embed.url, guessKindFromUrl(embed.url), {
      type: guessKindFromUrl(embed.url)
    }));
  }

  return items.filter(Boolean);
}

function mediaFromSticker(sticker) {
  if (sticker.url) {
    return mediaFromUrl(sticker.url, 'image', {
      type: 'image',
      name: sticker.name
    });
  }

  if (sticker.id) {
    return mediaFromUrl(`https://media.discordapp.net/stickers/${sticker.id}.png`, 'image', {
      type: 'image',
      name: sticker.name
    });
  }

  return null;
}

function mediaFromDirectUrls(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s<>"')]+/gi) || [];
  return matches
    .map((url) => mediaFromUrl(url, guessKindFromUrl(url), { type: guessKindFromUrl(url) }))
    .filter((item) => item && item.kind !== 'link');
}

function stripUrls(text) {
  return String(text || '').replace(/https?:\/\/[^\s<>"')]+/gi, '').replace(/\s+/g, ' ').trim();
}

function isVideoAttachment(item) {
  const type = `${item && item.kind ? item.kind : ''} ${item && item.type ? item.type : ''} ${item && item.url ? item.url : ''}`.toLowerCase();
  return type.includes('video') || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(type);
}

async function buildPayload(message) {
  const attachments = [];

  for (const attachment of message.attachments.values()) {
    const item = mediaFromAttachment(attachment);
    if (item) attachments.push(item);
  }

  for (const embed of message.embeds) {
    attachments.push(...mediaFromEmbed(embed));
  }

  for (const sticker of message.stickers.values()) {
    const item = mediaFromSticker(sticker);
    if (item) attachments.push(item);
  }

  attachments.push(...mediaFromDirectUrls(message.content));

  // Resolve social media URLs in message content
  let socialResults = [];
  try {
    socialResults = await resolveUrlsInText(message.content);
    console.log(`[DEBUG] resolveUrlsInText returned ${socialResults.length} results for message "${message.content.substring(0, 80)}"`);
    for (const result of socialResults) {
      console.log(`[DEBUG] Social result: kind=${result.kind}, platform=${result.platform}, url=${result.url.substring(0, 100)}`);
      attachments.push({
        url: result.url,
        type: result.kind,
        kind: result.kind,
        width: result.width,
        height: result.height,
        name: result.title || 'Social media',
        socialPlatform: result.platform,
        originalUrl: result.originalUrl,
        duration: result.duration
      });
    }
  } catch (error) {
    console.warn(`Social URL resolution failed: ${error.message}`);
  }

  console.log(`[DEBUG] Total attachments before filter: ${attachments.length}`);
  for (const a of attachments) {
    console.log(`[DEBUG]   kind=${a.kind} type=${a.type} social=${a.socialPlatform} url=${a.url.substring(0, 80)}`);
  }

  // Remove embed video attachments from social platforms ONLY when
  // the social resolver succeeded (it provides the real playable URL).
  // If social resolution failed, keep the embed as a fallback.
  const resolvedSocialUrls = new Set(
    socialResults.map((r) => r.originalUrl).filter(Boolean)
  );
  const resolvedPlatforms = new Set(
    socialResults.map((r) => r.platform).filter(Boolean).map((p) => p.toLowerCase())
  );
  const filteredAttachments = attachments.filter((item) => {
    if (item && item.kind === 'video' && !item.socialPlatform) {
      if (resolvedSocialUrls.has(item.url)) return false;
      const platform = detectPlatform(item.url);
      if (platform && resolvedPlatforms.has(platform)) return false;
    }
    return true;
  });

  const seen = new Set();
  const uniqueAttachments = filteredAttachments.filter((item) => {
    if (!item || !item.url || seen.has(item.url)) return false;
    if (!runtimeConfig.ALLOW_VIDEO_DROPS && isVideoAttachment(item)) return false;
    seen.add(item.url);
    return true;
  });

  console.log(`[DEBUG] Unique attachments after filter: ${uniqueAttachments.length}`);
  for (const a of uniqueAttachments) {
    console.log(`[DEBUG]   kind=${a.kind} type=${a.type} social=${a.socialPlatform} url=${a.url.substring(0, 80)}`);
  }

  // Free mode: suppress entire drop if a social URL (YouTube/Instagram/TikTok) was detected.
  if (!runtimeConfig.ALLOW_VIDEO_DROPS && socialResults.length > 0) {
    console.log('[DEBUG] Free mode — social URL detected, dropping payload');
    return null;
  }

  // Free mode: suppress entire drop if it contains any image/gif/video attachment.
  const hasMedia = attachments.some((item) => item && (item.kind === 'image' || item.kind === 'video' || item.kind === 'audio'));
  if (!runtimeConfig.ALLOW_VIDEO_DROPS && hasMedia) {
    console.log('[DEBUG] Free mode — image/video/GIF attachment detected, dropping payload');
    return null;
  }

  let text = uniqueAttachments.length > 0 ? stripSocialUrls(message.content) : String(message.content || '').trim();

  if (uniqueAttachments.length === 0 && text.length === 0) {
    console.log('[DEBUG] Payload is null (no attachments, no text)');
    return null;
  }

  console.log(`[DEBUG] Returning payload with ${uniqueAttachments.length} attachments, text="${text}"`);
  return {
    author: message.author.username,
    authorId: message.author.id,
    avatar: message.author.displayAvatarURL({ extension: 'png', size: 128 }),
    text,
    attachments: uniqueAttachments,
    timestamp: Date.now(),
    messageUrl: message.url
  };
}

function isCooldownBlocked(message) {
  const now = Date.now();

  if (runtimeConfig.GLOBAL_COOLDOWN_ENABLED) {
    const cooldownMs = runtimeConfig.GLOBAL_COOLDOWN_SECONDS * 1000;
    if (now - lastGlobalDropAt < cooldownMs) return true;
  }

  if (runtimeConfig.PER_USER_COOLDOWN_ENABLED) {
    const cooldownMs = runtimeConfig.PER_USER_COOLDOWN_SECONDS * 1000;
    const lastUserDropAt = userCooldowns.get(message.author.id) || 0;
    if (now - lastUserDropAt < cooldownMs) return true;
  }

  return false;
}

function markCooldown(message) {
  const now = Date.now();
  lastGlobalDropAt = now;
  userCooldowns.set(message.author.id, now);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel]
});

client.once(Events.ClientReady, () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on('messageCreate', (message) => {
  (async () => {
    try {
      if (message.author.bot) return;
      if (message.channelId !== runtimeConfig.CHANNEL_ID) return;
      if (isUserBlocked(message.author.id)) return;

      const payload = await buildPayload(message);
      if (!payload) return;
      if (isCooldownBlocked(message)) return;

      markCooldown(message);

      const sent = broadcast({ type: 'meme', payload });
      notifyParent({ type: 'drop', payload, sent });
      console.log(`Broadcast meme from ${payload.author} to ${sent} overlay client${sent === 1 ? '' : 's'}`);
    } catch (error) {
      console.error(`Message handler error: ${error.message}`);
    }
  })();
});

client.on('error', (error) => {
  console.error(`Discord client error: ${error.message}`);
});

client.on('warn', (warning) => {
  console.warn(`Discord client warning: ${warning}`);
});

if (isConfigured(BOT_TOKEN) && isConfigured(runtimeConfig.CHANNEL_ID)) {
  client.login(BOT_TOKEN).catch((error) => {
    const message = describeError(error);
    console.error(`Discord login failed: ${message}`);
    notifyParent({ type: 'fatal', message: `Discord login failed: ${message}` });
    process.exit(1);
  });
} else {
  const message = 'Discord channel is not configured. Add a channel ID in setup to enable Discord ingestion.';
  console.warn(message);
  notifyParent({ type: 'fatal', message });
  process.exit(1);
}

function serveStaticFile(response, filePath, contentType) {
  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }

    response.writeHead(200, { 'Content-Type': contentType });
    response.end(data);
  });
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'text/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.mp3') return 'audio/mpeg';
  return 'application/octet-stream';
}

function corsHeaders(contentType) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': contentType
  };
}

const httpServer = http.createServer((request, response) => {
  const url = new URL(request.url, `http://localhost:${HTTP_PORT}`);

  if (url.pathname === '/tts' && request.method === 'OPTIONS') {
    response.writeHead(204, corsHeaders('text/plain; charset=utf-8'));
    response.end();
    return;
  }

  if (url.pathname === '/tts' && request.method === 'POST') {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 8_000) request.destroy();
    });

    request.on('end', async () => {
      const payload = safeJsonParse(body) || {};
      const text = cleanTtsText(payload.text);

      if (!text) {
        response.writeHead(400, corsHeaders('application/json; charset=utf-8'));
        response.end(JSON.stringify({ ok: false, message: 'Text is required.' }));
        return;
      }

      try {
        const audio = await synthesizeOnlineSpeech(text, payload.language);
        response.writeHead(200, {
          ...corsHeaders('audio/mpeg'),
          'Cache-Control': 'no-store',
          'Content-Length': audio.length
        });
        response.end(audio);
      } catch (error) {
        console.warn(`Online TTS failed: ${error.message}`);
        response.writeHead(502, corsHeaders('application/json; charset=utf-8'));
        response.end(JSON.stringify({ ok: false, message: 'Online speech is unavailable.' }));
      }
    });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/test') {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) request.destroy();
    });

    request.on('end', () => {
      const postedPayload = safeJsonParse(body);
      const payload = postedPayload && postedPayload.payload ? postedPayload.payload : {
        author: 'Test Drop',
        avatar: '',
        text: 'Local test drop',
        attachments: [],
        timestamp: Date.now()
      };

      const sent = broadcast({ type: 'meme', payload });
      notifyParent({ type: 'drop', payload, sent });
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ ok: true, sent }));
    });
    return;
  }

  const safePathname = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'overlay.html';
  const root = path.resolve(__dirname);
  const filePath = path.resolve(root, safePathname);
  const assetsRoot = path.join(root, 'assets');
  const allowed =
    filePath === path.join(root, 'overlay.html') ||
    filePath === path.join(root, 'preload.js') ||
    filePath.startsWith(`${assetsRoot}${path.sep}`);

  if (!filePath.startsWith(root) || !allowed) {
    response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Forbidden');
    return;
  }

  serveStaticFile(response, filePath, contentTypeFor(filePath));
});

httpServer.on('error', (error) => {
  console.error(`HTTP server error: ${error.message}`);
  notifyParent({ type: 'fatal', message: `Browser Source port ${HTTP_PORT} is already in use.` });
  process.exit(1);
});

httpServer.listen(HTTP_PORT, () => {
  console.log(`Browser-source overlay available at http://localhost:${HTTP_PORT}`);
});

process.on('SIGINT', () => {
  console.log('Shutting down...');
  httpServer.close();
  wss.close();
  client.destroy();
  process.exit(0);
});
