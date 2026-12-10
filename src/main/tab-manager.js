'use strict';

const crypto = require('node:crypto');
const { WebContentsView } = require('electron');
const { isAllowedUrl, normalizeInput, sanitizeTitle } = require('./url-utils');

class TabManager {
  constructor(window, contentTop, handlers = {}) {
    this.window = window;
    this.contentTop = contentTop;
    this.handlers = handlers;
    this.tabs = new Map();
    this.activeId = null;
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

  create({ url = 'about:blank', active = true } = {}) {
    const id = crypto.randomUUID();
    const safeUrl = isAllowedUrl(url) ? url : normalizeInput(url);
    const view = this.createView();

    const tab = {
      id,
      view,
      title: 'Yeni sekme',
      url: safeUrl,
      favicon: '',
      loading: true,
      crashed: false,
      recovering: false,
      recoveryScheduled: false,
      viewGeneration: 0,
      recoveryCount: 0,
      canGoBack: false,
      canGoForward: false
    };
    this.tabs.set(id, tab);
    this.window.contentView.addChildView(view);
    view.setVisible(active);
    this.bindEvents(tab);
    view.webContents.loadURL(safeUrl).catch(() => {});
    if (active) this.activate(id);
    this.layout();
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
      this.handlers.onTitle?.(titleUrl, tab.title);
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate', (_event, url) => {
      if (!isCurrentView()) return;
      tab.url = url;
      tab.loading = false;
      tab.crashed = false;
      tab.recovering = false;
      this.handlers.onNavigate?.(url, tab.title);
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isCurrentView() || !isMainFrame) return;
      tab.url = url;
      send('tab:updated', this.publicTab(tab));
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
      tab.loading = false;
      tab.url = validatedURL;
      send('tab:updated', this.publicTab(tab));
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
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('render-process-gone', (_event, details) => {
      if (!isCurrentView()) return;
      tab.loading = false;
      tab.crashed = true;
      tab.recovering = details.reason !== 'clean-exit';
      tab.recoveryCount += 1;
      send('tab:updated', this.publicTab(tab));
      if (details.reason === 'clean-exit' || tab.recoveryScheduled) return;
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
        view.webContents.loadURL(recoveryUrl).catch(() => {});
        this.layout();
        send('tab:updated', this.publicTab(tab));
      }, 500);
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedUrl(url)) this.create({ url });
      else this.handlers.onExternalProtocol?.(url);
      return { action: 'deny' };
    });
    wc.on('will-frame-navigate', (event) => {
      if (isAllowedUrl(event.url)) return;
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
    return this.publicTab(tab);
  }

  close(id) {
    const tab = this.tabs.get(id);
    if (!tab) return false;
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
    return true;
  }

  get(id) { return this.tabs.get(id); }

  navigate(id, input) {
    const tab = this.get(id);
    if (!tab) return null;
    const url = normalizeInput(input);
    tab.view.webContents.loadURL(url).catch(() => {});
    return url;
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
