// Courtyard 1944 — minimal Electron shell. The game is served from app:// (this folder): file:// pages cannot fetch() files,
// and the game fetches its sounds and model data (app/assets/, written by tools/build.mjs).
const { app, BrowserWindow, Menu, protocol } = require('electron');
const path = require('path');
const fs = require('fs');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.bin': 'application/octet-stream' };
// the main menu's music starts with the window, before any click or key (browsers wait for one)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

app.whenReady().then(() => {
  protocol.handle('app', async req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(__dirname, rel));
    if (!file.startsWith(__dirname + path.sep)) return new Response('forbidden', { status: 403 });
    try { return new Response(await fs.promises.readFile(file), { headers: { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' } }); }
    catch { return new Response('not found', { status: 404 }); }
  });
  Menu.setApplicationMenu(null);
  const win = new BrowserWindow({
    width: 1280, height: 720, minWidth: 640, minHeight: 360,
    backgroundColor: '#000000', title: 'Courtyard 1944', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
  });
  win.maximize();   // open filling the screen (a 2K display gives a much larger view than the 1280x720 default)
  win.loadURL('app://game/index.html');
  if (process.env.COURTYARD_SMOKE) {
    win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) console.log('RENDERER-ERR', msg); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const r = await win.webContents.executeJavaScript('({title: document.title, canvases: document.querySelectorAll("canvas").length, w: document.getElementById("game").width})');
      console.log('SMOKE', JSON.stringify(r));
      app.quit();
    }, 2500));
  }
});
app.on('window-all-closed', () => app.quit());
