# DropZone — GUI Specification
### Desktop App (Electron · Windows EXE · Full Release)

> This document describes every screen, component, interaction, and visual detail  
> needed to build the DropZone desktop GUI. The app must feel like a premium,  
> release-quality streamer tool — dark, confident, and razor-sharp.

---

## Design System

### Brand Identity

| Token | Value |
|---|---|
| Primary accent | `#FF6B2B` (orange) |
| Accent hover | `#E8400A` |
| Accent glow | `rgba(255, 107, 43, 0.25)` |
| Background deep | `#0A0A0F` |
| Background card | `#111118` |
| Background elevated | `#1A1A26` |
| Border subtle | `rgba(255,255,255,0.07)` |
| Border accent | `rgba(255,107,43,0.35)` |
| Text primary | `#F0F0F5` |
| Text secondary | `#7A7A9A` |
| Text muted | `#3A3A52` |
| Success green | `#22C55E` |
| Warning yellow | `#EAB308` |
| Danger red | `#EF4444` |

### Typography

| Role | Font | Weight | Size |
|---|---|---|---|
| App title / logo | `Bebas Neue` | 400 | 28px |
| Section headings | `Syne` | 700 | 13px uppercase tracked |
| Body / labels | `DM Sans` | 400 | 13px |
| Numbers / stats | `DM Mono` | 500 | 14px |
| Buttons | `DM Sans` | 600 | 12px uppercase |
| Tiny labels | `DM Sans` | 400 | 11px |

> Load all fonts from Google Fonts. Never fall back to system fonts.

### Spacing Scale
`4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64px`

### Border Radius Scale
- Small (inputs, badges): `6px`
- Medium (cards, panels): `12px`
- Large (modal, main panels): `16px`
- Pill (status dots, tags): `999px`

### Shadows
```
card shadow:    0 2px 12px rgba(0,0,0,0.5)
accent shadow:  0 0 20px rgba(255,107,43,0.2)
modal shadow:   0 8px 48px rgba(0,0,0,0.8)
```

### Scrollbars
Custom styled: 4px wide, `#2A2A3A` track, `#FF6B2B` thumb, rounded.

---

## App Shell

### Window Chrome
- **Frameless window** — no native OS title bar
- **Custom title bar** built in HTML at the very top of the app (height: 40px)
  - Left: DropZone logo (D icon 20px) + wordmark `DROPZONE` in Bebas Neue
  - Center: nothing (empty)
  - Right: minimize `−`, maximize `□`, close `×` buttons (custom styled)
  - The title bar doubles as the drag region (`-webkit-app-region: drag`)
  - Buttons are `no-drag`
  - On hover, close button turns red (`#EF4444`), others turn `#FF6B2B`
- **Window size:** 960 × 640px minimum, resizable, remembers last size/position
- **Background:** `#0A0A0F` — deep near-black

### Layout Structure
The app uses a **two-column layout** after the title bar:

```
┌─────────────────────────────────────────┐
│              TITLE BAR (40px)           │
├──────────────┬──────────────────────────┤
│              │                          │
│  LEFT NAV    │     MAIN CONTENT         │
│  (200px)     │     (flex-fill)          │
│              │                          │
│              │                          │
│              │                          │
└──────────────┴──────────────────────────┘
```

---

## Left Navigation Sidebar

### Dimensions
- Width: `200px`, fixed
- Background: `#0D0D15`
- Right border: `1px solid rgba(255,255,255,0.05)`
- Full height minus title bar

### Top Section — Connection Status
A compact status card at the top of the sidebar:

```
┌──────────────────────┐
│  ● CONNECTED         │
│  discord.gg/yourserver│
└──────────────────────┘
```

- Dot is animated pulse when connected (green), static grey when disconnected
- Server name in secondary text color, truncated with ellipsis if long
- Clicking this card navigates to the Setup screen

### Navigation Items
Each nav item is a full-width row (height: 40px):
- Icon (18px, Tabler outline) + label text
- Active state: left orange border (3px), background `rgba(255,107,43,0.08)`, text primary color
- Inactive: no border, transparent bg, text secondary color
- Hover: background `rgba(255,255,255,0.04)`

| Icon | Label | Route |
|---|---|---|
| `ti-dashboard` | Dashboard | `/dashboard` |
| `ti-settings-2` | Setup | `/setup` |
| `ti-stack` | Queue | `/queue` |
| `ti-history` | History | `/history` |
| `ti-adjustments` | Settings | `/settings` |

### Bottom Section — Version + Links
Pinned to the bottom of the sidebar:
- Version string: `v1.0.0` in muted text
- Two icon buttons side by side: `ti-brand-github` and `ti-help-circle`
- Both open in the system browser via `shell.openExternal()`

---

## Screen 1 — Dashboard (Home)

> The main screen users see when the app is running. Shows live status, the drop feed, and quick controls.

### Top Stats Bar
A row of 3 stat cards across the top of the content area:

```
┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│  DROPS TODAY │ │  QUEUE SIZE  │ │  CONNECTED   │
│     142      │ │      3       │ │   4 viewers  │
└──────────────┘ └──────────────┘ └──────────────┘
```

- Each card: background `#111118`, border `1px solid rgba(255,255,255,0.07)`, radius `12px`, padding `16px 20px`
- Number: `DM Mono` 28px, white
- Label: `DM Sans` 11px uppercase tracked, secondary color
- "Queue Size" card: number turns orange when queue > 0
- "Connected" card: number turns green when viewers > 0, has live animated dot

### Live Drop Feed

The center of the dashboard — a vertically scrolling feed of recent drops.

**Feed header:**
- Label `LIVE FEED` in section heading style
- Right side: `CLEAR ALL` ghost button (small, danger color on hover)

**Feed item (each drop):**
```
┌────────────────────────────────────────────────────┐
│  [thumbnail]   username          image.gif    2s ago│
│   48×48        @discordtag       via Discord  ↻ 🗑  │
└────────────────────────────────────────────────────┘
```

- Background: `#111118`, border-bottom `1px solid rgba(255,255,255,0.05)`
- Thumbnail: 48×48px, `object-fit: cover`, radius `8px`. For video, show first frame with a play icon overlay
- Username: primary text, `DM Sans` 13px bold
- Discord tag: secondary color, smaller
- Media type badge: pill badge (`IMAGE` / `VIDEO` / `GIF` / `TEXT`) with color coding:
  - IMAGE → blue tint
  - VIDEO → orange tint
  - GIF → purple tint
  - TEXT → grey tint
- Timestamp: muted, right-aligned
- Action buttons appear on row hover: replay (`↻`) and delete (`🗑`) — icon buttons, 28px, ghost style
- New items slide in from the top with a smooth `translateY` + `opacity` animation
- Max 50 items shown; older ones fade out the bottom

**Empty state** (no drops yet):
- Centered illustration: large `ti-device-gamepad-2` icon (80px, muted color)
- Text: `"Waiting for your squad to drop something..."`
- Subtext: `"Post an image, GIF or video in your Discord channel"`

### Bottom Quick Controls Bar
A thin bar at the bottom of the dashboard (height: 52px):
- Background: `#0D0D15`, top border subtle
- Left: `OVERLAY` toggle switch with label — toggles the overlay window on/off
- Center: `MUTE AUDIO` toggle switch
- Right: Volume slider — orange filled track, 160px wide

---

## Screen 2 — Setup

> First-run experience and reconnection screen. Must be beautiful enough to feel like onboarding.

### Layout
Centered single-column form, max-width `480px`, vertically centered in the content area.

### Header
- Large `ti-brand-discord` icon (48px, `#5865F2` Discord blue)
- Title: `Connect to Discord`
- Subtitle: `"Paste your bot token and choose the channel DropZone will listen to."`

### Form Fields

**Bot Token field:**
- Label: `BOT TOKEN`
- Input: full width, password-type (masked with dots), monospace font
- Right side of input: eye icon to toggle visibility
- Below: helper text `"Found in Discord Developer Portal → Bot → Reset Token"` with a `ti-external-link` icon that opens the URL

**Channel ID field:**
- Label: `CHANNEL ID`
- Input: full width, monospace font, number-only
- Below: helper text `"Right-click any channel in Discord → Copy Channel ID"` with `ti-info-circle`

**Test Connection button:**
- Full width, height 44px, background `#FF6B2B`, text `TEST CONNECTION`
- On click: shows inline loading spinner, then either:
  - Success state: green checkmark + `"Connected to #meme-drops in YourServer"` 
  - Error state: red X + descriptive error message (e.g. `"Invalid token"` / `"Channel not found"`)

**Save & Start button:**
- Full width, height 48px, disabled until test passes
- Background: gradient `#FF6B2B → #E8400A`
- Text: `START DROPZONE`
- Has a subtle shimmer animation when enabled

### Already Connected State
If credentials are saved, show a condensed "reconnect" card instead of the full form:
- Shows server name, channel name, bot username with avatar
- Two buttons: `RECONNECT` and `CHANGE SETTINGS`

---

## Screen 3 — Queue

> Live view of what's waiting to be displayed. Users can reorder, skip, or remove items.

### Queue Stats Header
- `X items waiting` — count in large orange monospace number
- `Estimated time: ~Xs` — calculated from display durations
- `SKIP CURRENT` button — skips the currently displaying item
- `CLEAR QUEUE` button — danger ghost button

### Queue List
Drag-and-drop reorderable list (use `dragula` or similar).

**Queue item:**
```
┌─────────────────────────────────────────────────────┐
│ ≡  [thumbnail]  @username  VIDEO  00:14  ↑ ↓  🗑   │
└─────────────────────────────────────────────────────┘
```

- `≡` drag handle (cursor: grab)
- Thumbnail 40×40px
- Username + media type badge
- Duration estimate (`DM Mono`, orange)
- Up / Down arrows to reorder (alternative to drag)
- Delete button
- Currently playing item (first in list) has a left orange border + animated progress bar underneath it

### Empty State
- Icon `ti-checks` (large, muted)
- `"Queue is empty"` 
- `"Drops will appear here as your squad posts them"`

---

## Screen 4 — History

> A searchable, filterable log of every drop that has been displayed.

### Filter Bar (top)
Horizontal row of controls:
- Search input: `ti-search` icon prefix, placeholder `"Search by username or type..."`
- Type filter: pill buttons `ALL` · `IMAGE` · `VIDEO` · `GIF` · `TEXT` (toggle active state)
- Date range: `TODAY` · `THIS WEEK` · `ALL TIME` pill toggle
- `EXPORT CSV` button — right aligned, ghost style

### History Table
Full-width table with subtle row hover:

| # | Preview | User | Type | Duration | Time | Actions |
|---|---|---|---|---|---|---|
| 1 | thumbnail | @user | VIDEO | 0:14 | 2 min ago | Replay · Delete |

- Alternating row backgrounds (barely perceptible: `#111118` / `#0F0F16`)
- Clicking preview thumbnail opens a modal with the full media
- `Replay` re-queues the item
- Pagination at the bottom: `← Previous` · page numbers · `Next →`

### Empty State
- `ti-history` icon large, muted
- `"No drops yet"`

---

## Screen 5 — Settings

> All configuration options for the app. Clean grouped sections.

### Layout
Single column, max-width `560px`, sections separated by subtle dividers.

---

### Section: Overlay

**Display Duration**
- Label: `Display duration`
- Description: `"How long images and text stay on screen"`
- Control: horizontal slider, range 1–15 seconds, current value shown in orange pill badge to the right
- Default: `5s`

**Display Position**
- Label: `Default position`
- Description: `"Where drops appear on screen"`
- Control: 3×3 visual position grid picker (like VS Code alignment buttons)
  - 9 clickable cells representing screen positions (top-left, top-center, top-right, middle-left, center, middle-right, bottom-left, bottom-center, bottom-right)
  - Active cell: filled orange
  - Default: `center`
- Below: checkbox `"Randomize position per drop"` — when checked, the grid is disabled

**Max Queue Size**
- Label: `Max queue size`
- Description: `"Drops beyond this limit are discarded"`
- Control: number input, min 1, max 100
- Default: `20`

---

### Section: Audio

**Master Volume**
- Label: `Master volume`
- Control: full-width slider, 0–100%, orange fill
- Value badge showing percentage
- Default: `80%`

**Drop Sound**
- Label: `Play sound on image drops`
- Control: toggle switch
- Sub-option (shown when on): `Choose sound` — dropdown with options: `Pop` · `Whoosh` · `Beep` · `None` and a preview play button `▶`

**Mute When Focused**
- Label: `Mute audio when game is focused`
- Control: toggle switch
- Description: `"Prevents audio drops while you're actively gaming"`

---

### Section: Appearance

**Overlay Animation**
- Label: `Entry animation`
- Control: dropdown — `Pop In` · `Slide Down` · `Fade` · `Bounce` · `Random`

**Author Tag**
- Label: `Show author tag`
- Description: `"Display the Discord username below each drop"`
- Control: toggle switch (default: on)

**Author Tag Color**
- Label: `Author tag color`
- Control: color swatch row — 6 preset colors (Discord purple, orange, green, red, white, black) + custom color picker input

---

### Section: Cooldowns

**Per-User Cooldown**
- Label: `Per-user cooldown`
- Description: `"Prevent the same user from dropping too frequently"`
- Control: toggle switch + number input (seconds) shown when on
- Default: `off`

**Global Cooldown**
- Label: `Global cooldown between drops`
- Description: `"Minimum time between any drops, regardless of user"`
- Control: toggle + number input (seconds)
- Default: `off`

---

### Section: Startup

**Launch at Windows startup**
- Toggle switch (uses `auto-launch` npm package)

**Start minimized to tray**
- Toggle switch

**Check for updates on launch**
- Toggle switch (default: on)

---

### Section: Danger Zone
Red-bordered card at the bottom:

- `RESET ALL SETTINGS` — ghost danger button, requires confirmation dialog
- `CLEAR ALL HISTORY` — ghost danger button, requires confirmation dialog
- `DISCONNECT BOT` — ghost danger button, clears saved credentials

---

## System Tray

When minimized, DropZone lives in the Windows system tray.

**Tray icon:** The DropZone D icon, 16×16px, orange on dark

**Right-click context menu:**
```
● Connected to #meme-drops
─────────────────────────
  Open DropZone
  Toggle Overlay          ✓ On
  Mute Audio              
─────────────────────────
  Queue: 2 waiting
  Skip Current
  Clear Queue
─────────────────────────
  Settings
  Check for Updates
─────────────────────────
  Quit DropZone
```

- `● Connected` line is green dot when connected, grey when not
- Menu items match the sidebar navigation structure
- `Quit DropZone` shows a confirmation if queue is not empty: `"3 drops are waiting. Quit anyway?"`

---

## Modals

### Confirmation Modal

Used for destructive actions (clear queue, reset settings, etc.):

```
┌──────────────────────────────────────┐
│  ⚠  Clear Queue                      │
│                                      │
│  This will remove all 5 waiting      │
│  drops. This cannot be undone.       │
│                                      │
│           [Cancel]  [Clear Queue]    │
└──────────────────────────────────────┘
```

- Backdrop: `rgba(0,0,0,0.75)` blur
- Card: `#111118`, `16px` radius, `400px` wide
- Warning icon: `#EAB308`
- Cancel: ghost button
- Confirm: filled danger red button

### Media Preview Modal

Opened when clicking a history item thumbnail:

```
┌────────────────────────────────────────────┐
│  @username · 3 minutes ago            [×]  │
│                                            │
│  ┌──────────────────────────────────────┐  │
│  │                                      │  │
│  │         [media displayed]            │  │
│  │                                      │  │
│  └──────────────────────────────────────┘  │
│                                            │
│         [Replay Drop]  [Delete]            │
└────────────────────────────────────────────┘
```

- Max media size: 80vw × 70vh
- Video autoplays with controls shown
- Image shown at full resolution, scrollable if taller than container

### Update Available Modal

Shown on launch if a new version is found:

```
┌─────────────────────────────────────┐
│  🎉  DropZone v1.1.0 is ready       │
│                                     │
│  What's new:                        │
│  · GIF quality improvements         │
│  · Per-user cooldown added          │
│  · Bug fixes                        │
│                                     │
│      [Later]  [Download Update]     │
└─────────────────────────────────────┘
```

---

## Onboarding Flow (First Launch)

On first launch (no saved credentials), show a 3-step onboarding wizard instead of the normal layout.

### Step 1 — Welcome
- Full-screen centered card
- DropZone logo large (120px)
- `"Welcome to DropZone"`
- `"The live meme overlay for streamers."`
- `[Get Started →]` button

### Step 2 — Connect Discord
- The setup form (same as Screen 2)
- Progress indicator: `● ● ○` at top

### Step 3 — Set Up OBS
- Two-option cards side by side:
  - `Window Capture` — description + illustration
  - `Browser Source` — description + illustration
- Each card is clickable and shows detailed OBS steps when selected
- Progress indicator: `● ● ●`
- `[Finish Setup →]` button

---

## Animations & Micro-Interactions

| Element | Animation |
|---|---|
| App launch | Window fades in over 200ms |
| Nav item change | Content panel fades out (80ms) → fades in (150ms) |
| New feed item | Slides in from top: `translateY(-20px) → 0` + `opacity 0 → 1` over 250ms |
| Drop feed clear | Items stagger-fade out, 30ms delay between each |
| Toggle switch | Thumb slides smoothly, 180ms ease |
| Slider drag | Orange fill tracks in real time, no lag |
| Stat counter | Animates number up/down with a `countUp` effect on change |
| Queue progress bar | Linear fill, live-updating, no transitions (accurate) |
| Button press | Scale `0.97` on `:active`, 80ms ease |
| Card hover | `translateY(-1px)` + slightly brighter border, 120ms |
| Modal open | Scale `0.95 → 1` + fade, 180ms cubic-bezier |
| Status dot (connected) | Infinite pulse: ring expands and fades out every 2s |

---

## Installer & EXE

### Build Tool
Use **`electron-builder`** to package the app.

### `electron-builder` config (in `package.json`):
```json
"build": {
  "appId": "com.dropzone.app",
  "productName": "DropZone",
  "win": {
    "target": "nsis",
    "icon": "assets/icon.ico"
  },
  "nsis": {
    "oneClick": true,
    "perMachine": false,
    "installerIcon": "assets/icon.ico",
    "installerHeaderIcon": "assets/icon.ico",
    "shortcutName": "DropZone",
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true
  },
  "files": [
    "dist/**/*",
    "assets/**/*",
    "node_modules/**/*",
    "main.js",
    "preload.js",
    "package.json"
  ]
}
```

### Required Assets
| File | Description |
|---|---|
| `assets/icon.ico` | Windows icon — must include sizes: 16, 32, 48, 64, 128, 256px |
| `assets/icon.png` | 1024×1024px PNG source |
| `assets/tray.ico` | 16×16px tray icon |
| `assets/pop.mp3` | Short pop sound for image drops |
| `assets/whoosh.mp3` | Whoosh sound effect |

### Auto-Update
Use **`electron-updater`** (part of electron-builder):
- Check GitHub Releases on launch
- Download in background
- Notify user via the Update modal
- Install on next relaunch

### Build Script
```bash
npm run build
```
Outputs: `dist/DropZone Setup 1.0.0.exe`

---

## Accessibility

- All interactive elements are keyboard-focusable (`Tab` order)
- Focus ring: `2px solid #FF6B2B`, `outline-offset: 2px`
- All icon-only buttons have `aria-label` attributes
- Toggles use `role="switch"` with `aria-checked`
- Color is never the sole indicator of state (always paired with icon or label)
- Minimum contrast ratio: 4.5:1 for all text

---

## Performance Requirements

| Metric | Target |
|---|---|
| App launch time | < 2 seconds to interactive |
| Memory usage (idle) | < 120 MB RAM |
| CPU usage (idle) | < 1% |
| Feed update latency | < 50ms from WebSocket message to DOM |
| Animation frame rate | 60fps on all transitions |
| EXE installer size | < 80 MB |

---

## File Structure for GUI

```
meme-overlay/
├── main.js                    ← Electron main process
├── preload.js                 ← Context bridge
├── overlay.html               ← The stream overlay (separate window)
├── src/
│   ├── index.html             ← Main app shell
│   ├── styles/
│   │   ├── global.css         ← CSS variables, resets, fonts
│   │   ├── layout.css         ← Shell, sidebar, title bar
│   │   ├── components.css     ← Buttons, inputs, toggles, badges
│   │   └── animations.css     ← All keyframes and transitions
│   └── pages/
│       ├── dashboard.html     ← Dashboard screen
│       ├── setup.html         ← Setup / connect screen
│       ├── queue.html         ← Queue management screen
│       ├── history.html       ← Drop history screen
│       └── settings.html      ← Settings screen
├── renderer/
│   ├── app.js                 ← Router, init, IPC listeners
│   ├── dashboard.js           ← Dashboard logic
│   ├── setup.js               ← Setup form + Discord connection
│   ├── queue.js               ← Queue drag/drop + controls
│   ├── history.js             ← History table + filters
│   ├── settings.js            ← Settings persistence
│   └── tray.js                ← Tray menu builder
├── bot.js                     ← Discord bot + WebSocket server
├── assets/
│   ├── icon.ico
│   ├── icon.png
│   ├── tray.ico
│   ├── pop.mp3
│   └── whoosh.mp3
└── package.json
```

---

## Notes for Codex

- Use **vanilla JS + CSS** for the renderer (no React needed — keeps the EXE small)
- Use **CSS custom properties** for every color and spacing value — no hardcoded values in component files
- Use **IPC** (`ipcMain` / `ipcRenderer`) for all communication between `main.js` and renderer pages
- Store all user settings with **`electron-store`** (persists JSON to `AppData`)
- The **overlay window** (`overlay.html`) is a separate `BrowserWindow` — it is NOT part of the main GUI
- The **bot** runs as a child process spawned by `main.js` using Node's `child_process.fork()`
- All **external links** must use `shell.openExternal()` — never `window.open()`
- Never load remote URLs in the main window — only `loadFile()` with local HTML
- **Content Security Policy** must be set in `main.js` to prevent XSS
- Use `contextIsolation: true` and `nodeIntegration: false` in all BrowserWindows
