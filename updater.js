// Inkbook update system.
// Windows: electron-updater downloads new releases in the background and installs them on restart.
// macOS: the app isn't signed by Apple, so the standard updater can't install. Instead we download the
// new .zip from the GitHub release, unpack it next to the current app, and swap it in when the user restarts.
const { app, BrowserWindow, net } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = 'Parzival-Samanyolu/Inkbook';
const CHECK_EVERY = 4 * 60 * 60 * 1000;

let state = { status: 'idle', current: app.getVersion() };
let macReady = null; // { newApp }
let winUpdater = null;

function set(patch) {
  state = { ...state, ...patch, current: app.getVersion() };
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('update:state', state);
}
const newer = (a, b) => {
  const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, err => err ? rej(err) : res()));

function fetchJson(url) {
  return new Promise((res, rej) => {
    const req = net.request({ url, headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Inkbook-updater' } });
    let body = '';
    req.on('response', r => {
      r.on('data', d => { body += d; });
      r.on('end', () => r.statusCode === 200 ? res(JSON.parse(body)) : rej(new Error('GitHub answered ' + r.statusCode)));
    });
    req.on('error', rej); req.end();
  });
}
function download(url, dest, onProgress) {
  return new Promise((res, rej) => {
    const req = net.request({ url, redirect: 'follow', headers: { 'User-Agent': 'Inkbook-updater' } });
    req.on('response', r => {
      if (r.statusCode !== 200) return rej(new Error('Download failed (' + r.statusCode + ')'));
      const total = +r.headers['content-length'] || 0; let got = 0;
      const out = fs.createWriteStream(dest);
      r.on('data', d => { out.write(d); got += d.length; if (total) onProgress(got / total); });
      r.on('end', () => out.end(res));
      r.on('error', rej);
    });
    req.on('error', rej); req.end();
  });
}

// ---------- macOS ----------
function macBundle() { return path.resolve(app.getPath('exe'), '../../..'); }
function macCanUpdate() {
  const b = macBundle();
  if (b.startsWith('/Volumes/') || b.includes('AppTranslocation')) return 'Move Inkbook into your Applications folder to get automatic updates.';
  try { fs.accessSync(path.dirname(b), fs.constants.W_OK); } catch { return 'Inkbook can’t update itself in this folder. Move it into Applications.'; }
  return null;
}
async function macCheck(manual) {
  set({ status: 'checking' });
  const rel = await fetchJson(`https://api.github.com/repos/${REPO}/releases/latest`);
  const version = rel.tag_name.replace(/^v/, '');
  if (!newer(version, app.getVersion())) return set({ status: 'none' });
  const arm = process.arch === 'arm64';
  const asset = rel.assets.find(a => a.name.endsWith('-mac.zip') && (arm ? a.name.includes('arm64') : !a.name.includes('arm64')));
  if (!asset) return set({ status: 'available', version, note: 'Download the new version from GitHub.', url: rel.html_url });
  const problem = macCanUpdate();
  if (problem) return set({ status: 'available', version, note: problem, url: rel.html_url });
  if (macReady?.version === version) return set({ status: 'ready', version });
  set({ status: 'downloading', version, progress: 0 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inkbook-update-'));
  const zip = path.join(dir, asset.name);
  await download(asset.browser_download_url, zip, p => set({ progress: p }));
  const out = path.join(dir, 'app');
  await run('/usr/bin/ditto', ['-x', '-k', zip, out]);
  const newApp = fs.readdirSync(out).find(f => f.endsWith('.app'));
  if (!newApp) throw new Error('The update file was incomplete.');
  await run('/usr/bin/xattr', ['-cr', path.join(out, newApp)]).catch(() => {});
  macReady = { version, newApp: path.join(out, newApp) };
  set({ status: 'ready', version });
}
function macInstall() {
  if (!macReady) return;
  const old = macBundle();
  const script = `
while kill -0 ${process.pid} 2>/dev/null; do sleep 0.3; done
BAK="${old}.old-$$"
if mv "${old}" "$BAK"; then
  if mv "${macReady.newApp}" "${old}"; then rm -rf "$BAK"; else mv "$BAK" "${old}"; fi
fi
xattr -cr "${old}" 2>/dev/null
open "${old}"`;
  spawn('/bin/sh', ['-c', script], { detached: true, stdio: 'ignore' }).unref();
  app.quit();
}

// ---------- Windows ----------
function winSetup() {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => set({ status: 'checking' }));
  autoUpdater.on('update-not-available', () => set({ status: 'none' }));
  autoUpdater.on('update-available', i => set({ status: 'downloading', version: i.version, progress: 0 }));
  autoUpdater.on('download-progress', p => set({ progress: p.percent / 100 }));
  autoUpdater.on('update-downloaded', i => set({ status: 'ready', version: i.version }));
  autoUpdater.on('error', e => set({ status: 'error', error: String(e.message || e).split('\n')[0] }));
  return autoUpdater;
}

async function check(manual = false) {
  if (!app.isPackaged) return set({ status: 'dev', note: 'Updates only work in the installed app.' });
  if (['checking', 'downloading'].includes(state.status)) return state;
  try {
    if (process.platform === 'darwin') await macCheck(manual);
    else if (process.platform === 'win32') await (winUpdater ??= winSetup()).checkForUpdates();
    else set({ status: 'none' });
  } catch (e) {
    set({ status: 'error', error: String(e.message || e).split('\n')[0] });
  }
  return state;
}

function install() {
  if (state.status !== 'ready') return;
  if (process.platform === 'darwin') macInstall();
  else winUpdater?.quitAndInstall(false, true);
}

function init(ipcMain) {
  ipcMain.handle('update:get', () => state);
  ipcMain.handle('update:check', () => check(true));
  ipcMain.handle('update:install', () => install());
  setTimeout(() => check(), 8000);
  setInterval(() => check(), CHECK_EVERY);
}

module.exports = { init };
