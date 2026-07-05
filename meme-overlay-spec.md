# MemeOverlay — Full Project Specification

> A free, self-hosted meme overlay app for streamers.  
> Reads media from a Discord channel (images, GIFs, MP4s, URLs, text),  
> displays them as a live transparent overlay on the streamer's screen with audio,  
> visible to both the streamer and viewers via OBS.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [Folder Structure](#3-folder-structure)
4. [Environment Variables](#4-environment-variables)
5. [Discord Bot Setup](#5-discord-bot-setup)
6. [WebSocket Server](#6-websocket-server)
7. [Electron Overlay Window](#7-electron-overlay-window)
8. [Overlay HTML + CSS + JS](#8-overlay-html--css--js)
9. [Media Queue System](#9-media-queue-system)
10. [Audio Playback](#10-audio-playback)
11. [OBS Integration](#11-obs-integration)
12. [Tray Icon + Settings Panel](#12-tray-icon--settings-panel)
13. [Optional Features](#13-optional-features)
14. [package.json Scripts](#14-packagejson-scripts)
15. [Full Dependency List](#15-full-dependency-list)
16. [Step-by-Step Build Order for Codex](#16-step-by-step-build-order-for-codex)

---

## 1. Project Overview

**App name:** `meme-overlay`

### What it does
- A Discord bot listens to a dedicated Discord channel (e.g. `#meme-drop`)
- When a user posts an image, GIF, MP4, or text in that channel, the bot captures it
- The content is sent via WebSocket to a local overlay window
- The overlay window is a transparent, always-on-top Electron app
- Media is displayed with a pop-in animation on the streamer's screen
- MP4s play with audio so both streamer and viewers hear it
- OBS captures the overlay window as a Browser Source or Window Capture
- Viewers watching the stream see and hear the same content in real time

### Core user flow
```
Friend posts meme in Discord #meme-drop
        ↓
Discord bot receives message
        ↓
Bot extracts: author, attachments (image/gif/mp4), text, embed URLs
        ↓
Bot sends JSON payload via WebSocket to localhost:3069
        ↓
Electron overlay receives payload → adds to queue
        ↓
Queue displays item on screen with animation + audio
        ↓
OBS captures overlay → viewers see it on stream
```

---

## 2. Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Discord bot | `discord.js` v14 | Official, well-maintained Discord library |
| Real-time bridge | `ws` (WebSocket) | Lightweight, no server needed |
| Overlay window | `electron` v30 | Transparent always-on-top window, cross-platform |
| Overlay UI | Vanilla HTML/CSS/JS | Runs inside Electron's BrowserWindow |
| Media playback | HTML5 `<video>` + `<audio>` | Native, supports mp4/webm/gif/jpg/png |
| Process manager | `concurrently` | Run bot + overlay in one command |
| Config | `dotenv` | Keeps tokens out of source code |

---

## 3. Folder Structure

```
meme-overlay/
├── .env                     ← Bot token + channel ID (never commit this)
├── .gitignore
├── package.json
├── main.js                  ← Electron entry point (creates overlay window)
├── bot.js                   ← Discord bot + WebSocket server
├── overlay.html             ← The actual overlay rendered by Electron
├── preload.js               ← Electron preload script (optional, for security)
├── tray.js                  ← System tray icon + settings (optional)
└── assets/
    └── icon.png             ← App icon for tray
```

---

## 4. Environment Variables

File: `.env`

```env
BOT_TOKEN=your_discord_bot_token_here
CHANNEL_ID=the_discord_channel_id_to_listen_to
WS_PORT=3069
DISPLAY_DURATION_MS=5000
MAX_QUEUE_SIZE=20
```

### How to get these values

**BOT_TOKEN:**
1. Go to https://discord.com/developers/applications
2. Click "New Application" → give it any name
3. Go to the "Bot" tab → click "Add Bot"
4. Click "Reset Token" → copy the token

**CHANNEL_ID:**
1. In Discord, go to Settings → Advanced → enable "Developer Mode"
2. Right-click the `#meme-drop` channel → "Copy Channel ID"

**Required Bot Permissions (set in Developer Portal → Bot):**
- MESSAGE CONTENT INTENT → ON
- SERVER MEMBERS INTENT → ON
- GUILDS INTENT → ON

**Bot invite URL (OAuth2 → URL Generator):**
- Scopes: `bot`
- Permissions: `Read Messages`, `Read Message History`, `View Channels`

---

## 5. Discord Bot Setup

File: `bot.js` (top section — bot logic)

### Responsibilities
- Connect to Discord using `BOT_TOKEN`
- Listen only to the channel matching `CHANNEL_ID`
- Parse every new message for:
  - **Attachments:** images (jpg, png, gif, webp), videos (mp4, webm)
  - **Embeds:** video URL, image URL, thumbnail URL, raw URL
  - **Text content:** plain text messages
  - **Stickers:** sticker URL if present
- Build a normalized payload object
- Send payload to all connected WebSocket clients

### Payload format (JSON sent over WebSocket)

```json
{
  "author": "username",
  "avatar": "https://cdn.discordapp.com/avatars/...",
  "text": "lmaooo look at this",
  "attachments": [
    {
      "url": "https://cdn.discordapp.com/attachments/.../funny.mp4",
      "type": "video/mp4",
      "width": 1280,
      "height": 720
    }
  ],
  "timestamp": 1717000000000
}
```

### Message parsing rules

```
message.attachments → loop each:
  - att.contentType starts with "image/" → type = "image"
  - att.contentType starts with "video/" → type = "video"
  - att.url ends with .gif → type = "image" (treat as img tag)
  - att.url ends with .mp4 or .webm → type = "video"

message.embeds → loop each:
  - embed.video.url exists → push as type "video"
  - embed.image.url exists → push as type "image"
  - embed.thumbnail.url exists → push as type "image"
  - embed.url exists and no other media → push as type "link"

message.stickers → loop each:
  - sticker.url exists → push as type "image"

message.content → if non-empty string and no attachments → include as text field
```

### Filtering rules
- Ignore messages from bots (`message.author.bot === true`)
- Ignore messages not in `CHANNEL_ID`
- If payload has no attachments AND no text → do not broadcast

---

## 6. WebSocket Server

File: `bot.js` (bottom section — WebSocket server)

### Setup

```
Port: process.env.WS_PORT || 3069
Library: ws
```

- Create a `WebSocket.Server` on startup
- Maintain a `Set` of connected clients
- On new connection → add to set; on close/error → remove from set
- `broadcast(data)` function: serialize to JSON, send to all open clients
- Log connection count on each connect/disconnect

### Message types sent from server to client

All messages are JSON strings with a `type` field:

```json
{ "type": "meme", "payload": { ...memePayload } }
{ "type": "ping" }
{ "type": "queue_size", "size": 3 }
```

---

## 7. Electron Overlay Window

File: `main.js`

### Window configuration

```javascript
new BrowserWindow({
  fullscreen: true,          // covers full screen
  transparent: true,         // background is see-through
  frame: false,              // no title bar or borders
  alwaysOnTop: true,         // stays above all other windows
  skipTaskbar: true,         // doesn't appear in taskbar
  focusable: false,          // doesn't steal focus from games
  webPreferences: {
    nodeIntegration: false,
    contextIsolation: true,
    preload: path.join(__dirname, 'preload.js')
  }
})
```

- Call `win.setIgnoreMouseEvents(true)` so all clicks pass through to the game/app underneath
- Load `overlay.html`
- On app `ready` event → create the window
- Handle `window-all-closed` and `activate` lifecycle events

### Preload script (`preload.js`)

- Expose a safe `ipcRenderer` bridge if needed for settings
- Keep it minimal — the overlay communicates primarily via WebSocket

---

## 8. Overlay HTML + CSS + JS

File: `overlay.html`

### HTML structure

```html
<body>
  <div id="overlay"></div>
  <div id="queue-badge" class="hidden">+0 waiting</div>
</body>
```

### CSS requirements

```css
/* Body: transparent, no scroll, full screen */
body {
  background: transparent;
  overflow: hidden;
  width: 100vw;
  height: 100vh;
  margin: 0;
  padding: 0;
}

/* Overlay container: full screen, centered content */
#overlay {
  position: fixed;
  top: 0; left: 0;
  width: 100%; height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

/* Meme wrapper: positions media + author tag together */
.meme-wrapper {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: none;
  /* position is randomized per drop — see JS positioning */
}

/* Media element: image or video */
.meme-media {
  max-width: 55vw;
  max-height: 55vh;
  border-radius: 14px;
  box-shadow: 0 8px 40px rgba(0,0,0,0.6);
  display: block;
}

/* Text meme bubble */
.meme-text {
  background: rgba(0, 0, 0, 0.80);
  color: #ffffff;
  font-family: 'Segoe UI', Arial, sans-serif;
  font-size: clamp(1.2rem, 3vw, 2.4rem);
  font-weight: 700;
  padding: 20px 32px;
  border-radius: 14px;
  text-align: center;
  max-width: 65vw;
  box-shadow: 0 8px 40px rgba(0,0,0,0.6);
  line-height: 1.4;
  word-break: break-word;
}

/* Author tag shown below media */
.author-tag {
  margin-top: 8px;
  background: rgba(88, 101, 242, 0.90);
  color: #ffffff;
  font-family: 'Segoe UI', Arial, sans-serif;
  font-size: 0.85rem;
  font-weight: 600;
  padding: 5px 14px;
  border-radius: 20px;
  white-space: nowrap;
}

/* Queue badge (top-right corner) */
#queue-badge {
  position: fixed;
  top: 20px;
  right: 20px;
  background: rgba(237, 66, 69, 0.90);
  color: white;
  font-family: 'Segoe UI', Arial, sans-serif;
  font-size: 0.9rem;
  font-weight: 700;
  padding: 6px 16px;
  border-radius: 20px;
  pointer-events: none;
  transition: opacity 0.3s;
}
#queue-badge.hidden { opacity: 0; }

/* Pop-in animation */
@keyframes popIn {
  0%   { transform: scale(0.4) rotate(-4deg); opacity: 0; }
  60%  { transform: scale(1.08) rotate(1deg); opacity: 1; }
  100% { transform: scale(1) rotate(0deg); opacity: 1; }
}

/* Fade-out animation */
@keyframes fadeOut {
  from { opacity: 1; transform: scale(1); }
  to   { opacity: 0; transform: scale(0.9); }
}

.pop-in  { animation: popIn  0.35s cubic-bezier(0.34,1.56,0.64,1) forwards; }
.fade-out { animation: fadeOut 0.4s ease forwards; }
```

### JavaScript requirements

#### WebSocket connection
- Connect to `ws://localhost:3069` on page load
- On `message` event → parse JSON → if `type === "meme"` → enqueue payload
- On `close` event → attempt reconnect after 2 seconds (loop)
- On `open` event → log "Overlay connected"

#### Queue system
- `queue` = array of payload objects
- `isShowing` = boolean flag
- `enqueue(payload)`:
  - If queue length >= `MAX_QUEUE_SIZE` (default 20) → drop oldest item
  - Push payload to queue
  - Update queue badge
  - If not currently showing → call `showNext()`
- `showNext()`:
  - If queue empty → set `isShowing = false`, hide badge, return
  - Set `isShowing = true`
  - Shift first item from queue
  - Call `displayMeme(item)`
  - Update badge count

#### Display logic (`displayMeme(item)`)

```
1. Create wrapper div.meme-wrapper
2. Determine random position (see positioning below)
3. Determine what to render:
   a. If attachments[0] exists:
      - type includes "video" OR url ends with .mp4/.webm:
        → create <video> element, set src, autoplay, muted=false, loop=false
        → on 'ended' event → removeWrapper() → showNext()
        → on 'error' event → removeWrapper() → showNext()
        → add to wrapper
      - type includes "image" OR url ends with .gif/.jpg/.png/.webp:
        → create <img> element, set src
        → add class meme-media
        → add to wrapper
        → schedule removal after DISPLAY_DURATION_MS
   b. Else if item.text is non-empty:
      → create div.meme-text, set innerText
      → schedule removal after DISPLAY_DURATION_MS
   c. Else:
      → call showNext() and return (nothing to display)
4. Create author tag div, set text to "🎮 " + item.author
5. Append media/text element + author tag to wrapper
6. Add class "pop-in" to wrapper
7. Append wrapper to #overlay
8. showNext() is called by the timeout/ended handler, not here
```

#### Positioning logic
- Do not always center — randomize position per drop so multiple drops don't stack
- Pick a random position from a predefined set:
  ```
  center, top-left, top-right, bottom-left, bottom-right, top-center, bottom-center
  ```
- Apply as `top`/`left`/`transform` CSS on the wrapper
- Example positions (as percentages):
  ```
  center:       top: 50%, left: 50%, transform: translate(-50%, -50%)
  top-left:     top: 15%, left: 15%, transform: translate(-50%, -50%)
  top-right:    top: 15%, left: 85%, transform: translate(-50%, -50%)
  bottom-left:  top: 75%, left: 15%, transform: translate(-50%, -50%)
  bottom-right: top: 75%, left: 85%, transform: translate(-50%, -50%)
  ```

#### Removal logic (`removeWrapper(wrapper)`)
- Add class `fade-out` to wrapper
- After 400ms (matching animation duration) → `wrapper.remove()`
- Call `showNext()`

---

## 9. Media Queue System

### Queue behavior rules

- Queue is FIFO (first in, first out)
- Only ONE meme is displayed at a time
- Next meme starts only after current one is fully removed
- For videos: wait for `ended` event (not a fixed timer)
- For images/text: display for `DISPLAY_DURATION_MS` milliseconds (default 5000)
- If queue has items waiting → show badge: `+N waiting`
- If queue is empty → hide badge

### Queue overflow handling
- If queue reaches `MAX_QUEUE_SIZE`:
  - Log a warning
  - Drop the oldest item (shift from front)
  - This prevents memory buildup during raid scenarios

---

## 10. Audio Playback

### For MP4/video attachments
- The `<video>` element handles audio automatically
- Set `muted = false` on the video element
- Set `volume = 1.0` (or read from a config value)
- The Electron window must NOT be muted
- In `main.js`, do NOT set `webPreferences.backgroundThrottling = false` — it is already on by default

### Volume control
- Expose a global `setVolume(0.0 to 1.0)` function in the overlay JS
- Can be called from the tray settings panel via `ipcRenderer`
- Default volume: `0.8`

### Audio for image/text drops (optional)
- Play a short "pop" sound effect when a non-video meme appears
- Store `assets/pop.mp3` in the assets folder
- Create an `<audio>` element pointing to that file
- Call `.play()` when a non-video item is displayed
- Keep the sound short (< 0.5 seconds)

---

## 11. OBS Integration

### Method A: Window Capture (Recommended for beginners)
1. In OBS, add Source → "Window Capture"
2. Select the `meme-overlay` Electron window
3. Enable "Allow Transparency" checkbox
4. Place this source at the TOP of your scene layers

### Method B: Browser Source (Requires local HTTP server)
1. In `bot.js`, also serve `overlay.html` via a local HTTP server on port `3070`:
   ```
   Use the built-in Node.js `http` module
   Serve overlay.html and any local assets at http://localhost:3070
   ```
2. In OBS, add Source → "Browser Source"
3. URL: `http://localhost:3070`
4. Width: 1920, Height: 1080 (match your stream resolution)
5. Check "Shutdown source when not visible" → OFF

### Why viewers see it
- OBS captures the overlay window or browser source
- The overlay is part of the stream output
- Whatever renders in the overlay is encoded into the stream
- Viewers on Twitch/YouTube see and hear everything in real time

---

## 12. Tray Icon + Settings Panel

File: `tray.js` (optional but recommended)

### Tray icon behavior
- Show a small icon in the system tray when app is running
- Right-click menu options:
  - **"Show Overlay"** → bring overlay window to front
  - **"Mute Audio"** → toggle audio on/off
  - **"Volume: 80%"** → opens a mini settings window
  - **"Clear Queue"** → send a "clear" message via WebSocket
  - **"Quit"** → close everything

### Settings mini-window (optional)
- Small 300×200 Electron `BrowserWindow` (not transparent, not fullscreen)
- Shows:
  - Volume slider (0–100)
  - Display duration slider (1–10 seconds)
  - "Test drop" button (sends a test payload to the overlay)
  - Connected status (green dot if WebSocket has active clients)

---

## 13. Optional Features

These are not required for the MVP but can be added after core functionality works.

### Cooldown per user
- In `bot.js`, maintain a `Map<userId, lastDropTimestamp>`
- If a user drops again within 10 seconds → ignore the message
- Send a Discord ephemeral reply (if slash commands are used): "Wait a bit before dropping again!"

### Target a specific person
- Parse message content for `@username` syntax
- Only display on the overlay of the targeted person
- Requires each overlay instance to know its "owner" (set via `.env`)

### Effects system
- When building `meme-wrapper`, randomly pick an effect class:
  - `effect-shake`: CSS keyframe that shakes the element
  - `effect-spin`: rotate 360 once on entry
  - `effect-bounce`: bounces up and down 3 times
  - `effect-flip`: scaleX(-1) flip on entry
- Add these as CSS `@keyframes` and apply class randomly (or based on a Discord command prefix like `!shake`)

### Discord slash command `/drop`
- Register a slash command `/drop url:<url>` using `discord.js` application commands
- When invoked, fetch the URL, determine media type, broadcast same payload
- Register commands using `client.application.commands.create()`

### Website scraper source (alternative to Discord)
- Use `puppeteer` to watch a webpage for new `<img>` or `<video>` elements
- On detection, build a payload and send it via WebSocket
- Useful for watching a custom web page instead of Discord

### Auto-reconnect
- If the Discord bot disconnects → auto-reconnect with exponential backoff
- If WebSocket clients disconnect → they auto-reconnect (already handled by client-side reconnect logic)

---

## 14. package.json Scripts

```json
{
  "name": "meme-overlay",
  "version": "1.0.0",
  "main": "main.js",
  "scripts": {
    "bot": "node bot.js",
    "overlay": "electron .",
    "start": "concurrently \"npm run bot\" \"npm run overlay\"",
    "dev": "concurrently -n BOT,OVERLAY -c cyan,magenta \"npm run bot\" \"npm run overlay\""
  }
}
```

---

## 15. Full Dependency List

### Production dependencies
```
discord.js         v14+    Discord bot library
ws                 v8+     WebSocket server
dotenv             v16+    Environment variable loader
electron           v30+    Desktop overlay window
concurrently       v8+     Run multiple npm scripts at once
```

### Install command
```bash
npm install discord.js ws dotenv concurrently
npm install --save-dev electron
```

---

## 16. Step-by-Step Build Order for Codex

Follow this exact order to avoid dependency issues:

```
Step 1: Create package.json with all dependencies listed above

Step 2: Create .env with placeholder values:
        BOT_TOKEN=REPLACE_ME
        CHANNEL_ID=REPLACE_ME
        WS_PORT=3069
        DISPLAY_DURATION_MS=5000
        MAX_QUEUE_SIZE=20

Step 3: Create .gitignore containing:
        node_modules/
        .env

Step 4: Build bot.js
        - Import discord.js Client, GatewayIntentBits
        - Import ws WebSocket.Server
        - Import dotenv
        - Start WebSocket server on WS_PORT
        - Implement broadcast() function
        - Create Discord client with correct intents
        - Implement messageCreate handler with full attachment/embed parsing
        - Call bot.login(process.env.BOT_TOKEN)

Step 5: Build overlay.html
        - Write full HTML structure (body, #overlay div, #queue-badge)
        - Write all CSS (transparent body, animations, media styles, author tag)
        - Write JavaScript (WebSocket client, queue array, enqueue, showNext, displayMeme, removeWrapper, positioning)

Step 6: Build preload.js
        - Minimal file — expose contextBridge if needed
        - If no IPC needed, can be an empty file

Step 7: Build main.js
        - Import electron app, BrowserWindow, path
        - createOverlay() function with all window config options listed in section 7
        - setIgnoreMouseEvents(true)
        - loadFile('overlay.html')
        - app.whenReady() handler
        - app.on('window-all-closed') handler

Step 8: Create assets/ folder
        - Add a placeholder icon.png (any 32x32 PNG)

Step 9: (Optional) Build tray.js
        - System tray icon
        - Right-click context menu with options listed in section 12

Step 10: Test the full flow:
        - Run: npm start
        - Bot should log "Logged in as <BotName>"
        - WebSocket should log "WebSocket server running on port 3069"
        - Electron overlay window should open (transparent, fullscreen)
        - Post an image in Discord → should appear on screen
        - Post an MP4 in Discord → should appear with audio
        - Post text in Discord → should appear as text bubble

Step 11: OBS Setup
        - Add Window Capture source for the Electron window
        - Place it at top of scene stack
        - Verify transparency is working
```

---

## Notes for Codex

- **Never hardcode the bot token** — always read from `process.env.BOT_TOKEN`
- **The overlay must be completely transparent** — `transparent: true` AND `frame: false` in BrowserWindow config
- **Videos must autoplay with audio** — do not set `muted = true` on video elements
- **Queue is critical** — without it, multiple drops will stack on screen simultaneously
- **The bot and overlay communicate ONLY via WebSocket** — they are separate processes
- **Test with real Discord messages** — not mock data — before calling it done
- **OBS sees the Electron window** — the overlay does not need to be a separate HTTP server unless using Browser Source method
