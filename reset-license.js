/**
 * One-time license reset — run via: electron reset-license.js
 * This deletes any stored license so the app starts as Free.
 */
const { app, safeStorage } = require('electron');
const { createLicenseStore } = require('./license');
const fs = require('fs');
const path = require('path');

// Respect dev-mode userData override (same logic as main.js)
const APP_EDITION = (process.env.DROPZONE_EDITION || '').trim().toLowerCase() === 'pro' ? 'pro' : 'free';
if (!app.isPackaged) {
  app.setPath('userData', path.join(__dirname, `.dropzone-user-data-${APP_EDITION}`));
}

app.whenReady().then(() => {
  // Also nuke any old packaged-build license files
  const oldPaths = [
    path.join(app.getPath('appData'), 'dropzone', 'license.json'),
    path.join(app.getPath('appData'), 'DropZone Free', 'license.json'),
    path.join(app.getPath('appData'), 'DropZone Pro', 'license.json'),
  ];
  for (const p of oldPaths) {
    try { fs.unlinkSync(p); console.log('Deleted:', p); } catch {}
  }

  const store = createLicenseStore({ app, safeStorage });
  const before = store.loadLicense();
  console.log('License before:', JSON.stringify(before));
  const after = store.deactivateLicense();
  console.log('License after:', JSON.stringify(after));
  console.log('Done — stored license cleared.');
  app.exit(0);
});
