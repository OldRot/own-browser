'use strict';

const crypto = require('node:crypto');
const { WebContentsView } = require('electron');
const { SEARCH_ENGINE, isAllowedUrl, isSafeExternalProtocol, normalizeInput, sanitizeTitle } = require('./url-utils');
const { buildErrorUrl, isAllowedErrorUrl } = require('./app-protocol');
const { planRecovery } = require('./crash-recovery');
const { clampZoomLevel, serializeTabs } = require('./session-state');
const { shortcutForInput } = require('./shortcuts');

class TabManager {
  constructor(window, contentTop, handlers = {}) {
    this.window = window;
    this.contentTop = contentTop;
    this.handlers = handlers;
    this.tabs = new Map();
    this.activeId = null;
    this.closedTabs = [];
    this.panelOpen = false;
    this.splitPartnerId = null;
    this.leftInset = 0;
    this.tabsSuppressed = false;
    if (typeof handlers.getTabSleepMinutes === 'function') {
      this.sleepTimer = setInterval(() => this.checkSleepingTabs(), 30000);
      this.sleepTimer.unref?.();
    }
  }

  searchTemplate() {
    const template = this.handlers.getSearchTemplate?.();
    return typeof template === 'string' && template.startsWith('https://') ? template : SEARCH_ENGINE;
  }

  persistSession() {
    try {
      this.handlers.onSessionChange?.(serializeTabs([...this.tabs.values()], this.activeId));
    } catch (error) {
      console.error('[tabs] oturum durumu kaydedilemedi:', error);
    }
  }

  createView() {
    return new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        safeDialogs: true,
        spellcheck: false,
        // Arka plandaki/örtülü pencerede zamanlayıcı ve render kısıtlaması
        // ağır sayfaların (YouTube vb.) yüklenmesini geciktiriyor.
        backgroundThrottling: false
      }
    });
  }

  create({ url = 'about:blank', active = true, zoomLevel = 0, title = 'Yeni sekme', pinned = false } = {}) {
    const id = crypto.randomUUID();
    const safeUrl = isAllowedUrl(url) ? url : normalizeInput(url, this.searchTemplate());
    const view = this.createView();

    const tab = {
      id,
      view,
      title: sanitizeTitle(title) || 'Yeni sekme',
      url: safeUrl,
      favicon: '',
      loading: true,
      crashed: false,
      recovering: false,
      recoveryScheduled: false,
      viewGeneration: 0,
      recoveryCount: 0,
      consecutiveRecoveries: 0,
      zoomLevel: clampZoomLevel(zoomLevel),
      errorTarget: null,
      errorUrl: null,
      pendingHttpError: null,
      canGoBack: false,
      canGoForward: false,
      pinned: pinned === true,
      muted: false,
      audible: false,
      discarded: false,
      discarding: false,
      lastActiveAt: Date.now()
    };
    this.tabs.set(id, tab);
    this.window.contentView.addChildView(view);
    view.setVisible(active);
    this.bindEvents(tab);
    if (tab.zoomLevel) view.webContents.setZoomLevel(tab.zoomLevel);
    if (tab.muted) view.webContents.setAudioMuted(true);
    view.webContents.loadURL(safeUrl).catch(() => {});
    if (active) this.activate(id);
    this.layout();
    this.persistSession();
    return this.publicTab(tab);
  }

  bindEvents(tab) {
    const send = (type, payload = {}) => {
      if (!this.window.isDestroyed()) this.window.webContents.send('browser:event', { type, tabId: tab.id, ...payload });
    };
    const wc = tab.view.webContents;
    const generation = tab.viewGeneration;
    const isCurrentView = () => tab.viewGeneration === generation && tab.view.webContents === wc;

    wc.on('page-title-updated', (_event, title) => {
      if (!isCurrentView()) return;
      tab.title = sanitizeTitle(title) || 'Yeni sekme';
      const titleUrl = wc.getURL();
      const isPendingError = tab.errorTarget && tab.errorTarget === titleUrl;
      if (!titleUrl.startsWith('own-error://') && !isPendingError) {
        this.handlers.onTitle?.(titleUrl, tab.title);
        this.persistSession();
      }
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate', (_event, url) => {
      if (!isCurrentView()) return;
      if (tab.discarding && url === 'about:blank') {
        // Uyutma navigasyonu: tab.url kayıtlı hedefi korur, geçmişe yazılmaz.
        tab.discarding = false;
        tab.loading = false;
        send('tab:updated', this.publicTab(tab));
        return;
      }
      if (url.startsWith('own-error://')) {
        tab.loading = false;
        tab.errorUrl = tab.errorTarget || url;
        send('tab:updated', this.publicTab(tab));
        return;
      }
      if (tab.pendingHttpError?.url === url) {
        tab.loading = true;
        tab.url = url;
        send('tab:updated', this.publicTab(tab));
        return;
      }
      tab.url = url;
      tab.errorTarget = null;
      tab.errorUrl = null;
      tab.pendingHttpError = null;
      tab.loading = false;
      tab.crashed = false;
      tab.recovering = false;
      tab.lastActiveAt = Date.now();
      this.syncTabVisibility();
      this.handlers.onNavigate?.(url, tab.title);
      send('tab:updated', this.publicTab(tab));
      this.persistSession();
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isCurrentView() || !isMainFrame) return;
      tab.url = url;
      this.syncTabVisibility();
      // SPA rota değişimi başlığı da güncellediyse oturuma eski başlık yazılmasın.
      try {
        const currentTitle = sanitizeTitle(typeof wc.getTitle === 'function' ? wc.getTitle() : '');
        if (currentTitle) tab.title = currentTitle;
      } catch {
        // Başlık senkronu opsiyoneldir; page-title-updated yine günceller.
      }
      send('tab:updated', this.publicTab(tab));
      this.persistSession();
    });
    wc.on('found-in-page', (_event, result) => {
      if (!isCurrentView()) return;
      send('find:updated', {
        requestId: result.requestId,
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches,
        finalUpdate: result.finalUpdate
      });
    });
    wc.on('zoom-changed', (_event, newZoomLevel) => {
      if (!isCurrentView()) return;
      tab.zoomLevel = clampZoomLevel(newZoomLevel);
      send('tab:updated', this.publicTab(tab));
      this.persistSession();
    });
    wc.on('media-started-playing', () => {
      if (!isCurrentView()) return;
      tab.audible = true;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('media-paused', () => {
      if (!isCurrentView()) return;
      tab.audible = false;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('before-input-event', (event, input) => {
      if (!isCurrentView()) return;
      const shortcut = shortcutForInput(input);
      if (!shortcut) return;
      event.preventDefault();
      this.handlers.onShortcut?.(shortcut, tab.id);
    });
    wc.on('context-menu', (_event, params) => {
      if (!isCurrentView()) return;
      this.handlers.onPageContextMenu?.(params, tab);
    });
    wc.on('did-start-loading', () => {
      if (!isCurrentView()) return;
      tab.loading = true;
      tab.crashed = false;
      tab.recovering = false;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-stop-loading', () => {
      if (!isCurrentView()) return;
      tab.loading = false;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isCurrentView() || !isMainFrame || errorCode === -3) return;
      const errorUrl = buildErrorUrl(validatedURL, errorDescription, errorCode);
      if (!errorUrl) {
        tab.loading = false;
        tab.url = validatedURL;
        send('tab:updated', this.publicTab(tab));
        return;
      }
      tab.loading = true;
      tab.url = validatedURL;
      tab.errorTarget = validatedURL;
      tab.errorUrl = validatedURL;
      tab.pendingHttpError = null;
      this.persistSession();
      wc.loadURL(errorUrl).catch(() => {});
    });
    wc.on('did-update-favicon', (_event, icons) => {
      if (!isCurrentView()) return;
      // İlk ikon geçersiz/boyut aşımıysa sonrakiler denenir; hiçbiri uymazsa
      // önceki favicon korunur.
      for (const image of Array.isArray(icons) ? icons : []) {
        if (!image || typeof image.toDataURL !== 'function') continue;
        let dataUrl;
        try {
          dataUrl = image.toDataURL();
        } catch {
          continue;
        }
        if (typeof dataUrl === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(dataUrl) && dataUrl.length <= 64 * 1024) {
          tab.favicon = dataUrl;
          send('tab:updated', this.publicTab(tab));
          break;
        }
      }
    });
    wc.on('did-finish-load', () => {
      if (!isCurrentView()) return;
      tab.loading = false;
      tab.crashed = false;
      tab.recovering = false;
      // Hata sayfasının (own-error://) başarıyla yüklenmesi gerçek hedef
      // kurtuldu sayılmaz; sayaç yalnızca gerçek sayfa yüklemesinde sıfırlanır.
      // Aksi hâlde sürekli hata veren URL + hata sayfası crash döngüsünü sınırsız yapar.
      try {
        if (!String(wc.getURL()).startsWith('own-error://')) tab.consecutiveRecoveries = 0;
      } catch {
        // URL okunamazsa sayaç korunur.
      }
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('render-process-gone', (_event, details) => {
      if (!isCurrentView()) return;
      tab.loading = false;
      tab.crashed = true;
      tab.recovering = details.reason !== 'clean-exit';
      if (details.reason !== 'clean-exit') {
        tab.recoveryCount += 1;
        tab.consecutiveRecoveries += 1;
      }
      const recoveryPlan = planRecovery(tab.consecutiveRecoveries);
      if (details.reason !== 'clean-exit' && !recoveryPlan.shouldRecover) {
        tab.recovering = false;
        console.error(`[tabs] ${tab.id} üst üste çöktü; kurtarma durduruldu (${tab.consecutiveRecoveries} deneme)`);
      }
      send('tab:updated', this.publicTab(tab));
      if (details.reason === 'clean-exit' || tab.recoveryScheduled || !recoveryPlan.shouldRecover) return;
      tab.recoveryScheduled = true;
      setTimeout(() => {
        // Manuel reload/navigate view'u yenilediyse bekleyen kurtarma iptal olur.
        if (!tab.recoveryScheduled || !this.tabs.has(tab.id) || this.window.isDestroyed()) return;
        const recoveryUrl = tab.url || 'about:blank';
        this.replaceView(tab, recoveryUrl);
      }, recoveryPlan.delayMs);
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedUrl(url)) this.create({ url });
      else if (isSafeExternalProtocol(url)) this.handlers.onExternalProtocol?.(url);
      return { action: 'deny' };
    });
    wc.on('will-frame-navigate', (event) => {
      if (isAllowedUrl(event.url) || isAllowedErrorUrl(event.url)) return;
      event.preventDefault();
      if (event.isMainFrame && isSafeExternalProtocol(event.url)) this.handlers.onExternalProtocol?.(event.url);
    });
    wc.on('will-redirect', (event) => {
      if (isAllowedUrl(event.url)) return;
      event.preventDefault();
      if (event.isMainFrame && isSafeExternalProtocol(event.url)) this.handlers.onExternalProtocol?.(event.url);
    });
  }

  // Çökmüş/yok edilmiş view yerine taze view kurar; zoomLevel ve görünürlük
  // korunur. Otomatik kurtarma ile manuel reload/navigate aynı yolu kullanır.
  replaceView(tab, url) {
    const oldView = tab.view;
    const oldWebContents = oldView?.webContents;
    try {
      this.window.contentView.removeChildView(oldView);
    } catch {
      // View zaten çıkarılmış olabilir.
    }
    try {
      if (oldWebContents && !oldWebContents.isDestroyed()) oldWebContents.close();
    } catch {
      // Yok edilmiş webContents'te close senkron hata verebilir.
    }
    const view = this.createView();
    tab.view = view;
    tab.viewGeneration += 1;
    tab.url = url;
    tab.crashed = true;
    tab.recovering = true;
    tab.loading = true;
    tab.canGoBack = false;
    tab.canGoForward = false;
    tab.recoveryScheduled = false;
    this.window.contentView.addChildView(view);
    this.syncTabVisibility();
    this.bindEvents(tab);
    if (tab.zoomLevel) view.webContents.setZoomLevel(tab.zoomLevel);
    if (tab.muted) view.webContents.setAudioMuted(true);
    try {
      const result = view.webContents.loadURL(url);
      if (result?.catch) result.catch(() => {});
    } catch {
      // Taze view'da bile yükleme senkron hata verirse sekme boş kalır;
      // did-fail-load akışı hata sayfasını ayrıca ele alır.
    }
    this.layout();
    if (!this.window.isDestroyed()) {
      this.window.webContents.send('browser:event', {
        type: 'tab:updated',
        tabId: tab.id,
        ...this.publicTab(tab)
      });
    }
  }

  // Çökmüş sekmede ölü webContents'e loadURL koşmak sessizce başarısız olur
  // (yok edilmiş nesnede senkron hata da verebilir); önce view yenilenir.
  loadIntoTab(tab, url) {
    const wc = tab.view?.webContents;
    if (!wc || tab.crashed || wc.isDestroyed()) {
      this.replaceView(tab, url);
      return true;
    }
    try {
      const result = wc.loadURL(url);
      if (result?.catch) result.catch(() => {});
      return true;
    } catch {
      this.replaceView(tab, url);
      return true;
    }
  }

  activate(id) {
    const tab = this.tabs.get(id);
    if (!tab) return null;
    tab.lastActiveAt = Date.now();
    if (tab.discarded) {
      tab.discarded = false;
      tab.discarding = false;
      this.loadIntoTab(tab, tab.errorTarget || tab.url || 'about:blank');
    }
    // Bölünmüş ekrandaki sağ sekmeye tıklanınca taraflar yer değiştirir.
    if (this.splitPartnerId === id && this.activeId && this.activeId !== id && this.tabs.has(this.activeId)) {
      this.splitPartnerId = this.activeId;
    }
    this.activeId = id;
    this.syncTabVisibility();
    this.layout();
    this.emitState();
    this.persistSession();
    return this.publicTab(tab);
  }

  destroyTab(tab, remember = true) {
    if (this.splitPartnerId === tab.id) this.splitPartnerId = null;
    const closedUrl = tab.errorTarget || tab.url;
    if (remember && isAllowedUrl(closedUrl) && closedUrl !== 'about:blank') {
      this.closedTabs.push({ url: closedUrl, title: tab.title, zoomLevel: tab.zoomLevel });
      if (this.closedTabs.length > 10) this.closedTabs.shift();
    }
    try {
      this.window.contentView.removeChildView(tab.view);
    } catch {
      // View zaten çıkarılmış olabilir.
    }
    try {
      tab.view.webContents.close();
    } catch {
      // Yok edilmiş webContents'te close senkron hata verebilir.
    }
    this.tabs.delete(tab.id);
  }

  close(id) {
    const tab = this.tabs.get(id);
    if (!tab || tab.pinned) return false;
    const wasActive = this.activeId === id;
    this.destroyTab(tab, true);
    if (wasActive) {
      const remaining = [...this.tabs.values()];
      const next = remaining[remaining.length - 1];
      if (next) this.activate(next.id);
      else {
        this.activeId = null;
        this.emitState();
      }
    }
    this.persistSession();
    return true;
  }

  snapshotTabs() {
    return serializeTabs([...this.tabs.values()], this.activeId);
  }

  loadSnapshot(snapshot) {
    const parsed = snapshot && Array.isArray(snapshot.tabs) ? snapshot : { tabs: [], activeIndex: 0 };
    for (const tab of [...this.tabs.values()]) this.destroyTab(tab, false);
    this.closedTabs = [];
    this.splitPartnerId = null;
    this.activeId = null;
    const entries = parsed.tabs.length
      ? parsed.tabs
      : [{ url: 'about:blank', title: 'Yeni sekme', zoomLevel: 0, pinned: false }];
    const created = entries.map((entry) => this.create({
      url: entry.url,
      zoomLevel: entry.zoomLevel,
      pinned: entry.pinned === true,
      active: false,
      title: entry.title
    }));
    const activeIndex = Math.min(
      Math.max(0, Number.isFinite(parsed.activeIndex) ? Math.floor(parsed.activeIndex) : 0),
      created.length - 1
    );
    const active = created[activeIndex] || created[0];
    if (active) this.activate(active.id);
    this.layout();
    this.emitState();
    this.persistSession();
    return this.state();
  }

  reopenClosedTab() {
    const closed = this.closedTabs.pop();
    if (!closed) return null;
    return this.create({ url: closed.url, zoomLevel: closed.zoomLevel ?? 0 });
  }

  togglePin(id) {
    const tab = this.get(id);
    if (!tab) return null;
    tab.pinned = !tab.pinned;
    this.emitState();
    this.persistSession();
    return this.publicTab(tab);
  }

  duplicate(id) {
    const tab = this.get(id);
    if (!tab) return null;
    return this.create({
      url: tab.errorTarget || tab.url,
      zoomLevel: tab.zoomLevel,
      title: tab.title
    });
  }

  closeOthers(id) {
    const keep = this.get(id);
    if (!keep) return false;
    for (const otherId of [...this.tabs.keys()]) {
      if (otherId !== id) this.close(otherId);
    }
    this.activate(id);
    this.persistSession();
    return true;
  }

  closeTabsToRight(id) {
    const ids = [...this.tabs.keys()];
    const index = ids.indexOf(id);
    if (index < 0) return false;
    for (const otherId of ids.slice(index + 1)) this.close(otherId);
    this.persistSession();
    return true;
  }

  setMuted(id, muted) {
    const tab = this.get(id);
    const wc = tab?.view.webContents;
    if (!tab || !wc || wc.isDestroyed()) return null;
    const next = muted === undefined ? !wc.isAudioMuted() : Boolean(muted);
    wc.setAudioMuted(next);
    tab.muted = next;
    this.emitState();
    return this.publicTab(tab);
  }

  // Pasif sekmeyi bellekten düşürür: sayfa boş sayfayla değiştirilir,
  // tab.url kayıtlı hedef olarak kalır; etkinleştirince yeniden yüklenir.
  sleepTab(id) {
    const tab = this.get(id);
    if (!tab || tab.id === this.activeId || tab.pinned || tab.discarded) return null;
    const wc = tab.view?.webContents;
    tab.discarding = true;
    tab.discarded = true;
    tab.loading = false;
    if (wc && !wc.isDestroyed()) {
      try {
        const result = wc.loadURL('about:blank');
        if (result?.catch) result.catch(() => {});
      } catch {
        // Yok edilmiş renderer'da uyutma yine de işaretlenir; uyanışta view yenilenir.
      }
    }
    this.emitState();
    return this.publicTab(tab);
  }

  checkSleepingTabs(now = Date.now()) {
    const minutes = Number(this.handlers.getTabSleepMinutes?.()) || 0;
    let slept = 0;
    if (minutes > 0) {
      const threshold = minutes * 60000;
      for (const tab of this.tabs.values()) {
        if (tab.id === this.activeId || tab.pinned || tab.discarded || tab.loading) continue;
        if (now - (tab.lastActiveAt || now) >= threshold && this.sleepTab(tab.id)) slept += 1;
      }
    }
    // Bellek baskısında en az kullanılan pasif sekmelerden başlayarak uyut.
    if (this.handlers.getMemorySaver?.() === true) {
      const mem = this.handlers.getSystemMemory?.();
      if (mem && Number(mem.total) > 0 && Number(mem.free) / Number(mem.total) < 0.15) {
        const candidates = [...this.tabs.values()]
          .filter((tab) => tab.id !== this.activeId && !tab.pinned && !tab.discarded && !tab.loading
            && now - (tab.lastActiveAt || now) >= 10000)
          .sort((a, b) => (a.lastActiveAt || 0) - (b.lastActiveAt || 0));
        for (const tab of candidates.slice(0, 2)) {
          if (this.sleepTab(tab.id)) slept += 1;
        }
      }
    }
    return slept;
  }

  findInPage(id, text, options = {}) {
    const tab = this.get(id);
    const wc = tab?.view.webContents;
    if (!wc || wc.isDestroyed()) return null;
    const value = String(text ?? '');
    if (!value) {
      wc.stopFindInPage('clearSelection');
      return null;
    }
    return wc.findInPage(value, {
      forward: options.forward !== false,
      findNext: Boolean(options.findNext),
      matchCase: Boolean(options.matchCase)
    });
  }

  stopFindInPage(id) {
    const wc = this.get(id)?.view.webContents;
    if (!wc || wc.isDestroyed()) return false;
    wc.stopFindInPage('clearSelection');
    return true;
  }

  setZoomLevel(id, level) {
    const tab = this.get(id);
    const wc = tab?.view.webContents;
    if (!tab || !wc || wc.isDestroyed()) return null;
    tab.zoomLevel = clampZoomLevel(level);
    wc.setZoomLevel(tab.zoomLevel);
    // zoom-changed olayına güvenmeden durumu anında yayınla (renderer göstergesi).
    this.emitState();
    return tab.zoomLevel;
  }

  zoomBy(id, type) {
    const tab = this.get(id);
    if (!tab) return null;
    if (type === 'reset') return this.setZoomLevel(id, 0);
    const current = clampZoomLevel(tab.zoomLevel || tab.view.webContents.getZoomLevel?.() || 0);
    return this.setZoomLevel(id, current + (type === 'in' ? 0.5 : -0.5));
  }

  get(id) { return this.tabs.get(id); }

  findTabByWebContentsId(webContentsId) {
    return [...this.tabs.values()].find((item) => item.view.webContents.id === webContentsId);
  }

  // onHeadersReceived aşamasında işaretlenir; did-navigate bu bayrağı görüp
  // hata navigasyonunu geçmişe yazmaz. Yönlendirme onCompleted'da yapılır.
  markPendingHttpError(webContentsId, url, statusCode) {
    const tab = this.findTabByWebContentsId(webContentsId);
    if (!tab || tab.view.webContents.isDestroyed()) return false;
    tab.pendingHttpError = { url, statusCode, handled: false };
    tab.errorTarget = url;
    tab.errorUrl = url;
    tab.loading = true;
    return true;
  }

  handleHttpError(webContentsId, url, statusCode) {
    const tab = this.findTabByWebContentsId(webContentsId);
    if (!tab || tab.view.webContents.isDestroyed()) return false;
    if (tab.pendingHttpError?.url === url && tab.pendingHttpError?.handled) return true;
    const errorUrl = buildErrorUrl(url, `HTTP ${statusCode}`, statusCode);
    if (!errorUrl) return false;
    tab.loading = true;
    tab.url = url;
    tab.errorTarget = url;
    tab.errorUrl = url;
    tab.pendingHttpError = { url, statusCode, handled: true };
    this.persistSession();
    if (!this.window.isDestroyed()) {
      this.window.webContents.send('browser:event', {
        type: 'tab:updated',
        tabId: tab.id,
        ...this.publicTab(tab)
      });
    }
    tab.view.webContents.loadURL(errorUrl).catch(() => {});
    return true;
  }

  navigate(id, input) {
    const tab = this.get(id);
    if (!tab) return null;
    const url = normalizeInput(input, this.searchTemplate());
    tab.errorTarget = null;
    tab.errorUrl = null;
    tab.pendingHttpError = null;
    this.loadIntoTab(tab, url);
    return url;
  }

  reload(id) {
    const tab = this.get(id);
    if (!tab) return false;
    const url = tab.errorTarget || tab.url || 'about:blank';
    tab.errorTarget = null;
    tab.errorUrl = null;
    tab.pendingHttpError = null;
    this.loadIntoTab(tab, url);
    return true;
  }

  // Panel, sekme WebContentsView'larının altında kalırsa fiziksel olarak
  // görünmez ve tıklanamaz olur (native view üstte boyanır). Panel açıkken
  // sekmeleri panel genişliği kadar daraltırız; panel shell DOM'unda görünür kalır.
  setPanelOpen(open) {
    this.panelOpen = open === true;
    this.layout();
    return this.panelOpen;
  }

  setLeftInset(px) {
    const value = Math.round(Number(px));
    this.leftInset = Number.isFinite(value) && value > 0 ? value : 0;
    this.layout();
    return this.leftInset;
  }

  syncTabVisibility() {
    for (const item of this.tabs.values()) {
      // about:blank sekmelerin görünümü gizlenir: shell DOM'daki yeni sekme
      // sayfası (NTP) native görünümün altında kalıp görünmez olurdu.
      item.view.setVisible(
        !this.tabsSuppressed
        && item.url !== 'about:blank'
        && (item.id === this.activeId || item.id === this.splitPartnerId)
      );
    }
  }

  // Adres önerileri gibi içerik alanını örten shell katmanları açıkken
  // sekme görünümleri geçici gizlenir; kapanınca senkron geri gelir.
  setTabsSuppressed(hidden) {
    this.tabsSuppressed = hidden === true;
    this.syncTabVisibility();
    return this.tabsSuppressed;
  }

  setSplitPartner(id) {
    if (id == null) {
      this.splitPartnerId = null;
    } else {
      let partnerId = id;
      if (partnerId === this.activeId) {
        const other = [...this.tabs.keys()].reverse().find((key) => key !== this.activeId);
        partnerId = other || null;
      }
      if (!partnerId || !this.tabs.has(partnerId)) return null;
      this.splitPartnerId = partnerId;
    }
    this.syncTabVisibility();
    this.layout();
    this.emitState();
    return this.splitPartnerId;
  }

  layout() {
    const { width, height } = this.window.getContentBounds();
    const panelInset = this.panelOpen ? Math.min(390, Math.max(0, width - 24)) + 24 : 0;
    const insetX = Math.min(Math.max(0, this.leftInset || 0), width);
    const totalWidth = Math.max(0, width - panelInset - insetX);
    const partner = this.splitPartnerId ? this.tabs.get(this.splitPartnerId) : null;
    const hasSplit = Boolean(partner && partner.id !== this.activeId);
    const leftWidth = hasSplit ? Math.floor(totalWidth / 2) : totalWidth;
    for (const tab of this.tabs.values()) {
      // Gizli sekmelerin sınırları güncellenmez (etkinleşince layout tazeler);
      // değişmeyen sınırlar için native çağrı da atlanır.
      const isVisibleTab = !this.tabsSuppressed && (tab.id === this.activeId || tab.id === this.splitPartnerId);
      if (!isVisibleTab) continue;
      let x = insetX;
      let viewWidth = totalWidth;
      if (hasSplit && tab.id === this.activeId) {
        viewWidth = Math.max(0, leftWidth - 1);
      } else if (hasSplit && tab.id === partner.id) {
        x = insetX + leftWidth + 1;
        viewWidth = Math.max(0, totalWidth - leftWidth - 1);
      }
      const bounds = { x, y: this.contentTop, width: viewWidth, height: Math.max(0, height - this.contentTop) };
      const prev = tab._lastBounds;
      if (prev && prev.x === bounds.x && prev.y === bounds.y && prev.width === bounds.width && prev.height === bounds.height) {
        continue;
      }
      tab._lastBounds = bounds;
      tab.view.setBounds(bounds);
    }
  }

  publicTab(tab) {
    // zoom-changed olayı anında getZoomFactor() hâlâ eski değeri verebilir;
    // faktör, seviyeden deterministik türetilir (Chromium: 1.2^level).
    const zoomFactor = Math.pow(1.2, clampZoomLevel(tab.zoomLevel || 0));
    return {
      id: tab.id,
      title: tab.title,
      url: tab.url,
      favicon: tab.favicon,
      loading: tab.loading,
      crashed: tab.crashed,
      recovering: tab.recovering,
      recoveryCount: tab.recoveryCount,
      zoomLevel: tab.zoomLevel,
      errorUrl: tab.errorUrl,
      canGoBack: tab.canGoBack,
      canGoForward: tab.canGoForward,
      pinned: tab.pinned === true,
      muted: tab.muted === true,
      audible: tab.audible === true,
      discarded: tab.discarded === true,
      zoomFactor
    };
  }

  state() {
    return {
      tabs: [...this.tabs.values()].map((tab) => this.publicTab(tab)),
      activeId: this.activeId,
      splitPartnerId: this.splitPartnerId
    };
  }

  emitState() {
    if (!this.window.isDestroyed()) this.window.webContents.send('browser:state', this.state());
  }
}

module.exports = { TabManager };
