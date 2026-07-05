# DropZone

**Premium Discord drop overlay for streamers.** DropZone connects your Discord server to OBS (or any browser source) and displays user-submitted content as a live transparent overlay on your stream — images, GIFs, videos, audio, and text in real time.

---

## How It Works

1. You invite the DropZone Discord bot to your server and configure a drop channel.
2. Viewers post content in that channel: text, images, GIFs, videos, audio files, or social media links.
3. DropZone's bot process (forked from the Electron main process) receives the message via Discord Gateway, resolves any attachments/social URLs, and broadcasts the drop via WebSocket.
4. The overlay window (transparent Electron `BrowserWindow` or Browser Source URL) receives the drop and plays it on stream.
5. The launcher GUI shows a dashboard, queue, live feed, history, and settings.

```
Viewer posts in Discord channel
        |
        v
  Discord Gateway (discord.js)
        |
        +--> Resolve attachments & social URLs via yt-dlp / tikwm API
        +--> Check cooldowns & moderation
        +--> WebSocket broadcast
        +--> Overlay renders the drop
        +--> IPC updates launcher GUI (feed, history, queue)
```

---

## Features

### Core

| Feature | Description |
|---|---|
| **Discord Bot Integration** | Built-in Discord.js client listens to your configured channel; no separate bot hosting needed |
| **Overlay for OBS** | Transparent Electron window or Browser Source URL (`http://localhost:3070`) for OBS integration |
| **Drop Queue** | All submissions queue up and display one at a time with estimated wait time |
| **Queue Management** | Skip current, clear queue, reorder items via GUI or global keyboard shortcuts |
| **Author Tags** | Shows Discord username + avatar below each drop |
| **Dashboard** | At-a-glance stats: drops today, queue size, connected clients, edition status, live feed |
| **Live Feed & History** | Last 50 drops live feed, full history of last 500 drops with search, type/date filtering, and replay |
| **Moderation** | Ban/unban users, timeout users (5 min to 24 hr), per-user drop history modal |
| **Replay Drops** | Re-resolve and replay any previous drop from history |
| **Test Drop** | Send a test drop to verify overlay setup |
| **Global Keyboard Shortcuts** | Configurable shortcuts for skip queue (Ctrl+Shift+X) and clear queue (Ctrl+Shift+Z) |
| **Launch at Startup** | Auto-start with Windows |
| **Start Minimized** | Launch minimized to system tray |
| **Mute When Focused** | Mute audio drops/TTS while a fullscreen game is focused |
| **System Tray** | Tray icon with status, queue info, mute/volume, skip/clear, and settings access |
| **Seed Feed** | Generate sample drop data for testing/demonstration |
| **Setup Wizard** | 5-step onboarding: Activate License, Invite Bot, Developer Mode, Channel ID, OBS Setup |
| **Update Notifications** | Checks license server for new versions |

### Media Types

| Type | Supported Formats | Free | Pro |
|---|---|---|---|
| **Text drops** | Plain text displayed as styled speech bubbles | Yes | Yes |
| **Image drops** | JPEG, PNG, WebP | No | Yes |
| **GIF drops** | Animated GIF | No | Yes |
| **Video drops** | MP4, WebM, MOV | No | Yes |
| **Audio drops** | MP3, OGG, WAV, FLAC (with live visualizer) | No | Yes |

### Social URL Resolution

Pro resolves social media links to playable media URLs automatically. Supported platforms:

| Platform | URL Patterns |
|---|---|
| **YouTube** | `youtube.com/watch`, `youtu.be`, `/shorts/`, `/embed/`, `/live/` |
| **TikTok** | `tiktok.com/@user/video/`, `vm.tiktok.com`, `m.tiktok.com/v/`, `tiktok.com/t/` |
| **Instagram** | `instagram.com/p/`, `/reel/`, `/tv/` |
| **Twitter / X** | `twitter.com/.../status/`, `x.com/.../status/` |
| **Vimeo** | `vimeo.com/\d+` |
| **Twitch** | `twitch.tv/.../clip/`, `clips.twitch.tv` |
| **Facebook** | `facebook.com/...`, `fb.watch/...` |
| **Reddit** | `reddit.com/r/.../comments/...` |

### Pro-Only Features

| Feature | Description |
|---|---|
| **Text-to-Speech (TTS)** | Reads drop text aloud using Google Translate TTS (primary) or Microsoft Edge Neural TTS (fallback) with 27 languages and auto-detection |
| **Drop Sounds** | Configurable sound effects (Pop, Whoosh, Beep) play before each drop |
| **Entry Animations** | Visual transitions: Pop In, Slide Down, Fade, Bounce, or Random |
| **Position Customization** | Position drops in a 3x3 grid (top-left to bottom-right), or randomize per drop |
| **Author Tag Color** | Customizable color for the author identification badge |
| **Cooldowns** | Per-user and global cooldowns to prevent spam (configurable in seconds) |
| **History CSV Export** | Export full drop history as CSV |

---

## Free vs Pro

### Free Edition

- Text-only drops — messages with any image, GIF, video, or audio attachment are suppressed entirely
- Text-only drops — messages containing social media URLs are suppressed entirely
- Core queue, dashboard, feed, history, and moderation available
- "DropZone Free" watermark displayed on the overlay
- No TTS, no drop sounds, no customization, no cooldowns, no CSV export

### Pro Edition ($19 one-time, lifetime)

- All media types: images, GIFs, videos, audio drops
- Social URL resolution for TikTok, Instagram, YouTube, Twitter/X, Vimeo, Twitch, Facebook, Reddit
- TTS (multilingual), drop sounds, custom animations, position control, author tag color
- Per-user and global cooldowns
- History CSV export
- No watermark
- License is cryptographically signed (Ed25519), works fully offline after activation

### Feature Comparison

| Feature | Free | Pro |
|---|---|---|
| Text drops | Yes | Yes |
| Discord bot integration | Yes | Yes |
| Overlay for OBS | Yes | Yes |
| Drop queue & management | Yes | Yes |
| Dashboard, feed, history | Yes | Yes |
| Moderation (ban/timeout) | Yes | Yes |
| Replay drops | Yes | Yes |
| Keyboard shortcuts | Yes | Yes |
| System tray | Yes | Yes |
| Launch at startup | Yes | Yes |
| Setup wizard | Yes | Yes |
| Update notifications | Yes | Yes |
| **Images & GIFs** | No | Yes |
| **Video drops (MP4/WebM)** | No | Yes |
| **Audio drops with visualizer** | No | Yes |
| **Social URL resolution** | No | Yes |
| **Text-to-Speech** | No | Yes |
| **Drop sounds** | No | Yes |
| **Entry animations** | No | Yes |
| **Position customization** | No | Yes |
| **Author tag color** | No | Yes |
| **Cooldowns** | No | Yes |
| **History CSV export** | No | Yes |
| Watermark | Shown | Hidden |
| Price | Free | $19 one-time |

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Desktop Framework** | Electron 41 |
| **GUI** | Vanilla JavaScript, CSS (global, layout, components, animations) |
| **Discord Client** | discord.js v14 |
| **Overlay** | HTML/CSS/JS, WebSocket client, Web Audio API, CSS animations |
| **Media Resolution** | yt-dlp-exec (YouTube, Instagram, Twitter, Vimeo, Twitch, Facebook, Reddit), tikwm.com API (TikTok) |
| **TTS Engines** | Google Translate TTS (primary), Microsoft Edge Neural TTS (fallback, 27 languages) |
| **IPC** | Electron IPC + WebSocket (port 3069) + HTTP (port 3070) |
| **License Cryptography** | Ed25519 via tweetnacl |
| **License Storage** | Electron safeStorage (encrypted JSON) |
| **Auth** | Supabase Discord OAuth (PKCE flow) |
| **Payments** | Supabase Edge Functions + Lemon Squeezy |
| **Installer** | electron-builder (NSIS) |
| **Website** | React 19, Vite, Express.js |

---

## Architecture

```
+------------------+       +----------------+       +------------------+
|  Electron Main   |------>|   Discord Bot  |       |  Overlay Window  |
|  Process         |       |   (child fork) |       |  (BrowserWindow) |
|  (main.js)       |       |   (bot.js)     |       |  (overlay.html)  |
|                  |       |                |       |                  |
|  - Window mgmt   |       |  - Discord.js  |       |  - Transparent   |
|  - IPC           |       |  - WebSocket   |       |  - HTML/CSS/JS   |
|  - Config / .env |       |  - TTS engine  |       |  - Video/audio   |
|  - License       |       |  - HTTP server |       |  - Queue display |
|  - Auth service  |       |  - URL resolver|       |  - Animations    |
|  - Tray          |       |                |       |                  |
+------------------+       +----------------+       +------------------+
        |                         |                         |
        |                    WebSocket (ws://:3069)         |
        +-------------------------+-------------------------+
                                  |
                        +------------------+
                        |  License Server  |
                        |  (server/)       |
                        |  - Ed25519       |
                        |  - SQLite DB     |
                        |  - Express API   |
                        |  - Website host  |
                        +------------------+
```

---

## Setup

1. **Install DropZone** — Download the Windows installer from the website.
2. **Invite the bot** — Click the invite link in the app, choose your server, approve permissions.
3. **Enable Developer Mode** — Discord > User Settings > Advanced > Developer Mode.
4. **Set channel ID** — Right-click your drop channel > Copy ID > paste into DropZone.
5. **Add to OBS** — Add a Browser Source, paste the overlay URL (`http://localhost:3070`), enable transparency.

---

## License & Activation

- **Format**: `DZPR-XXXX-XXXX-XXXX-XXXX`
- **Verification**: Cryptographically verified locally via Ed25519 (no phone-home required after activation)
- **Activation**: One-time via license server — exchange a purchase code for a signed token
- **Storage**: Encrypted with Electron `safeStorage` in `license.json`
- **Offline**: Fully functional offline once activated

---

## Privacy

DropZone runs entirely on your machine. No analytics, telemetry, or tracking. The app does not collect, store, or transmit personal data. See [Privacy Policy](/privacy) for details.

---

## Links

- [Discord](https://discord.gg/Pv5e5ESR3a)
- [Terms of Service](/terms)
- [Refund Policy](/refund)
