/**
 * DropZone media-resolver — social-media URL resolver using yt-dlp.
 *
 * Detects YouTube, Twitter/X, TikTok, Instagram, Vimeo, Twitch, and other
 * social-media URLs in message content and resolves them to downloadable
 * media URLs via yt-dlp.
 *
 * The yt-dlp binary is bundled with the app (managed via yt-dlp-exec or
 * found on PATH). The resolver falls back gracefully if yt-dlp is missing.
 */
const ytDlpExec = require('yt-dlp-exec');

// Regex patterns for supported social media platforms
const SOCIAL_PATTERNS = [
  // YouTube
  { name: 'youtube', pattern: /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)[a-zA-Z0-9_-]{11}/i },
  // Twitter / X
  { name: 'twitter', pattern: /(?:https?:\/\/)?(?:www\.)?(?:(?:twitter\.com)|(?:x\.com))\/\w+\/status\/\d+/i },
  // TikTok
  { name: 'tiktok', pattern: /(?:https?:\/\/)?(?:www\.|vm\.|m\.)?tiktok\.com\/(?:@[\w.-]+\/video\/\d+|t\/[\w-]+|v\/\d+|[A-Za-z0-9_-]{6,10})/i },
  // Instagram
  { name: 'instagram', pattern: /(?:https?:\/\/)?(?:www\.)?(?:instagram\.com)\/(?:p|reel|tv)\/[\w-]+/i },
  // Vimeo
  { name: 'vimeo', pattern: /(?:https?:\/\/)?(?:www\.)?vimeo\.com\/\d+/i },
  // Twitch clips
  { name: 'twitch', pattern: /(?:https?:\/\/)?(?:www\.)?(?:clips\.)?twitch\.tv\/(?:\w+\/clip\/|\w+$)/i },
  // Facebook video
  { name: 'facebook', pattern: /(?:https?:\/\/)?(?:www\.)?(?:(?:facebook\.com)|(?:fb\.watch))\/.+/i },
  // Reddit video
  { name: 'reddit', pattern: /(?:https?:\/\/)?(?:www\.)?reddit\.com\/r\/\w+\/comments\/\w+/i }
];

/**
 * Detect whether a URL is from a supported social media platform.
 * Returns the platform name or null.
 */
function detectPlatform(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;

  for (const platform of SOCIAL_PATTERNS) {
    if (platform.pattern.test(cleanUrl)) {
      return platform.name;
    }
  }
  return null;
}

/**
 * Fallback TikTok resolver using tikwm.com API.
 * Used when yt-dlp fails for TikTok URLs.
 */
async function resolveTikTokViaAPI(url) {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(`https://tikwm.com/api?url=${encodeURIComponent(url)}`, {
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (!response.ok) return null;
    const data = await response.json();
    if (data.code !== 0 || !data.data) return null;
    const videoUrl = data.data.hdplay || data.data.play || data.data.wmplay;
    if (!videoUrl) return null;
    return {
      url: videoUrl,
      kind: 'video',
      title: data.data.title || url,
      platform: 'TikTok',
      duration: data.data.duration ? Math.round(data.data.duration * 1000) : null,
      width: data.data.width || null,
      height: data.data.height || null,
      thumbnail: data.data.cover || null,
      originalUrl: url
    };
  } catch (e) {
    return null;
  }
}

/**
 * Resolve a social media URL to downloadable media info using yt-dlp.
 * Falls back to web API for TikTok if yt-dlp fails.
 * Returns { url, kind, title, platform, duration } on success.
 * Returns null if resolution fails.
 */
async function resolveUrl(url) {
  const cleanUrl = String(url || '').trim();
  const platform = detectPlatform(cleanUrl);
  if (!platform) return null;

  // TikTok: try web API first (CDN URLs work without Referer headers)
  // Fall back to yt-dlp if API fails.
  if (platform === 'tiktok') {
    const apiResult = await resolveTikTokViaAPI(cleanUrl);
    if (apiResult) return apiResult;
  }

  try {
    // Per-platform yt-dlp options
    const platformOpts = {};
    if (platform === 'youtube') {
      platformOpts.format = 'bestvideo+bestaudio/best';
      platformOpts.youtubeSkipDashManifest = true;
      platformOpts.extractorArgs = 'youtube:skip=webpage;player_client=android';
    } else if (platform === 'instagram') {
      // Prefer formats with audio, then highest resolution among those
      platformOpts.format = 'b[acodec!=none]/b';
    } else if (platform === 'tiktok') {
      // Keep it simple — just prefer formats with audio
      platformOpts.format = 'b[acodec!=none]/b';
    }

    // Use yt-dlp to extract direct media URL and metadata
    const result = await ytDlpExec(cleanUrl, {
      dumpSingleJson: true,
      noWarnings: true,
      noCallHome: true,
      noCheckCertificate: true,
      preferFreeFormats: true,
      socketTimeout: '15',
      ...platformOpts
    });

    if (!result) return null;

    const entries = Array.isArray(result) ? result : [result];
    const entry = entries[0];
    if (!entry) return null;

    // Use yt-dlp's own format selection (entry.url) when possible.
    // Check both the URL extension and entry.ext (TikTok CDN URLs lack file extension).
    let resolvedUrl = '';
    let format = null;
    const hasMediaUrl = entry.url && (
      /\.(mp4|webm|mov|m4v|mp3|ogg|wav|m3u8)(\?|$)/i.test(entry.url) ||
      (entry.ext && /^(mp4|webm|mov|m4v|mp3|ogg|wav|m3u8)$/i.test(entry.ext))
    );
    if (hasMediaUrl) {
      resolvedUrl = entry.url;
      format = entry;
    } else {
      format = pickBestFormat(entry.formats || [], entry);
      if (!format || !format.url) return null;
      resolvedUrl = format.url;
    }

    // Verify the resolved URL looks like a media URL
    const isMediaUrl = /\.(mp4|webm|mov|m4v|mp3|ogg|wav|m3u8)(\?|$)/i.test(resolvedUrl) ||
      resolvedUrl.startsWith('https://') ||
      resolvedUrl.startsWith('http://');

    if (!isMediaUrl) return null;

    const hasVideo = (format.vcodec && format.vcodec !== 'none') || (format.video_ext && format.video_ext !== 'none');
    const hasAudio = (format.acodec && format.acodec !== 'none') || (format.audio_ext && format.audio_ext !== 'none');
    const kind = hasVideo ? 'video' : (hasAudio ? 'audio' : 'video');

    return {
      url: resolvedUrl,
      kind,
      title: entry.title || entry.webpage_url || cleanUrl,
      platform: entry.extractor_key || platform,
      duration: entry.duration ? Math.round(entry.duration * 1000) : null,
      width: format.width || null,
      height: format.height || null,
      thumbnail: entry.thumbnail || null,
      originalUrl: cleanUrl
    };
  } catch (error) {
    console.warn(`media-resolver: Failed to resolve ${platform} URL: ${error.message}`);
    if (error.stderr) console.warn(`media-resolver: stderr: ${error.stderr}`);
    return null;
  }
}

/**
 * Pick the best format from yt-dlp results.
 * Prefers formats with both video and audio codecs, falling back to best available.
 */
function pickBestFormat(formats, entry) {
  // Check if yt-dlp selected separate video+audio formats (e.g. DASH)
  if (entry.requested_formats && Array.isArray(entry.requested_formats)) {
    const videoFmt = entry.requested_formats.find((f) => f.vcodec && f.vcodec !== 'none' && f.url);
    const audioFmt = entry.requested_formats.find((f) => f.acodec && f.acodec !== 'none' && f.url);
    if (videoFmt && audioFmt) {
      return { ...videoFmt, _hasAudio: true };
    }
    if (videoFmt) return videoFmt;
    if (audioFmt) return audioFmt;
  }

  if (!Array.isArray(formats) || formats.length === 0) {
    if (entry.url && /\.(mp4|webm|mov|m4v|mp3|ogg|wav|m3u8)(\?|$)/i.test(entry.url)) {
      return { url: entry.url, video_ext: entry.ext || 'mp4', audio_ext: entry.acodec && entry.acodec !== 'none' ? (entry.ext || 'mp4') : 'none' };
    }
    return null;
  }

  // Prefer format with both video and audio codecs
  const combined = formats.find((f) =>
    f.vcodec && f.vcodec !== 'none' &&
    f.acodec && f.acodec !== 'none' &&
    f.url
  );

  if (combined) return combined;

  // Fall back to video-only (still usable, just no audio)
  const videoOnly = formats.find((f) =>
    f.vcodec && f.vcodec !== 'none' && f.url
  );

  if (videoOnly) return videoOnly;

  // Fall back to audio-only
  const audioOnly = formats.find((f) =>
    f.acodec && f.acodec !== 'none' && f.url
  );

  if (audioOnly) return audioOnly;

  // Fall back to any format with a URL
  return formats.find((f) => f.url) || null;
}

/**
 * Resolve all social media URLs found in text content.
 * Returns an array of resolved media items.
 */
async function resolveUrlsInText(text) {
  const matches = String(text || '').match(/https?:\/\/[^\s<>"')]+/gi) || [];
  const results = [];

  for (const url of matches) {
    const platform = detectPlatform(url);
    if (!platform) continue;

    const resolved = await resolveUrl(url);
    if (resolved) {
      results.push(resolved);
    }
  }

  return results;
}

/**
 * Extract clean text by removing social media URLs (they get resolved separately).
 */
function stripSocialUrls(text) {
  let cleaned = String(text || '');
  for (const platform of SOCIAL_PATTERNS) {
    cleaned = cleaned.replace(platform.pattern, '');
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

module.exports = {
  detectPlatform,
  resolveUrl,
  resolveUrlsInText,
  stripSocialUrls,
  resolveTikTokViaAPI,
  SOCIAL_PATTERNS
};
