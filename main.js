// Inkbook — Electron main process: window, menu and on-disk storage.
const { app, BrowserWindow, ipcMain, dialog, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const updater = require('./updater');

const dataDir = () => path.join(app.getPath('userData'), 'library');
// Keys look like "tests/abc123" — keep them to safe characters so they can't escape dataDir.
function keyPath(key, ext) {
  if (!/^[A-Za-z0-9_\-\/]+$/.test(key) || key.includes('..')) throw new Error('bad key ' + key);
  return path.join(dataDir(), key + ext);
}

ipcMain.handle('kv:get', (_e, key) => {
  const p = keyPath(key, '.json');
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
});
ipcMain.handle('kv:set', (_e, key, value) => {
  const p = keyPath(key, '.json');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p + '.tmp', JSON.stringify(value));
  fs.renameSync(p + '.tmp', p);
  return true;
});
ipcMain.handle('kv:del', (_e, key) => {
  for (const ext of ['.json', '.bin']) { const p = keyPath(key, ext); if (fs.existsSync(p)) fs.unlinkSync(p); }
  return true;
});
ipcMain.handle('kv:list', (_e, prefix) => {
  const dir = path.dirname(keyPath(prefix + 'x', ''));
  if (!fs.existsSync(dir)) return [];
  const base = prefix.slice(prefix.lastIndexOf('/') + 1);
  return fs.readdirSync(dir).filter(f => f.endsWith('.json') && f.startsWith(base))
    .map(f => path.posix.join(path.posix.dirname(prefix + 'x'), f.slice(0, -5)));
});
ipcMain.handle('bin:get', (_e, key) => {
  const p = keyPath(key, '.bin');
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
});
ipcMain.handle('bin:set', (_e, key, bytes) => {
  const p = keyPath(key, '.bin');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, Buffer.from(bytes));
  return true;
});
ipcMain.handle('dialog:openPdfs', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose practice test PDFs', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (r.canceled) return [];
  return r.filePaths.map(f => ({ name: path.basename(f), data: fs.readFileSync(f) }));
});
ipcMain.handle('app:quit', () => app.quit());
ipcMain.handle('app:version', () => app.getVersion());

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 700,
    title: 'Inkbook', backgroundColor: '#ffffff', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // Links (e.g. Desmos terms) open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('file:')) ev.preventDefault(); });
}

const isMac = process.platform === 'darwin';
Menu.setApplicationMenu(Menu.buildFromTemplate([
  ...(isMac ? [{ role: 'appMenu' }] : []),
  { role: 'editMenu' },
  { label: 'View', submenu: [
    { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' },
    { role: 'togglefullscreen' }, { role: 'toggleDevTools' },
  ] },
  { role: 'windowMenu' },
]));

app.whenReady().then(() => {
  createWindow();
  updater.init(ipcMain);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
