'use strict';

const crypto = require('node:crypto');
const { WebContentsView } = require('electron');
const { SEARCH_ENGINE, isAllowedUrl, normalizeInput, sanitizeTitle } = require('./url-utils');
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
        safeDialogs: true
      }
    });
  }

  create({ url = 'about:blank', active = true, zoomLevel = 0, title = 'Yeni sekme' } = {}) {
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
      canGoForward: false
    };
    this.tabs.set(id, tab);
    this.window.contentView.addChildView(view);
    view.setVisible(active);
    this.bindEvents(tab);
    if (tab.zoomLevel) view.webContents.setZoomLevel(tab.zoomLevel);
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
      if (!titleUrl.startsWith('own-error://') && !isPendingError) this.handlers.onTitle?.(titleUrl, tab.title);
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate', (_event, url) => {
      if (!isCurrentView()) return;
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
      this.handlers.onNavigate?.(url, tab.title);
      send('tab:updated', this.publicTab(tab));
      this.persistSession();
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isCurrentView() || !isMainFrame) return;
      tab.url = url;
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
    });
    wc.on('before-input-event', (event, input) => {
      if (!isCurrentView()) return;
      const shortcut = shortcutForInput(input);
      if (!shortcut) return;
      event.preventDefault();
      this.handlers.onShortcut?.(shortcut, tab.id);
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
      const image = icons?.[0];
      if (image) {
        const dataUrl = image.toDataURL();
        if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(dataUrl) && dataUrl.length <= 256 * 1024) {
          tab.favicon = dataUrl;
          send('tab:updated', this.publicTab(tab));
        }
      }
    });
    wc.on('did-finish-load', () => {
      if (!isCurrentView()) return;
      tab.loading = false;
      tab.crashed = false;
      tab.recovering = false;
      tab.consecutiveRecoveries = 0;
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
        if (!this.tabs.has(tab.id) || this.window.isDestroyed()) return;
        const recoveryUrl = tab.url || 'about:blank';
        this.window.contentView.removeChildView(tab.view);
        if (!wc.isDestroyed()) wc.close();
        const view = this.createView();
        tab.view = view;
        tab.viewGeneration += 1;
        tab.crashed = true;
        tab.recovering = true;
        tab.loading = true;
        tab.canGoBack = false;
        tab.canGoForward = false;
        tab.recoveryScheduled = false;
        this.window.contentView.addChildView(view);
        view.setVisible(tab.id === this.activeId);
        this.bindEvents(tab);
        if (tab.zoomLevel) view.webContents.setZoomLevel(tab.zoomLevel);
        view.webContents.loadURL(recoveryUrl).catch(() => {});
        this.layout();
        send('tab:updated', this.publicTab(tab));
      }, recoveryPlan.delayMs);
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedUrl(url)) this.create({ url });
      else this.handlers.onExternalProtocol?.(url);
      return { action: 'deny' };
    });
    wc.on('will-frame-navigate', (event) => {
      if (isAllowedUrl(event.url) || isAllowedErrorUrl(event.url)) return;
      event.preventDefault();
      if (event.isMainFrame) this.handlers.onExternalProtocol?.(event.url);
    });
    wc.on('will-redirect', (event) => {
      if (isAllowedUrl(event.url)) return;
      event.preventDefault();
      if (event.isMainFrame) this.handlers.onExternalProtocol?.(event.url);
    });
  }

  activate(id) {
    const tab = this.tabs.get(id);
    if (!tab) return null;
    for (const item of this.tabs.values()) item.view.setVisible(item.id === id);
    this.activeId = id;
    this.layout();
    this.emitState();
    this.persistSession();
    return this.publicTab(tab);
  }

  close(id) {
    const tab = this.tabs.get(id);
    if (!tab) return false;
    const closedUrl = tab.errorTarget || tab.url;
    if (isAllowedUrl(closedUrl) && closedUrl !== 'about:blank') {
      this.closedTabs.push({ url: closedUrl, title: tab.title, zoomLevel: tab.zoomLevel });
      if (this.closedTabs.length > 10) this.closedTabs.shift();
    }
    this.window.contentView.removeChildView(tab.view);
    tab.view.webContents.close();
    this.tabs.delete(id);
    if (this.activeId === id) {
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

  reopenClosedTab() {
    const closed = this.closedTabs.pop();
    if (!closed) return null;
    return this.create({ url: closed.url, zoomLevel: closed.zoomLevel ?? 0 });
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
    tab.view.webContents.loadURL(url).catch(() => {});
    return url;
  }

  reload(id) {
    const tab = this.get(id);
    if (!tab) return false;
    const url = tab.errorTarget || tab.url || 'about:blank';
    tab.errorTarget = null;
    tab.errorUrl = null;
    tab.pendingHttpError = null;
    tab.view.webContents.loadURL(url).catch(() => {});
    return true;
  }

  layout() {
    const { width, height } = this.window.getContentBounds();
    for (const tab of this.tabs.values()) {
      tab.view.setBounds({ x: 0, y: this.contentTop, width, height: Math.max(0, height - this.contentTop) });
    }
  }

  publicTab(tab) {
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
      canGoForward: tab.canGoForward
    };
  }

  state() {
    return { tabs: [...this.tabs.values()].map((tab) => this.publicTab(tab)), activeId: this.activeId };
  }

  emitState() {
    if (!this.window.isDestroyed()) this.window.webContents.send('browser:state', this.state());
  }
}

module.exports = { TabManager };
