const path = require('path');
const { execFileSync } = require('child_process');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const exePath = path.join(context.appOutDir, 'DropZone.exe');
  const iconPath = path.join(context.packager.projectDir, 'assets', 'icon.ico');
  const rceditPath = path.join(context.packager.projectDir, 'node_modules', 'electron-winstaller', 'vendor', 'rcedit.exe');

  execFileSync(rceditPath, [
    exePath,
    '--set-icon',
    iconPath,
    '--set-version-string',
    'ProductName',
    'DropZone',
    '--set-version-string',
    'FileDescription',
    'DropZone',
    '--set-version-string',
    'InternalName',
    'DropZone',
    '--set-version-string',
    'OriginalFilename',
    'DropZone.exe'
  ], { stdio: 'inherit' });
};
