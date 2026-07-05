const path = require('path');
const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage } = require('electron');

let tray = null;
let settingsWindow = null;
let overlayWindow = null;
let openLauncher = null;
let getState = null;
let skipCurrent = null;
let clearQueue = null;
let muted = false;
let volume = 0.8;

function createTray(window, options = {}) {
  overlayWindow = window;
  openLauncher = typeof options.openLauncher === 'function' ? options.openLauncher : openLauncher;
  getState = typeof options.getState === 'function' ? options.getState : getState;
  skipCurrent = typeof options.skipCurrent === 'function' ? options.skipCurrent : skipCurrent;
  clearQueue = typeof options.clearQueue === 'function' ? options.clearQueue : clearQueue;

  if (!tray) {
    tray = new Tray(createIcon());
    tray.setToolTip('DropZone');
  }

  refreshMenu();
  return tray;
}

function createIcon() {
  return nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.ico'));
}

function refreshMenu() {
  if (!tray) return;
  const state = getState ? getState() : {};
  const connected = state.botRunning && state.setupComplete;
  const queueWaiting = state.queue && Number(state.queue.waiting) || 0;
  const overlayOn = Boolean(state.overlayRunning);

  const menu = Menu.buildFromTemplate([
    {
      label: `${connected ? '●' : '○'} ${connected ? `Connected to ${state.connectionInfo ? state.connectionInfo.channelName : 'Discord'}` : 'Disconnected'}`,
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Open DropZone',
      click: () => {
        if (openLauncher) openLauncher();
      }
    },
    {
      label: 'Toggle Overlay',
      type: 'checkbox',
      checked: overlayOn,
      click: () => {
        if (!overlayWindow || overlayWindow.isDestroyed()) return;
        overlayWindow.isVisible() ? overlayWindow.hide() : overlayWindow.show();
      }
    },
    {
      label: muted ? 'Unmute Audio' : 'Mute Audio',
      click: () => {
        muted = !muted;
        sendVolumeToOverlay();
        syncSettingsWindow();
        refreshMenu();
      }
    },
    {
      label: 'Settings',
      click: openSettingsWindow
    },
    { type: 'separator' },
    {
      label: `Queue: ${queueWaiting} waiting`,
      enabled: false
    },
    {
      label: 'Skip Current',
      click: () => {
        if (skipCurrent) skipCurrent();
        else sendToOverlay('overlay:skip-current');
      }
    },
    {
      label: 'Clear Queue',
      click: () => {
        if (clearQueue) clearQueue();
        else sendToOverlay('overlay:clear-queue');
      }
    },
    { type: 'separator' },
    {
      label: 'Check for Updates',
      enabled: false
    },
    { type: 'separator' },
    {
      label: 'Quit DropZone',
      click: () => app.quit()
    }
  ]);

  tray.setContextMenu(menu);
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    syncSettingsWindow();
    return;
  }

  settingsWindow = new BrowserWindow({
    title: 'DropZone Settings',
    width: 320,
    height: 230,
    icon: path.join(__dirname, 'assets', 'icon.png'),
    resizable: false,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.webContents.once('did-finish-load', syncSettingsWindow);
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function sendToOverlay(channel, payload) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayWindow.webContents.send(channel, payload);
}

function sendVolumeToOverlay() {
  sendToOverlay('overlay:set-volume', muted ? 0 : volume);
}

function syncSettingsWindow() {
  if (!settingsWindow || settingsWindow.isDestroyed()) return;

  settingsWindow.webContents.send('settings:state', {
    muted,
    volume
  });
}

ipcMain.on('settings:set-volume', (_event, value) => {
  const next = Number(value);
  if (!Number.isFinite(next)) return;

  volume = Math.max(0, Math.min(1, next));
  muted = volume === 0 ? true : muted;
  sendVolumeToOverlay();
  syncSettingsWindow();
  refreshMenu();
});

ipcMain.on('settings:set-muted', (_event, value) => {
  muted = Boolean(value);
  sendVolumeToOverlay();
  syncSettingsWindow();
  refreshMenu();
});

ipcMain.on('settings:clear-queue', () => {
  sendToOverlay('overlay:clear-queue');
});

ipcMain.on('settings:test-drop', () => {
  sendToOverlay('overlay:test-drop');
});

module.exports = {
  createTray
};
