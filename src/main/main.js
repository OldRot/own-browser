'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { app, BrowserWindow, ipcMain, session, shell, dialog } = require('electron');
const { TabManager } = require('./tab-manager');
const { BrowserHistory, BookmarkStore } = require('./storage');
const { PermissionStore, permissionKey } = require('./permissions');
const { normalizeDownloadState } = require('./download-utils');
const { isAllowedUrl, isSafeExternalProtocol, normalizeInput, sanitizeTitle } = require('./url-utils');

const CONTENT_TOP = 128;
let mainWindow;
let tabs;
let history;
let bookmarks;
let permissions;
const downloads = new Map();

function permissionOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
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
    'fullscreen': 'Tam ekran',
    'pointer-lock': 'Fare kilidi',
    'midi-sysex': 'MIDI cihazları',
    'window-management': 'Pencere yönetimi'
  };
  return labels[permission] ?? permission;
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
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('resize', () => tabs.layout());
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    setTimeout(() => {
      if (!mainWindow.isDestroyed()) mainWindow.webContents.reload();
    }, 500);
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  const contents = session.defaultSession;
  contents.setPermissionRequestHandler(async (_wc, permission, callback, details) => {
    const origin = permissionOrigin(details?.requestingUrl || details?.securityOrigin);
    if (!origin) return callback(false);
    const key = permissionKey(permission, details?.mediaType);
    const decision = await permissions.get(origin, key);
    if (decision === 'allow') return callback(true);
    if (decision === 'block') return callback(false);

    const result = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Site izni isteniyor',
      message: `${permissionLabel(key)} izni verilsin mi?`,
      detail: origin,
      buttons: ['İzin ver', 'Her zaman izin ver', 'Engelle'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    });
    if (result.response === 1) await permissions.set(origin, key, 'allow');
    if (result.response === 2) await permissions.set(origin, key, 'block');
    callback(result.response === 0 || result.response === 1);
    const items = await permissions.list();
    mainWindow?.webContents.send('browser:permissions', items);
  });
  contents.setPermissionCheckHandler((_wc, permission, requestingOrigin, details) => {
    if (!requestingOrigin) return false;
    const origin = permissionOrigin(requestingOrigin);
    const key = permissionKey(permission, details?.mediaType);
    return permissions.getSync(origin, key) === 'allow';
  });
  contents.on('will-download', (_event, item) => {
    const id = crypto.randomUUID();
    downloads.set(id, item);
    item.setSaveDialogOptions({ defaultPath: item.getFilename() });
    const sendDownload = (state) => {
      const savePath = item.getSavePath();
      mainWindow?.webContents.send('browser:download', {
        id,
        filename: savePath ? path.basename(savePath) : item.getFilename(),
        receivedBytes: item.getReceivedBytes(),
        totalBytes: item.getTotalBytes(),
        state: normalizeDownloadState(state, item.isPaused())
      });
    };
    item.on('updated', (_event, state) => sendDownload(state));
    item.on('done', (_event, state) => {
      sendDownload(state);
      downloads.delete(id);
    });
    sendDownload('progressing');
  });
  tabs.create({ url: 'https://www.google.com' });
}

ipcMain.handle('browser:ready', async () => {
  const [bookmarkItems, historyItems, permissionItems] = await Promise.all([
    bookmarks.list(),
    history.list(),
    permissions.list()
  ]);
  return { ...tabs.state(), bookmarks: bookmarkItems, history: historyItems, permissions: permissionItems };
});

ipcMain.handle('browser:action', async (_event, action, payload = {}) => {
  switch (action) {
    case 'new-tab': return tabs.create({ url: payload.url ?? 'about:blank', active: true });
    case 'close-tab': return tabs.close(payload.id);
    case 'activate-tab': return tabs.activate(payload.id);
    case 'navigate': return tabs.navigate(payload.id, payload.url);
    case 'go-back': {
      const wc = tabs.get(payload.id)?.view.webContents;
      if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
      return true;
    }
    case 'go-forward': {
      const wc = tabs.get(payload.id)?.view.webContents;
      if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
      return true;
    }
    case 'reload': {
      const wc = tabs.get(payload.id)?.view.webContents;
      wc?.reload();
      return true;
    }
    case 'stop': {
      const wc = tabs.get(payload.id)?.view.webContents;
      wc?.stop();
      return true;
    }
    case 'toggle-bookmark': {
      const tab = tabs.get(payload.id);
      if (!tab) return { items: await bookmarks.list(), added: false };
      return bookmarks.toggle({ url: tab.url, title: sanitizeTitle(tab.title) });
    }
    case 'remove-bookmark': {
      const items = await bookmarks.list();
      const next = items.filter((item) => item.id !== payload.id);
      await bookmarks.store.write({ items: next });
      return { items: next, added: false };
    }
    case 'clear-history': return history.clear();
    case 'open-external': {
      const url = normalizeInput(payload.url);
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
      await permissions.remove(payload.origin, payload.permission);
      return permissions.list();
    }
    case 'cancel-download': {
      const item = downloads.get(payload.id);
      if (!item) return false;
      item.cancel();
      downloads.delete(payload.id);
      return true;
    }
    case 'window-minimize': mainWindow?.minimize(); return true;
    case 'window-maximize': mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); return true;
    case 'window-close': mainWindow?.close(); return true;
    default: throw new Error(`Bilinmeyen işlem: ${action}`);
  }
});

app.whenReady().then(async () => {
  const dataDirectory = app.getPath('userData');
  history = new BrowserHistory(path.join(dataDirectory, 'history.json'));
  bookmarks = new BookmarkStore(path.join(dataDirectory, 'bookmarks.json'));
  permissions = new PermissionStore(path.join(dataDirectory, 'permissions.json'));
  await permissions.load();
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
