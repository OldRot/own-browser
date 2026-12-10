'use strict';

const crypto = require('node:crypto');
const { WebContentsView } = require('electron');
const { isAllowedUrl, normalizeInput, sanitizeTitle } = require('./url-utils');

class TabManager {
  constructor(window, contentTop, onNavigate) {
    this.window = window;
    this.contentTop = contentTop;
    this.onNavigate = onNavigate;
    this.tabs = new Map();
    this.activeId = null;
  }

  create({ url = 'about:blank', active = true } = {}) {
    const id = crypto.randomUUID();
    const safeUrl = isAllowedUrl(url) ? url : normalizeInput(url);
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        safeDialogs: true
      }
    });

    const tab = { id, view, title: 'Yeni sekme', url: safeUrl, favicon: '', loading: true, canGoBack: false, canGoForward: false };
    this.tabs.set(id, tab);
    this.window.contentView.addChildView(view);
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

    wc.on('page-title-updated', (_event, title) => {
      tab.title = sanitizeTitle(title) || 'Yeni sekme';
      this.onNavigate?.({ url: tab.url, title: tab.title });
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate', (_event, url) => {
      tab.url = url;
      tab.loading = false;
      this.onNavigate?.({ url, title: tab.title });
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (!isMainFrame) return;
      tab.url = url;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-start-loading', () => { tab.loading = true; send('tab:updated', this.publicTab(tab)); });
    wc.on('did-stop-loading', () => { tab.loading = false; send('tab:updated', this.publicTab(tab)); });
    wc.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      tab.loading = false;
      tab.url = validatedURL;
      send('tab:updated', this.publicTab(tab));
    });
    wc.on('did-update-favicon', (_event, icons) => {
      const image = icons?.[0];
      if (image) {
        const dataUrl = image.toDataURL();
        if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(dataUrl)) {
          tab.favicon = dataUrl;
          send('tab:updated', this.publicTab(tab));
        }
      }
    });
    wc.on('did-finish-load', () => {
      tab.loading = false;
      tab.canGoBack = wc.navigationHistory.canGoBack();
      tab.canGoForward = wc.navigationHistory.canGoForward();
      send('tab:updated', this.publicTab(tab));
    });
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedUrl(url)) this.create({ url });
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      if (!isAllowedUrl(url)) event.preventDefault();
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
