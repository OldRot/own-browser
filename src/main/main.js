'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { app, BrowserWindow, ipcMain, protocol, session, shell, dialog, screen, nativeImage, Menu, clipboard } = require('electron');
const { TabManager } = require('./tab-manager');
const { BrowserHistory, BookmarkStore, DebouncedWriter, JsonStore } = require('./storage');
const { SettingsStore, getHomeUrl, isValidBackground, isValidHomepage, isValidSearchEngine, isValidTabSleepMinutes, isValidTheme } = require('./settings');
const { parseSession } = require('./session-state');
const { PermissionStore, permissionCheckAllows, permissionCheckKeys, permissionKeys, resolvePermissionOrigin } = require('./permissions');
const { normalizeDownloadCapabilities } = require('./download-utils');
const { DownloadRegistry } = require('./download-registry');
const { isAllowedUrl, isSafeExternalProtocol, normalizeInput, sanitizeTitle } = require('./url-utils');
const { optionalUrl, requireId, requireOrigin, requirePermission, requireString } = require('./ipc-validation');
const { buildErrorPage, isAllowedShellUrl, resolveRendererAsset } = require('./app-protocol');
const { isTrackerRequest, shouldUpgradeToHttps } = require('./privacy');
const { normalizeWindowState } = require('./window-state');
const { chromeHistoryRowsToEntries, parseChromeBookmarks } = require('./browser-import');
const { WorkspaceStore } = require('./workspaces');
const { initAutoUpdates } = require('./updater');

const CONTENT_TOP = 128;
let mainWindow;
let tabs;
let history;
let bookmarks;
let permissions;
let settings;
let sessionStore;
let downloadsStore;
let restoredSession = null;
let sessionWriter = null;
let downloadsWriter = null;
let shellSession = null;
let windowStateStore = null;
let savedWindowState = null;
let workspaces = null;
let workspacesWriter = null;
let quitFlushStarted = false;
const downloadRegistry = new DownloadRegistry();
const transientPermissionAllows = new WeakMap();
// Performans: daha büyük HTTP disk önbelleği + GPU blokajını yoksayma
// (özellikle entegre ekran kartlarında donanım hızlandırmayı açık tutar).
app.commandLine.appendSwitch('disk-cache-size', '268435456');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
// Kritik olmayan asenkron hatalar uygulamayı düşürmesin; kayıt altına alınsın.
process.on('uncaughtException', (error) => {
  console.error('[main] yakalanmamış hata:', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('[main] işlenmemiş promise reddi:', reason);
});
const hasSingleInstanceLock = app.requestSingleInstanceLock();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false
    }
  },
  {
    scheme: 'own-error',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true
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

function getSessionWriter() {
  if (!sessionWriter) {
    sessionWriter = new DebouncedWriter(
      async (data) => { if (sessionStore) await sessionStore.write(data); },
      250,
      (error) => console.error('[storage] oturum kaydedilemedi:', error)
    );
  }
  return sessionWriter;
}

function getDownloadsWriter() {
  if (!downloadsWriter) {
    downloadsWriter = new DebouncedWriter(
      async () => {
        if (downloadsStore) await downloadsStore.write({ items: downloadRegistry.listHistory() });
      },
      1000,
      (error) => console.error('[storage] indirme geçmişi kaydedilemedi:', error)
    );
  }
  return downloadsWriter;
}

function getWorkspacesWriter() {
  if (!workspacesWriter) {
    workspacesWriter = new DebouncedWriter(
      async (value) => {
        if (value?.id) await workspaces.setTabs(value.id, value.snapshot);
      },
      250,
      (error) => console.error('[storage] çalışma alanları kaydedilemedi:', error)
    );
  }
  return workspacesWriter;
}

function persistSession(data) {
  getSessionWriter().schedule(data);
  const activeId = workspaces?.getActive()?.id;
  if (activeId) getWorkspacesWriter().schedule({ id: activeId, snapshot: data });
}

function broadcastWorkspaces() {
  if (!workspaces) return;
  sendToRenderer('browser:event', { type: 'workspaces:updated', ...workspaces.snapshotList() });
}

function persistDownloads() {
  return getDownloadsWriter().flush();
}

function schedulePersistDownloads(terminal = false) {
  if (!downloadsStore) return;
  getDownloadsWriter().schedule(null);
  if (terminal) {
    persistDownloads().catch((error) => console.error('[storage] indirme geçmişi kaydedilemedi:', error));
  }
}

function saveWindowState() {
  if (!windowStateStore || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    const maximized = mainWindow.isMaximized();
    const bounds = maximized ? mainWindow.getNormalBounds() : mainWindow.getBounds();
    windowStateStore.write({ ...bounds, maximized }).catch(() => {});
  } catch (error) {
    console.error('[storage] pencere durumu kaydedilemedi:', error);
  }
}

async function flushPendingPersists() {
  saveWindowState();
  try {
    tabs?.persistSession?.();
  } catch (error) {
    console.error('[storage] kapanışta oturum durumu alınamadı:', error);
  }
  const pending = [];
  if (sessionWriter) pending.push(sessionWriter.flush());
  if (downloadsWriter) {
    downloadsWriter.schedule(null);
    pending.push(downloadsWriter.flush());
  }
  if (workspacesWriter) pending.push(workspacesWriter.flush());
  for (const store of [sessionStore, downloadsStore, windowStateStore, workspaces?.store, history?.store, bookmarks?.store, settings?.store, permissions?.store]) {
    if (store?.flush) pending.push(store.flush());
  }
  const results = await Promise.allSettled(pending);
  for (const result of results) {
    if (result.status === 'rejected') console.error('[storage] kapanışta kayıt flush edilemedi:', result.reason);
  }
}

app.on('before-quit', (event) => {
  if (quitFlushStarted) return;
  quitFlushStarted = true;
  event.preventDefault();
  flushPendingPersists()
    .catch((error) => console.error('[storage] kapanışta kayıtlar flush edilemedi:', error))
    .finally(() => app.quit());
});

function sendToRenderer(channel, payload) {
  const win = mainWindow;
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return false;
  win.webContents.send(channel, payload);
  return true;
}

async function showMessageBox(options) {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return null;
  try {
    return await dialog.showMessageBox(win, options);
  } catch (error) {
    console.error('[dialog] mesaj kutusu gösterilemedi:', error);
    return null;
  }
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

// Pause/resume/cancel sonrası kaydı anında tazeler ve kalıcı yazar; aksi hâlde
// 1 sn'lik debounce ile 'updated' olayı arasındaki kapanışta eski durum geri yüklenir.
function refreshDownloadAfterAction(id, state = 'progressing') {
  const item = downloadRegistry.getItem(id);
  if (!item) return false;
  const record = downloadRecord(id, item, state);
  if (state === 'cancelled') downloadRegistry.finish(id, record);
  else downloadRegistry.update(id, record);
  schedulePersistDownloads(true);
  sendToRenderer('browser:download', record);
  return true;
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
    '.js': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg'
  };
  // 'app' handler'ı yalnızca shell session'ında kayıtlıdır: web içerikli
  // sekmeler (defaultSession) bu protokole hiç erişemez (fetch dahil).
  shellSession.protocol.handle('app', async (request) => {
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
  session.defaultSession.protocol.handle('own-error', async (request) => {
    const url = new URL(request.url);
    if (url.hostname === 'asset' && url.pathname === '/logo.png') {
      try {
        const data = await fs.readFile(path.join(rendererRoot, 'assets', 'logo.png'));
        return new Response(data, { status: 200, headers: { 'Content-Type': 'image/png' } });
      } catch {
        return new Response('Not found', { status: 404 });
      }
    }
    const target = url.searchParams.get('target') || '';
    const description = url.searchParams.get('description') || 'Sayfa yüklenemedi';
    const code = url.searchParams.get('code') || '';
    return new Response(buildErrorPage(target, description, code), {
      status: 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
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

    const result = await showMessageBox({
      type: 'question',
      title: 'Site izni isteniyor',
      message: `${keys.map(permissionLabel).join(' ve ')} izni verilsin mi?`,
      detail: origin,
      buttons: ['İzin ver', 'Her zaman izin ver', 'Engelle'],
      defaultId: 2,
      cancelId: 2,
      noLink: true
    });
    if (!result) return callback(false);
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
    sendToRenderer('browser:permissions', items);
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
    let lastIpcSentAt = 0;
    const sendDownload = (state, terminal = false) => {
      const record = downloadRecord(id, item, state);
      if (terminal) downloadRegistry.finish(id, record);
      else downloadRegistry.update(id, record);
      schedulePersistDownloads(terminal);
      // İlerleme olayları saniyede çok kez gelebilir; IPC'yi 100ms ile sınırla.
      const now = Date.now();
      if (!terminal && now - lastIpcSentAt < 100) return;
      lastIpcSentAt = now;
      mainWindow?.webContents.send('browser:download', record);
    };
    item.on('updated', (_event, state) => sendDownload(state));
    item.on('done', (_event, state) => sendDownload(state, true));
    sendDownload('progressing');
  });
  // HTTP durum hataları (404/500 …) ana frame'deyse hata sayfasına yönlendirilir.
  // Headers aşamasında işaretlemek, did-navigate'ten önce geçmiş yazımını engeller.
  // Gizlilik: izleyici isteklerini engelle; HTTPS-only açıksa ana frame http navigasyonlarını yükselt.
  contents.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    const current = settings?.getSync();
    if (current?.trackerBlocking && isTrackerRequest(details.url, details.resourceType)) {
      return callback({ cancel: true });
    }
    if (current?.httpsOnly && shouldUpgradeToHttps(details.url, details.resourceType)) {
      return callback({ redirectURL: details.url.replace(/^http:/i, 'https:') });
    }
    return callback({});
  });
  contents.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
    if (details.resourceType === 'mainFrame' && details.statusCode >= 400) {
      const webContentsId = details.webContents?.id ?? details.webContentsId;
      if (webContentsId) tabs?.markPendingHttpError(webContentsId, details.url, details.statusCode);
    }
    callback({});
  });
  contents.webRequest.onCompleted({ urls: ['http://*/*', 'https://*/*'] }, (details) => {
    if (details.resourceType !== 'mainFrame' || details.statusCode < 400) return;
    const webContentsId = details.webContents?.id ?? details.webContentsId;
    if (!webContentsId) return;
    tabs?.handleHttpError(webContentsId, details.url, details.statusCode);
  });
}

async function captureTab(tab) {
  if (!tab || tab.view.webContents.isDestroyed()) return null;
  const image = await tab.view.webContents.capturePage();
  const smokePath = process.env.OWN_BROWSER_SMOKE_TEST === '1' ? process.env.OWN_BROWSER_CAPTURE_PATH : null;
  if (smokePath) {
    await fs.writeFile(smokePath, image.toPNG());
    return smokePath;
  }
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: 'own-browser-screenshot.png',
    filters: [{ name: 'PNG görüntüsü', extensions: ['png'] }]
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, image.toPNG());
  return result.filePath;
}

function showPageContextMenu(params, tab) {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  const nav = wc.navigationHistory;
  const items = [
    { label: 'Geri', enabled: nav.canGoBack(), click: () => nav.goBack() },
    { label: 'İleri', enabled: nav.canGoForward(), click: () => nav.goForward() },
    { label: 'Yenile', click: () => tabs.reload(tab.id) }
  ];
  const linkURL = typeof params.linkURL === 'string' ? params.linkURL : '';
  if (linkURL && isAllowedUrl(linkURL)) {
    items.push(
      { type: 'separator' },
      { label: 'Bağlantıyı yeni sekmede aç', click: () => tabs.create({ url: linkURL }) }
    );
  }
  if (linkURL) {
    items.push({ label: 'Bağlantıyı kopyala', click: () => clipboard.writeText(linkURL) });
  }
  if (params.mediaType === 'image' && params.srcURL) {
    items.push(
      { type: 'separator' },
      { label: 'Görseli kaydet', click: () => wc.downloadURL(params.srcURL) }
    );
    if (isAllowedUrl(params.srcURL)) {
      items.push({ label: 'Görseli yeni sekmede aç', click: () => tabs.create({ url: params.srcURL }) });
    }
  }
  if (params.selectionText) {
    items.push({ type: 'separator' }, { role: 'copy', label: 'Kopyala' });
  }
  if (params.isEditable) {
    const flags = params.editFlags || {};
    items.push(
      { type: 'separator' },
      { role: 'cut', label: 'Kes', enabled: flags.canCut === true },
      { role: 'copy', label: 'Kopyala', enabled: flags.canCopy === true },
      { role: 'paste', label: 'Yapıştır', enabled: flags.canPaste === true },
      { role: 'selectAll', label: 'Tümünü seç' }
    );
  }
  items.push(
    { type: 'separator' },
    { label: tab.muted ? 'Sesi aç' : 'Sessize al', click: () => tabs.setMuted(tab.id) },
    {
      label: 'Ekran görüntüsü al',
      click: () => {
        captureTab(tab)
          .then((saved) => sendToRenderer('browser:event', {
            type: 'toast',
            message: saved ? 'Ekran görüntüsü kaydedildi' : 'Ekran görüntüsü iptal edildi'
          }))
          .catch(() => {});
      }
    }
  );
  Menu.buildFromTemplate(items).popup({ window: win, x: params.x, y: params.y });
}

async function importBrowserData() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const profiles = [
    { name: 'Chrome', dir: path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default') },
    { name: 'Edge', dir: path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default') }
  ];
  let bookmarksAdded = 0;
  let historyAdded = 0;
  const sources = [];
  for (const profile of profiles) {
    try {
      const raw = await fs.readFile(path.join(profile.dir, 'Bookmarks'), 'utf8');
      const parsed = parseChromeBookmarks(JSON.parse(raw));
      if (parsed.length) {
        const result = await bookmarks.importBookmarks(parsed);
        bookmarksAdded += result.added;
        if (!sources.includes(profile.name)) sources.push(profile.name);
        sendToRenderer('browser:event', { type: 'bookmarks:updated', items: result.items });
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(`[import] ${profile.name} yer işaretleri okunamadı:`, error.message);
    }
    try {
      const historyPath = path.join(profile.dir, 'History');
      await fs.access(historyPath);
      const { DatabaseSync } = require('node:sqlite');
      const tmpCopy = path.join(os.tmpdir(), `own-browser-import-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.sqlite`);
      await fs.copyFile(historyPath, tmpCopy);
      try {
        const db = new DatabaseSync(tmpCopy, { readOnly: true });
        let rows = [];
        try {
          const stmt = db.prepare('SELECT url, title, last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT 1000');
          // Chrome zaman damgaları JS safe-integer sınırının üstündedir.
          if (typeof stmt.setReadBigInts === 'function') stmt.setReadBigInts(true);
          rows = stmt.all();
        } finally {
          db.close();
        }
        if (rows.length) {
          const result = await history.importEntries(chromeHistoryRowsToEntries(rows));
          historyAdded += result.added;
          if (!sources.includes(profile.name)) sources.push(profile.name);
          sendToRenderer('browser:history', result.entries);
        }
      } finally {
        await fs.rm(tmpCopy, { force: true }).catch(() => {});
      }
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(`[import] ${profile.name} geçmişi okunamadı:`, error.message);
    }
  }
  return { bookmarksAdded, historyAdded, sources };
}

function createWindow() {
  // Pencereyi ekran calisma alanina sigdir: 1440 DIP, olcekli (orn. %125)
  // veya kucuk ekranlarda sag kenardan tasip arac cubugu dugmelerini
  // ekran disina itiyordu (tiklanamazlik raporunun kok nedeni).
  const workArea = screen.getPrimaryDisplay().workArea;
  const initial = normalizeWindowState(savedWindowState, workArea);
  const width = initial?.width ?? Math.min(1440, workArea.width);
  const height = initial?.height ?? Math.min(900, workArea.height);
  // Geliştirme çalıştırmalarında görev çubuğu/Alt+Tab ikonu electron.exe
  // varsayılanı (atom) yerine kendi logomuz olsun; paketli sürümde exe
  // ikonu (icon.ico) zaten logodan üretiliyor.
  const appIcon = nativeImage.createFromPath(path.join(__dirname, '..', 'renderer', 'assets', 'logo.png'));
  mainWindow = new BrowserWindow({
    width,
    height,
    ...(initial?.x !== undefined ? { x: initial.x, y: initial.y } : {}),
    icon: appIcon.isEmpty() ? undefined : appIcon,
    minWidth: Math.min(900, width),
    minHeight: Math.min(600, height),
    frame: false,
    backgroundColor: '#0a0a0a',
    show: false,
    webPreferences: {
      session: shellSession,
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
    },
    getSearchTemplate: () => settings?.getSearchTemplateSync(),
    getTabSleepMinutes: () => settings?.getSync().tabSleepMinutes || 0,
    getMemorySaver: () => settings?.getSync().memorySaver === true,
    getSystemMemory: () => ({ free: os.freemem(), total: os.totalmem() }),
    onSessionChange: (data) => persistSession(data),
    onShortcut: (shortcut, tabId) => {
      mainWindow?.webContents.send('browser:event', { type: 'shortcut', shortcut, tabId });
    },
    onPageContextMenu: (params, tab) => showPageContextMenu(params, tab)
  });
  if (initial?.maximized) mainWindow.maximize();
  mainWindow.on('close', () => saveWindowState());
  mainWindow.loadURL('app://renderer/index.html');
  const windowForReady = mainWindow;
  windowForReady.once('ready-to-show', () => {
    if (!windowForReady.isDestroyed()) windowForReady.show();
  });
  mainWindow.webContents.on('will-navigate', (event) => {
    if (!isAllowedShellUrl(event.url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.on('resize', () => tabs.layout());
  const shellCrashTimes = [];
  mainWindow.webContents.on('did-finish-load', () => { shellCrashTimes.length = 0; });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const now = Date.now();
    while (shellCrashTimes.length && now - shellCrashTimes[0] > 60000) shellCrashTimes.shift();
    shellCrashTimes.push(now);
    if (shellCrashTimes.length > 3) {
      console.error('[shell] 60 saniyede 3ten fazla çökme; otomatik yeniden yükleme durduruldu');
      return;
    }
    const window = mainWindow;
    setTimeout(() => {
      if (window && !window.isDestroyed()) window.webContents.reload();
    }, 500);
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  if (restoredSession?.tabs?.length) {
    const created = restoredSession.tabs.map((entry) => tabs.create({
      url: entry.url,
      zoomLevel: entry.zoomLevel,
      pinned: entry.pinned === true,
      active: false,
      title: entry.title
    }));
    const activeTab = created[restoredSession.activeIndex] || created[0];
    if (activeTab) tabs.activate(activeTab.id);
  } else {
    tabs.create({ url: 'https://www.google.com' });
  }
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
    downloads: downloadRegistry.listHistory(),
    settings: settings?.snapshot() ?? null,
    ...(workspaces ? workspaces.snapshotList() : { workspaces: [], activeWorkspaceId: null })
  };
});

ipcMain.handle('browser:action', async (event, action, payload = {}) => {
  if (!isTrustedSender(event)) throw new Error('Yetkisiz IPC isteği');
  requirePayloadObject(payload);
  switch (action) {
    case 'new-tab': return tabs.create({ url: optionalUrl(payload.url) ?? 'about:blank', active: true });
    case 'reopen-closed-tab': return tabs.reopenClosedTab();
    case 'find-in-page': {
      if (typeof payload.text !== 'string' || payload.text.length > 512) throw new Error('Geçersiz arama metni');
      return tabs.findInPage(requireId(payload.id), payload.text, {
        forward: payload.forward !== false,
        findNext: Boolean(payload.findNext),
        matchCase: Boolean(payload.matchCase)
      });
    }
    case 'stop-find-in-page': return tabs.stopFindInPage(requireId(payload.id));
    case 'zoom-in': return tabs.zoomBy(requireId(payload.id), 'in');
    case 'zoom-out': return tabs.zoomBy(requireId(payload.id), 'out');
    case 'zoom-reset': return tabs.zoomBy(requireId(payload.id), 'reset');
    case 'set-panel-open': return tabs.setPanelOpen(payload.open === true);
    case 'toggle-pin-tab': return tabs.togglePin(requireId(payload.id));
    case 'duplicate-tab': return tabs.duplicate(requireId(payload.id));
    case 'close-other-tabs': return tabs.closeOthers(requireId(payload.id));
    case 'close-tabs-to-right': return tabs.closeTabsToRight(requireId(payload.id));
    case 'set-tab-muted': return tabs.setMuted(requireId(payload.id), payload.muted);
    case 'sleep-tab': return tabs.sleepTab(requireId(payload.id));
    case 'set-split-partner': return tabs.setSplitPartner(payload.id == null ? null : requireId(payload.id));
    case 'set-tabs-hidden': return tabs.setTabsSuppressed(payload.hidden === true);
    case 'switch-workspace': {
      const targetId = requireId(payload.id);
      const current = workspaces.getActive();
      if (current && current.id !== targetId) {
        await workspaces.setTabs(current.id, tabs.snapshotTabs());
      }
      const target = workspaces.getById(targetId);
      if (!target) return workspaces.snapshotList();
      await workspaces.setActive(targetId);
      tabs.loadSnapshot(target);
      broadcastWorkspaces();
      return workspaces.snapshotList();
    }
    case 'create-workspace': {
      const created = await workspaces.create(requireString(payload.name, 'Çalışma alanı adı', 24));
      broadcastWorkspaces();
      return { ...workspaces.snapshotList(), createdId: created?.id ?? null };
    }
    case 'rename-workspace': {
      const result = await workspaces.rename(requireId(payload.id), requireString(payload.name, 'Çalışma alanı adı', 24));
      broadcastWorkspaces();
      return result;
    }
    case 'delete-workspace': {
      const targetId = requireId(payload.id);
      const wasActive = workspaces.getActive()?.id === targetId;
      const result = await workspaces.remove(targetId);
      if (wasActive) {
        const next = workspaces.getActive();
        if (next) tabs.loadSnapshot(next);
      }
      broadcastWorkspaces();
      return result;
    }
    case 'set-left-inset': return tabs.setLeftInset(payload.width);
    case 'import-browser-data': return importBrowserData();
    case 'go-home': return tabs.navigate(requireId(payload.id), getHomeUrl(settings.getSync().homepage));
    case 'capture-page': {
      const tab = tabs.get(requireId(payload.id));
      if (!tab) return null;
      return captureTab(tab);
    }
    case 'clear-browsing-data': {
      if (payload.confirm !== true) throw new Error('Temizlik açık onayı gerektirir');
      const webSession = session.defaultSession;
      await webSession.clearStorageData({
        storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers', 'shadercache']
      });
      await webSession.clearCache();
      await webSession.cookies.flushStore();
      return true;
    }
    case 'get-settings': return settings.snapshot();
    case 'update-settings': {
      const patch = {};
      if (payload.searchEngine !== undefined) {
        if (!isValidSearchEngine(payload.searchEngine)) throw new Error('Geçersiz arama motoru');
        patch.searchEngine = payload.searchEngine;
      }
      if (payload.theme !== undefined) {
        if (!isValidTheme(payload.theme)) throw new Error('Geçersiz tema');
        patch.theme = payload.theme;
      }
      if (payload.homepage !== undefined) {
        if (!isValidHomepage(payload.homepage)) throw new Error('Geçersiz ana sayfa');
        patch.homepage = payload.homepage;
      }
      if (payload.trackerBlocking !== undefined) {
        if (typeof payload.trackerBlocking !== 'boolean') throw new Error('Geçersiz izleyici ayarı');
        patch.trackerBlocking = payload.trackerBlocking;
      }
      if (payload.httpsOnly !== undefined) {
        if (typeof payload.httpsOnly !== 'boolean') throw new Error('Geçersiz HTTPS-only ayarı');
        patch.httpsOnly = payload.httpsOnly;
      }
      if (payload.tabSleepMinutes !== undefined) {
        if (!isValidTabSleepMinutes(payload.tabSleepMinutes)) throw new Error('Geçersiz uyutma süresi');
        patch.tabSleepMinutes = payload.tabSleepMinutes;
      }
      if (payload.verticalTabs !== undefined) {
        if (typeof payload.verticalTabs !== 'boolean') throw new Error('Geçersiz sekme konumu ayarı');
        patch.verticalTabs = payload.verticalTabs;
      }
      if (payload.customShortcuts !== undefined) {
        if (!Array.isArray(payload.customShortcuts)) throw new Error('Geçersiz kısayol listesi');
        patch.customShortcuts = payload.customShortcuts;
      }
      if (payload.background !== undefined) {
        if (!isValidBackground(payload.background)) throw new Error('Geçersiz arka plan');
        patch.background = payload.background;
      }
      if (payload.animatedBackground !== undefined) {
        if (typeof payload.animatedBackground !== 'boolean') throw new Error('Geçersiz animasyon ayarı');
        patch.animatedBackground = payload.animatedBackground;
      }
      if (payload.memorySaver !== undefined) {
        if (typeof payload.memorySaver !== 'boolean') throw new Error('Geçersiz bellek tasarrufu ayarı');
        patch.memorySaver = payload.memorySaver;
      }
      const result = await settings.update(patch);
      mainWindow?.webContents.send('browser:event', { type: 'settings:updated', settings: result });
      return result;
    }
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
      return tabs.reload(requireId(payload.id));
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
      refreshDownloadAfterAction(payload.id);
      return true;
    }
    case 'resume-download': {
      const item = downloadRegistry.getItem(requireId(payload.id));
      if (!item || !item.canResume()) return false;
      item.resume();
      refreshDownloadAfterAction(payload.id);
      return true;
    }
    case 'cancel-download': {
      const item = downloadRegistry.getItem(requireId(payload.id));
      if (!item) return false;
      item.cancel();
      refreshDownloadAfterAction(payload.id, 'cancelled');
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
    case 'window-maximize': {
      if (!mainWindow || mainWindow.isDestroyed()) return true;
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
      return true;
    }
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
  settings = new SettingsStore(path.join(dataDirectory, 'settings.json'));
  sessionStore = new JsonStore(path.join(dataDirectory, 'session.json'), {});
  windowStateStore = new JsonStore(path.join(dataDirectory, 'window-state.json'), {});
  downloadsStore = new JsonStore(path.join(dataDirectory, 'downloads.json'), { items: [] });
  workspaces = new WorkspaceStore(path.join(dataDirectory, 'workspaces.json'));
  // Bağımsız dosyalar paralel yüklenir; pencere daha erken görünür.
  const [savedDownloads] = await Promise.all([
    downloadsStore.read(),
    permissions.load(),
    settings.load(),
    sessionStore.read().then((data) => { restoredSession = parseSession(data); }),
    windowStateStore.read().then((data) => {
      savedWindowState = normalizeWindowState(data, screen.getAllDisplays().map((d) => d.workArea));
    }),
    workspaces.load()
  ]);
  const activeWorkspace = workspaces.getActive();
  if (activeWorkspace?.tabs?.length) {
    const parsedWorkspace = parseSession({ version: 1, tabs: activeWorkspace.tabs, activeIndex: activeWorkspace.activeIndex });
    if (parsedWorkspace) restoredSession = parsedWorkspace;
  } else if (activeWorkspace && restoredSession?.tabs?.length) {
    await workspaces.setTabs(activeWorkspace.id, restoredSession);
  }
  downloadRegistry.restore(Array.isArray(savedDownloads.items) ? savedDownloads.items : []);
  shellSession = session.fromPartition('own-browser-shell');
  registerAppProtocol();
  configureSession();
  app.on('certificate-error', async (event, _webContents, url, error, _certificate, callback) => {
    event.preventDefault();
    const result = await showMessageBox({
      type: 'warning',
      title: 'Güvenli olmayan sertifika',
      message: 'Bu sunucunun HTTPS sertifikası doğrulanamadı.',
      detail: `${url}\n${error}\n\nYine de bu sayfayı açmak istiyor musunuz?`,
      buttons: ['Sayfayı aç', 'İptal'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    });
    callback(result?.response === 0);
  });
  createWindow();
  initAutoUpdates({ isPackaged: app.isPackaged });
  // Ekran kaldırılır/çözünürlük değişirse pencereyi görünür alana geri kıstır.
  screen.on('display-metrics-changed', () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized()) return;
    const current = mainWindow.getBounds();
    const normalized = normalizeWindowState(
      { ...current, maximized: false },
      screen.getAllDisplays().map((d) => d.workArea)
    );
    if (!normalized) return;
    if (normalized.x === undefined) {
      mainWindow.setBounds({ width: normalized.width, height: normalized.height });
      mainWindow.center();
    } else if (
      normalized.x !== current.x || normalized.y !== current.y
      || normalized.width !== current.width || normalized.height !== current.height
    ) {
      mainWindow.setBounds(normalized);
    }
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
