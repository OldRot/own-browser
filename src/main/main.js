'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, BrowserWindow, ipcMain, protocol, session, shell, dialog } = require('electron');
const { TabManager } = require('./tab-manager');
const { BrowserHistory, BookmarkStore } = require('./storage');
const { PermissionStore, permissionCheckAllows, permissionCheckKeys, permissionKeys, resolvePermissionOrigin } = require('./permissions');
const { normalizeDownloadCapabilities } = require('./download-utils');
const { DownloadRegistry } = require('./download-registry');
const { isAllowedUrl, isSafeExternalProtocol, normalizeInput, sanitizeTitle } = require('./url-utils');
const { optionalUrl, requireId, requireOrigin, requirePermission, requireString } = require('./ipc-validation');
const { isAllowedShellUrl, resolveRendererAsset } = require('./app-protocol');

const CONTENT_TOP = 128;
let mainWindow;
let tabs;
let history;
let bookmarks;
let permissions;
const downloadRegistry = new DownloadRegistry();
const transientPermissionAllows = new WeakMap();
const hasSingleInstanceLock = app.requestSingleInstanceLock();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true
    }
  }
]);

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
}

function downloadRecord(id, item, state) {
  const savePath = item.getSavePath();
  return {
    id,
    filename: savePath ? path.basename(savePath) : item.getFilename(),
    receivedBytes: item.getReceivedBytes(),
    totalBytes: item.getTotalBytes(),
    ...normalizeDownloadCapabilities(state, item.isPaused(), item.canResume())
  };
}

function permissionLabel(permission) {
  const labels = {
    media: 'Kamera/mikrofon',
    'media:video': 'Kamera',
    'media:audio': 'Mikrofon',
    geolocation: 'Konum',
    notifications: 'Bildirim',
    'display-capture': 'Ekran yakalama',
    'clipboard-read': 'Pano okuma',
    'clipboard-sanitized-write': 'Pano yazma',
    fullscreen: 'Tam ekran',
    'pointer-lock': 'Fare kilidi',
    'midi-sysex': 'MIDI cihazları',
    'window-management': 'Pencere yönetimi'
  };
  return labels[permission] ?? permission;
}

function isTrustedSender(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function requirePayloadObject(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Geçersiz işlem verisi');
  return payload;
}

function registerAppProtocol() {
  const rendererRoot = path.join(__dirname, '..', 'renderer');
  const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8'
  };
  protocol.handle('app', async (request) => {
    const fileName = resolveRendererAsset(request.url);
    if (!fileName) {
      return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    const filePath = path.join(rendererRoot, fileName);
    const data = await fs.readFile(filePath);
    return new Response(data, {
      status: 200,
      headers: { 'Content-Type': contentTypes[path.extname(fileName)] }
    });
  });
}

function configureSession() {
  const contents = session.defaultSession;
  contents.setPermissionRequestHandler(async (wc, permission, callback, details) => {
    const origin = resolvePermissionOrigin(permission, details);
    if (!origin) return callback(false);
    const keys = permissionKeys(permission, details?.mediaTypes);
    const decisions = await Promise.all(keys.map((key) => permissions.get(origin, key)));
    if (decisions.includes('block')) return callback(false);
    if (decisions.every((decision) => decision === 'allow')) return callback(true);

    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Site izni isteniyor',
      message: `${keys.map(permissionLabel).join(' ve ')} izni verilsin mi?`,
      detail: origin,
      buttons: ['İzin ver', 'Her zaman izin ver', 'Engelle'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    });
    const granted = result.response === 0 || result.response === 1;
    if (result.response === 0) {
      const tabAllows = transientPermissionAllows.get(wc) || new Set();
      for (const key of keys) tabAllows.add(`${origin}|${key}`);
      transientPermissionAllows.set(wc, tabAllows);
    }
    if (result.response === 1) {
      for (const key of keys) await permissions.set(origin, key, 'allow');
    }
    if (result.response === 2) {
      for (const key of keys) await permissions.set(origin, key, 'block');
    }
    callback(granted);
    const items = await permissions.list();
    mainWindow?.webContents.send('browser:permissions', items);
  });
  contents.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
    if (!requestingOrigin) return false;
    const origin = resolvePermissionOrigin(permission, details, requestingOrigin);
    if (!origin) return false;
    const keys = permissionCheckKeys(permission, details?.mediaType);
    const tabAllows = transientPermissionAllows.get(wc);
    const transientDecisions = keys.map((key) => tabAllows?.has(`${origin}|${key}`) ? 'allow' : null);
    const decisions = keys.map((key) => permissions.getSync(origin, key));
    return permissionCheckAllows(permission, decisions, details?.mediaType, transientDecisions);
  });
  contents.on('will-download', (_event, item) => {
    const id = crypto.randomUUID();
    downloadRegistry.track(id, item);
    const smokeDownloadDirectory = process.env.OWN_BROWSER_SMOKE_TEST === '1'
      ? process.env.OWN_BROWSER_SMOKE_DOWNLOAD_PATH
      : null;
    if (smokeDownloadDirectory) {
      item.setSavePath(path.join(smokeDownloadDirectory, item.getFilename()));
    } else {
      item.setSaveDialogOptions({ defaultPath: item.getFilename() });
    }
    const sendDownload = (state, terminal = false) => {
      const record = downloadRecord(id, item, state);
      if (terminal) downloadRegistry.finish(id, record);
      else downloadRegistry.update(id, record);
      mainWindow?.webContents.send('browser:download', record);
    };
    item.on('updated', (_event, state) => sendDownload(state));
    item.on('done', (_event, state) => sendDownload(state, true));
    sendDownload('progressing');
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#141311',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });

  tabs = new TabManager(mainWindow, CONTENT_TOP, {
    onNavigate: async (url, title) => {
      if (!url || url === 'about:blank') return;
      const items = await history.add({ url, title: sanitizeTitle(title) });
      mainWindow?.webContents.send('browser:history', items);
    },
    onTitle: async (url, title) => {
      if (!url || url === 'about:blank') return;
      const items = await history.updateTitle(url, sanitizeTitle(title));
      mainWindow?.webContents.send('browser:history', items);
    },
    onExternalProtocol: async (url) => {
      if (!isSafeExternalProtocol(url)) return;
      try {
        await shell.openExternal(url);
      } catch (error) {
        console.error('[protocol] dış uygulama açılamadı:', error);
      }
    }
  });
  mainWindow.loadURL('app://renderer/index.html');
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('will-navigate', (event) => {
    if (!isAllowedShellUrl(event.url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.on('resize', () => tabs.layout());
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const window = mainWindow;
    setTimeout(() => {
      if (window && !window.isDestroyed()) window.webContents.reload();
    }, 500);
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  tabs.create({ url: 'https://www.google.com' });
}

ipcMain.handle('browser:ready', async (event) => {
  if (!isTrustedSender(event)) throw new Error('Yetkisiz IPC isteği');
  const [bookmarkItems, historyItems, permissionItems] = await Promise.all([
    bookmarks.list(),
    history.list(),
    permissions.list()
  ]);
  return {
    ...tabs.state(),
    bookmarks: bookmarkItems,
    history: historyItems,
    permissions: permissionItems,
    downloads: downloadRegistry.listHistory()
  };
});

ipcMain.handle('browser:action', async (event, action, payload = {}) => {
  if (!isTrustedSender(event)) throw new Error('Yetkisiz IPC isteği');
  requirePayloadObject(payload);
  switch (action) {
    case 'new-tab': return tabs.create({ url: optionalUrl(payload.url) ?? 'about:blank', active: true });
    case 'close-tab': return tabs.close(requireId(payload.id));
    case 'activate-tab': return tabs.activate(requireId(payload.id));
    case 'navigate': return tabs.navigate(requireId(payload.id), requireString(payload.url, 'URL'));
    case 'go-back': {
      const wc = tabs.get(requireId(payload.id))?.view.webContents;
      if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      return true;
    }
    case 'go-forward': {
      const wc = tabs.get(requireId(payload.id))?.view.webContents;
      if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      return true;
    }
    case 'reload': {
      const wc = tabs.get(requireId(payload.id))?.view.webContents;
      wc?.reload();
      return true;
    }
    case 'stop': {
      const wc = tabs.get(requireId(payload.id))?.view.webContents;
      wc?.stop();
      return true;
    }
    case 'toggle-bookmark': {
      const tab = tabs.get(requireId(payload.id));
      if (!tab) return { items: await bookmarks.list(), added: false };
      return bookmarks.toggle({ url: tab.url, title: sanitizeTitle(tab.title) });
    }
    case 'remove-bookmark': {
      const items = await bookmarks.remove(requireId(payload.id));
      return { items, added: false };
    }
    case 'clear-history': return history.clear();
    case 'open-external': {
      const url = normalizeInput(requireString(payload.url, 'URL'));
      if (isAllowedUrl(url) && url !== 'about:blank') {
        try {
          await shell.openExternal(url);
        } catch (error) {
          console.error('[protocol] dış bağlantı açılamadı:', error);
        }
      }
      return true;
    }
    case 'get-history': return history.list();
    case 'list-permissions': return permissions.list();
    case 'remove-permission': {
      await permissions.remove(requireOrigin(payload.origin), requirePermission(payload.permission));
      return permissions.list();
    }
    case 'pause-download': {
      const item = downloadRegistry.getItem(requireId(payload.id));
      if (!item || item.isPaused()) return false;
      item.pause();
      return true;
    }
    case 'resume-download': {
      const item = downloadRegistry.getItem(requireId(payload.id));
      if (!item || !item.canResume()) return false;
      item.resume();
      return true;
    }
    case 'cancel-download': {
      const item = downloadRegistry.getItem(requireId(payload.id));
      if (!item) return false;
      item.cancel();
      return true;
    }
    case 'smoke-crash-tab': {
      if (process.env.OWN_BROWSER_SMOKE_TEST !== '1') throw new Error('Bu işlem yalnızca smoke testinde kullanılabilir');
      const wc = tabs.get(requireId(payload.id))?.view.webContents;
      if (!wc) return false;
      wc.forcefullyCrashRenderer();
      return true;
    }
    case 'smoke-crash-shell': {
      if (process.env.OWN_BROWSER_SMOKE_TEST !== '1') throw new Error('Bu işlem yalnızca smoke testinde kullanılabilir');
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.forcefullyCrashRenderer();
      }, 100);
      return true;
    }
    case 'window-minimize': mainWindow?.minimize(); return true;
    case 'window-maximize': mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); return true;
    case 'window-close': mainWindow?.close(); return true;
    default: throw new Error(`Bilinmeyen işlem: ${action}`);
  }
});

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  const dataDirectory = app.getPath('userData');
  history = new BrowserHistory(path.join(dataDirectory, 'history.json'));
  bookmarks = new BookmarkStore(path.join(dataDirectory, 'bookmarks.json'));
  permissions = new PermissionStore(path.join(dataDirectory, 'permissions.json'));
  await permissions.load();
  registerAppProtocol();
  configureSession();
  app.on('certificate-error', async (event, _webContents, url, error, _certificate, callback) => {
    event.preventDefault();
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Güvenli olmayan sertifika',
      message: 'Bu sunucunun HTTPS sertifikası doğrulanamadı.',
      detail: `${url}\n${error}\n\nYine de bu sayfayı açmak istiyor musunuz?`,
      buttons: ['Sayfayı aç', 'İptal'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    });
    callback(result.response === 0);
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
