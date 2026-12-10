'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, session, shell, dialog } = require('electron');
const { TabManager } = require('./tab-manager');
const { BrowserHistory, BookmarkStore } = require('./storage');
const { isAllowedUrl, normalizeInput, sanitizeTitle } = require('./url-utils');

const CONTENT_TOP = 128;
let mainWindow;
let tabs;
let history;
let bookmarks;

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

  tabs = new TabManager(mainWindow, CONTENT_TOP, (entry) => {
    if (entry.url && entry.url !== 'about:blank') {
      history.add({ url: entry.url, title: sanitizeTitle(entry.title) })
        .then((items) => mainWindow?.webContents.send('browser:history', items))
        .catch((error) => console.error('[history] kaydedilemedi:', error));
    }
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('resize', () => tabs.layout());
  mainWindow.on('closed', () => { mainWindow = null; });

  const contents = session.defaultSession;
  contents.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  contents.setPermissionCheckHandler(() => false);
  contents.on('will-download', (_event, item) => {
    const defaultName = item.getFilename();
    dialog.showSaveDialog(mainWindow, { defaultPath: defaultName }).then(({ canceled, filePath }) => {
      if (!canceled && filePath) item.setSavePath(filePath);
    });
  });
  tabs.create({ url: 'https://www.google.com' });
}

ipcMain.handle('browser:ready', async () => {
  const [bookmarkItems, historyItems] = await Promise.all([bookmarks.list(), history.list()]);
  return { ...tabs.state(), bookmarks: bookmarkItems, history: historyItems };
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
      if (isAllowedUrl(url) && url !== 'about:blank') await shell.openExternal(url);
      return true;
    }
    case 'get-history': return history.list();
    case 'window-minimize': mainWindow?.minimize(); return true;
    case 'window-maximize': mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); return true;
    case 'window-close': mainWindow?.close(); return true;
    default: throw new Error(`Bilinmeyen işlem: ${action}`);
  }
});

app.whenReady().then(() => {
  const dataDirectory = app.getPath('userData');
  history = new BrowserHistory(path.join(dataDirectory, 'history.json'));
  bookmarks = new BookmarkStore(path.join(dataDirectory, 'bookmarks.json'));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
