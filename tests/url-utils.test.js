'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedUrl, isSafeExternalProtocol, looksLikeUrl, normalizeInput, sanitizeTitle } = require('../src/main/url-utils');

// TabManager testleri için Electron'un WebContentsView'ı sahte sınıfla
// değiştirilir (yalnızca bu test dosyasının sürecinde geçerli).
class FakeWebContents {
  constructor() {
    this.id = ++FakeWebContents.nextId;
    this.handlers = {};
    this.loadedUrls = [];
    this.destroyed = false;
    this.zoomLevel = 0;
    this.currentUrl = 'about:blank';
    this.titleText = '';
    this.windowOpenHandler = null;
    this.navigationHistory = {
      canGoBack: () => false,
      canGoForward: () => false,
      goBack: () => {},
      goForward: () => {}
    };
  }

  on(event, handler) { this.handlers[event] = handler; return this; }
  loadURL(url) { this.currentUrl = url; this.loadedUrls.push(url); return Promise.resolve(); }
  setZoomLevel(level) { this.zoomLevel = level; }
  getZoomLevel() { return this.zoomLevel; }
  setAudioMuted(muted) { this.audioMuted = muted; }
  isAudioMuted() { return this.audioMuted === true; }
  getURL() { return this.currentUrl; }
  getTitle() { return this.titleText; }
  isDestroyed() { return this.destroyed; }
  close() { this.destroyed = true; }
  stop() {}
  findInPage() { return 0; }
  stopFindInPage() {}
  setWindowOpenHandler(handler) { this.windowOpenHandler = handler; }
}
FakeWebContents.nextId = 0;

class FakeWebContentsView {
  constructor() {
    this.webContents = new FakeWebContents();
    this.visible = false;
    this.bounds = null;
  }

  setVisible(visible) { this.visible = visible; }
  setBounds(bounds) { this.bounds = bounds; this.boundsCalls = (this.boundsCalls || 0) + 1; }
}

try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: { WebContentsView: FakeWebContentsView }
  };
} catch {
  // Electron paketi yoksa TabManager testleri gerçek hata ile başarısız olur.
}

const { TabManager } = require('../src/main/tab-manager');

function makeManager() {
  const sessions = [];
  const external = [];
  const window = {
    sent: [],
    destroyed: false,
    isDestroyed() { return this.destroyed; },
    getContentBounds() { return { width: 1000, height: 700 }; },
    contentView: {
      children: [],
      addChildView(view) { this.children.push(view); },
      removeChildView(view) { this.children = this.children.filter((child) => child !== view); }
    },
    webContents: {
      send(channel, payload) { window.sent.push({ channel, payload }); }
    }
  };
  const manager = new TabManager(window, 56, {
    onSessionChange: (data) => sessions.push(data),
    onNavigate: () => {},
    onTitle: () => {},
    onExternalProtocol: (url) => external.push(url)
  });
  return { manager, sessions, external, window };
}

function trigger(tab, event, ...args) {
  const handler = tab.view.webContents.handlers[event];
  assert.ok(handler, `handler kayıp: ${event}`);
  return handler(...args);
}

test('normalizeInput accepts full HTTPS URLs', () => {
  assert.equal(normalizeInput('https://example.com/path'), 'https://example.com/path');
});

test('normalizeInput adds HTTPS to hostnames', () => {
  assert.equal(normalizeInput('example.com'), 'https://example.com/');
});

test('normalizeInput turns plain text into a search query', () => {
  assert.equal(normalizeInput('electron browser'), 'https://www.google.com/search?q=electron%20browser');
});

test('normalizeInput treats single words as searches, not hostnames', () => {
  assert.equal(normalizeInput('youtube'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('localhost:3000/dev'), 'http://localhost:3000/dev');
  assert.equal(normalizeInput('127.0.0.1:8080/path'), 'http://127.0.0.1:8080/path');
  assert.equal(normalizeInput('sub.example.co.uk/path'), 'https://sub.example.co.uk/path');
});

test('normalizeInput rejects javascript URLs without leaking them to search', () => {
  assert.equal(normalizeInput('javascript:alert(1)'), 'about:blank');
  assert.equal(normalizeInput('file:///C:/secret.txt'), 'about:blank');
  assert.equal(normalizeInput('data:text/html,test'), 'about:blank');
});

test('isAllowedUrl permits HTTP, HTTPS and blank only', () => {
  assert.equal(isAllowedUrl('http://example.com'), true);
  assert.equal(isAllowedUrl('https://example.com'), true);
  assert.equal(isAllowedUrl('about:blank'), true);
  assert.equal(isAllowedUrl('file:///C:/secret.txt'), false);
  assert.equal(isAllowedUrl('javascript:alert(1)'), false);
});

test('looksLikeUrl recognizes hosts and localhost', () => {
  assert.equal(looksLikeUrl('example.com'), true);
  assert.equal(looksLikeUrl('sub.example.co.uk'), true);
  assert.equal(looksLikeUrl('localhost:3000'), true);
  assert.equal(looksLikeUrl('youtube'), false);
  assert.equal(looksLikeUrl('bir metin'), false);
});

test('isSafeExternalProtocol permits only mailto and tel schemes', () => {
  assert.equal(isSafeExternalProtocol('mailto:user@example.com'), true);
  assert.equal(isSafeExternalProtocol('tel:+905551112233'), true);
  assert.equal(isSafeExternalProtocol('javascript:alert(1)'), false);
  assert.equal(isSafeExternalProtocol('file:///C:/secret.txt'), false);
});

test('sanitizeTitle strips control characters and truncates', () => {
  assert.equal(sanitizeTitle('Merhaba\u0000 Dünya'), 'Merhaba Dünya');
  assert.equal(sanitizeTitle('x'.repeat(400)).length, 300);
});

test('normalizeInput handles uppercase scheme/host, www and trailing dot', () => {
  assert.equal(normalizeInput('HTTP://EXAMPLE.COM'), 'http://example.com/');
  assert.equal(normalizeInput('Http://Example.Com/Path'), 'http://example.com/Path');
  assert.equal(normalizeInput('www.youtube.com/watch?v=abc'), 'https://www.youtube.com/watch?v=abc');
  assert.equal(normalizeInput('youtube.com'), 'https://youtube.com/');
  assert.equal(normalizeInput('example.com./path'), 'https://example.com./path');
  assert.equal(normalizeInput('https://example.com.'), 'https://example.com./');
});

test('normalizeInput trims surrounding whitespace before classifying', () => {
  assert.equal(normalizeInput('  https://example.com  '), 'https://example.com/');
  assert.equal(normalizeInput('\t\n example.com\t'), 'https://example.com/');
  assert.equal(normalizeInput('  youtube  '), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('   '), 'about:blank');
});

test('normalizeInput encodes Turkish search queries', () => {
  assert.equal(normalizeInput('istanbul hava durumu'), 'https://www.google.com/search?q=istanbul%20hava%20durumu');
  assert.equal(normalizeInput('şeker'), 'https://www.google.com/search?q=%C5%9Feker');
  assert.equal(normalizeInput('İzmir'), 'https://www.google.com/search?q=%C4%B0zmir');
  assert.equal(normalizeInput('çay & kahve'), 'https://www.google.com/search?q=%C3%A7ay%20%26%20kahve');
});

test('normalizeInput keeps schemeless host:port working (no regression)', () => {
  assert.equal(normalizeInput('localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeInput('example.com:8080/path?x=1'), 'https://example.com:8080/path?x=1');
  assert.equal(normalizeInput('127.0.0.1:8080'), 'http://127.0.0.1:8080/');
  assert.equal(normalizeInput('[::1]:3000'), 'http://[::1]:3000/');
  assert.equal(normalizeInput('[::1]'), 'http://[::1]/');
  assert.equal(looksLikeUrl('[::1]:3000'), true);
  assert.equal(looksLikeUrl('example.com:abc'), false);
});

test('normalizeInput turns schemed single-label hosts into searches (localhost/IP hariç)', () => {
  assert.equal(normalizeInput('https://youtube'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('HTTPS://YOUTUBE'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('  https://youtube  '), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('https://youtube/'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('https://youtube./'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('http:youtube'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('https://youtube/watch?v=abc'), 'https://www.google.com/search?q=youtube%2Fwatch%3Fv%3Dabc');
  assert.equal(
    normalizeInput('https://youtube/şeker?q=türkçe'),
    'https://www.google.com/search?q=youtube%2F%C5%9Feker%3Fq%3Dt%C3%BCrk%C3%A7e'
  );
  // İstisnalar URL olarak kalır.
  assert.equal(normalizeInput('https://localhost:3000'), 'https://localhost:3000/');
  assert.equal(normalizeInput('https://127.0.0.1:8080'), 'https://127.0.0.1:8080/');
  assert.equal(normalizeInput('https://[::1]:3000/dev'), 'https://[::1]:3000/dev');
  assert.equal(normalizeInput('https://sub.localhost:3000'), 'https://sub.localhost:3000/');
  // Özel arama motoru şablonu tek etiketli şemalı girdide de uygulanır.
  assert.equal(
    normalizeInput('https://youtube', 'https://html.duckduckgo.com/html/?q='),
    'https://html.duckduckgo.com/html/?q=youtube'
  );
  // İzin verilmeyen şema tek etiketli olsa bile aramaya değil boş sayfaya düşer.
  assert.equal(normalizeInput('ftp://youtube'), 'about:blank');
});

test('normalizeInput treats invalid-port host:port attempts as searches, not schemes', () => {
  assert.equal(normalizeInput('example.com:abc'), 'https://www.google.com/search?q=example.com%3Aabc');
  assert.equal(normalizeInput('example.com:'), 'https://www.google.com/search?q=example.com%3A');
  assert.equal(normalizeInput('localhost:'), 'https://www.google.com/search?q=localhost%3A');
  assert.equal(normalizeInput('example.com:99999'), 'https://www.google.com/search?q=example.com%3A99999');
  assert.equal(normalizeInput('999.999.999.999'), 'https://www.google.com/search?q=999.999.999.999');
});

test('normalizeInput treats protocol-relative input as schemeless host', () => {
  assert.equal(normalizeInput('//example.com/path'), 'https://example.com/path');
  assert.equal(normalizeInput('//localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeInput('//example.com/path'), 'https://example.com/path');
  assert.equal(normalizeInput('//youtube'), 'https://www.google.com/search?q=youtube');
  assert.equal(normalizeInput('//javascript:alert(1)'), 'https://www.google.com/search?q=javascript%3Aalert(1)');
});

test('normalizeInput blocks uppercase dangerous schemes', () => {
  assert.equal(normalizeInput('JAVASCRIPT:alert(1)'), 'about:blank');
  assert.equal(normalizeInput('DATA:text/html,test'), 'about:blank');
  assert.equal(normalizeInput('FILE:///C:/secret.txt'), 'about:blank');
});

test('TabManager tolerates unknown tab ids', () => {
  const { manager } = makeManager();
  assert.equal(manager.activate('yok'), null);
  assert.equal(manager.close('yok'), false);
  assert.equal(manager.navigate('yok', 'example.com'), null);
  assert.equal(manager.reload('yok'), false);
  assert.deepEqual(manager.state(), { tabs: [], activeId: null, splitPartnerId: null });
});

test('TabManager.navigate with empty input loads about:blank', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  assert.equal(manager.navigate(tab.id, ''), 'about:blank');
  assert.equal(manager.navigate(tab.id, '   '), 'about:blank');
  assert.deepEqual(internal.view.webContents.loadedUrls.slice(-2), ['about:blank', 'about:blank']);
});

test('TabManager.navigate sends schemed single-label host to search', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'about:blank' });
  const internal = manager.get(tab.id);
  assert.equal(manager.navigate(tab.id, 'https://youtube'), 'https://www.google.com/search?q=youtube');
  assert.equal(internal.view.webContents.loadedUrls.at(-1), 'https://www.google.com/search?q=youtube');
  assert.equal(manager.navigate(tab.id, 'youtube.com'), 'https://youtube.com/');
});

test('TabManager.reload in error state reloads the error target and clears flags', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  internal.errorTarget = 'https://bad.example/';
  internal.errorUrl = 'https://bad.example/';
  internal.pendingHttpError = { url: 'https://bad.example/', statusCode: 404, handled: true };
  assert.equal(manager.reload(tab.id), true);
  assert.equal(internal.view.webContents.loadedUrls.at(-1), 'https://bad.example/');
  assert.equal(internal.errorTarget, null);
  assert.equal(internal.errorUrl, null);
  assert.equal(internal.pendingHttpError, null);
});

test('TabManager reload/navigate on a crashed tab replaces the view and keeps zoom', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/', zoomLevel: 1.5 });
  const internal = manager.get(tab.id);
  const crashedView = internal.view;
  internal.crashed = true;
  assert.equal(manager.reload(tab.id), true);
  assert.notEqual(internal.view, crashedView);
  assert.deepEqual(internal.view.webContents.loadedUrls, ['https://example.com/']);
  assert.equal(internal.view.webContents.zoomLevel, 1.5);

  internal.crashed = true;
  const crashedView2 = internal.view;
  assert.equal(manager.navigate(tab.id, 'example.org'), 'https://example.org/');
  assert.notEqual(internal.view, crashedView2);
  assert.deepEqual(internal.view.webContents.loadedUrls, ['https://example.org/']);
  assert.equal(internal.view.webContents.zoomLevel, 1.5);
});

test('TabManager reload survives a destroyed webContents whose loadURL throws synchronously', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const oldView = internal.view;
  internal.view.webContents.destroyed = true;
  internal.view.webContents.loadURL = () => { throw new Error('Object has been destroyed'); };
  assert.equal(manager.reload(tab.id), true);
  assert.notEqual(internal.view, oldView);
  assert.deepEqual(internal.view.webContents.loadedUrls, ['https://example.com/']);
});

test('TabManager closing an error-page tab reopens its error target with zoom preserved', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/', zoomLevel: 1 });
  const internal = manager.get(tab.id);
  internal.errorTarget = 'https://bad.example/';
  internal.errorUrl = 'https://bad.example/';
  assert.equal(manager.close(tab.id), true);
  const reopened = manager.reopenClosedTab();
  assert.ok(reopened);
  assert.equal(reopened.url, 'https://bad.example/');
  assert.equal(reopened.zoomLevel, 1);
  assert.equal(manager.get(reopened.id).view.webContents.zoomLevel, 1);
});

test('TabManager closing the last tab leaves an empty state that can reopen', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  assert.equal(manager.close(tab.id), true);
  assert.deepEqual(manager.state(), { tabs: [], activeId: null, splitPartnerId: null });
  assert.equal(manager.close(tab.id), false);
  const reopened = manager.reopenClosedTab();
  assert.ok(reopened);
  assert.equal(reopened.url, 'https://example.com/');
  assert.equal(manager.state().tabs.length, 1);
});

test('TabManager did-navigate-in-page updates URL, title and session (main frame only)', () => {
  const { manager, sessions } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const wc = internal.view.webContents;
  wc.titleText = 'SPA Başlığı';
  trigger(internal, 'did-navigate-in-page', {}, 'https://example.com/spa/route', true);
  assert.equal(internal.url, 'https://example.com/spa/route');
  assert.equal(internal.title, 'SPA Başlığı');
  assert.equal(sessions.at(-1).tabs[0].url, 'https://example.com/spa/route');
  assert.equal(sessions.at(-1).tabs[0].title, 'SPA Başlığı');
  trigger(internal, 'did-navigate-in-page', {}, 'https://other.example/child', false);
  assert.equal(internal.url, 'https://example.com/spa/route');
});

test('TabManager page-title-updated persists the session title', () => {
  const { manager, sessions } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const before = sessions.length;
  trigger(internal, 'page-title-updated', {}, 'Güncel Başlık');
  assert.equal(internal.title, 'Güncel Başlık');
  assert.ok(sessions.length > before);
  assert.equal(sessions.at(-1).tabs[0].title, 'Güncel Başlık');
});

test('TabManager window.open denies javascript:/data: without external protocol call', () => {
  const { manager, external } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const handler = internal.view.webContents.windowOpenHandler;
  assert.equal(typeof handler, 'function');
  assert.deepEqual(handler({ url: 'javascript:alert(1)' }), { action: 'deny' });
  assert.deepEqual(handler({ url: 'data:text/html,test' }), { action: 'deny' });
  assert.deepEqual(external, []);
  assert.deepEqual(handler({ url: 'mailto:user@example.com' }), { action: 'deny' });
  assert.deepEqual(external, ['mailto:user@example.com']);
  const before = manager.state().tabs.length;
  assert.deepEqual(handler({ url: 'https://example.org/popup' }), { action: 'deny' });
  assert.equal(manager.state().tabs.length, before + 1);
});

test('TabManager will-redirect blocks dangerous schemes and only forwards mailto/tel', () => {
  const { manager, external } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const redirect = internal.view.webContents.handlers['will-redirect'];
  assert.equal(typeof redirect, 'function');
  const eventFor = (url) => ({
    url,
    isMainFrame: true,
    prevented: false,
    preventDefault() { this.prevented = true; }
  });
  const httpsEvent = eventFor('https://example.org/son');
  redirect(httpsEvent);
  assert.equal(httpsEvent.prevented, false);
  const jsEvent = eventFor('javascript:alert(1)');
  redirect(jsEvent);
  assert.equal(jsEvent.prevented, true);
  assert.deepEqual(external, []);
  const mailEvent = eventFor('mailto:user@example.com');
  redirect(mailEvent);
  assert.equal(mailEvent.prevented, true);
  assert.deepEqual(external, ['mailto:user@example.com']);
});

test('TabManager favicon accepts bounded data URLs and falls back to later icons', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const valid = 'data:image/png;base64,AAAA';
  const oversized = `data:image/png;base64,${'A'.repeat(300 * 1024)}`;
  trigger(internal, 'did-update-favicon', {}, [
    { toDataURL: () => oversized },
    { toDataURL: () => valid }
  ]);
  assert.equal(internal.favicon, valid);
  trigger(internal, 'did-update-favicon', {}, [
    { toDataURL: () => 'data:image/svg+xml;base64,AAAA' }
  ]);
  assert.equal(internal.favicon, valid);
  trigger(internal, 'did-update-favicon', {}, [
    { toDataURL: () => 'data:image/webp;base64,BBBB' }
  ]);
  assert.equal(internal.favicon, 'data:image/webp;base64,BBBB');
});

test('TabManager zoom-changed clamps and persists the session', () => {
  const { manager, sessions } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const before = sessions.length;
  trigger(internal, 'zoom-changed', {}, 99);
  assert.equal(internal.zoomLevel, 5);
  assert.ok(sessions.length > before);
  assert.equal(sessions.at(-1).tabs[0].zoomLevel, 5);
});

test('TabManager crash recovery replaces the view and preserves zoomLevel', async () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/', zoomLevel: 2 });
  const internal = manager.get(tab.id);
  const crashedView = internal.view;
  trigger(internal, 'render-process-gone', {}, { reason: 'crashed' });
  assert.equal(internal.crashed, true);
  assert.equal(internal.recovering, true);
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.notEqual(internal.view, crashedView);
  assert.deepEqual(internal.view.webContents.loadedUrls, ['https://example.com/']);
  assert.equal(internal.view.webContents.zoomLevel, 2);
  assert.equal(internal.zoomLevel, 2);
});

test('TabManager did-finish-load on own-error page does not reset consecutiveRecoveries', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  const wc = internal.view.webContents;
  internal.consecutiveRecoveries = 2;
  internal.loading = true;
  wc.currentUrl = 'own-error://page?target=https%3A%2F%2Fbad.example%2F';
  trigger(internal, 'did-finish-load');
  // Hata sayfası yüklendi ama gerçek hedef kurtulmadı: sayaç korunur.
  assert.equal(internal.consecutiveRecoveries, 2);
  assert.equal(internal.loading, false);
  wc.currentUrl = 'https://example.com/';
  trigger(internal, 'did-finish-load');
  assert.equal(internal.consecutiveRecoveries, 0);
});

test('TabManager manual reload cancels a pending automatic crash recovery', async () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  trigger(internal, 'render-process-gone', {}, { reason: 'crashed' });
  assert.equal(internal.recoveryScheduled, true);
  assert.equal(manager.reload(tab.id), true);
  const viewAfterReload = internal.view;
  await new Promise((resolve) => setTimeout(resolve, 650));
  assert.equal(internal.view, viewAfterReload);
  assert.deepEqual(internal.view.webContents.loadedUrls, ['https://example.com/']);
});

test('TabManager panel open shrinks tab bounds so the panel stays visible and clickable', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  assert.equal(internal.view.bounds.width, 1000);
  assert.equal(manager.setPanelOpen(true), true);
  assert.equal(internal.view.bounds.width, 586); // 1000 - (390 panel + 24)
  assert.equal(manager.setPanelOpen(false), false);
  assert.equal(internal.view.bounds.width, 1000);
});

test('TabManager pin protects from close and duplicate copies the tab', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const pinned = manager.togglePin(tab.id);
  assert.equal(pinned.pinned, true);
  assert.equal(manager.close(tab.id), false);
  const copy = manager.duplicate(tab.id);
  assert.ok(copy);
  assert.notEqual(copy.id, tab.id);
  assert.equal(copy.url, 'https://example.com/');
  assert.equal(copy.pinned, false);
  assert.equal(manager.togglePin(tab.id).pinned, false);
  assert.equal(manager.close(tab.id), true);
});

test('TabManager closeOthers and closeTabsToRight keep pinned tabs', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/' });
  const c = manager.create({ url: 'https://c.example.com/' });
  manager.togglePin(a.id);
  assert.equal(manager.closeTabsToRight(a.id), true);
  assert.deepEqual([...manager.tabs.keys()], [a.id]);
  const d = manager.create({ url: 'https://d.example.com/' });
  const e = manager.create({ url: 'https://e.example.com/' });
  assert.equal(manager.closeOthers(d.id), true);
  assert.deepEqual([...manager.tabs.keys()].sort(), [a.id, d.id].sort());
  assert.equal(manager.state().activeId, d.id);
  assert.ok(b && c && e);
});

test('TabManager setMuted toggles audio state', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  assert.equal(manager.setMuted(tab.id).muted, true);
  assert.equal(internal.view.webContents.isAudioMuted(), true);
  assert.equal(manager.setMuted(tab.id, false).muted, false);
  assert.equal(internal.view.webContents.isAudioMuted(), false);
});

test('TabManager sleepTab unloads inactive tab and activate wakes it', () => {
  const { manager } = makeManager();
  const first = manager.create({ url: 'https://example.com/' });
  const second = manager.create({ url: 'https://example.org/' });
  const firstInternal = manager.get(first.id);
  const slept = manager.sleepTab(first.id);
  assert.equal(slept.discarded, true);
  assert.equal(slept.url, 'https://example.com/');
  assert.equal(firstInternal.view.webContents.loadedUrls.at(-1), 'about:blank');
  assert.equal(manager.sleepTab(second.id), null); // aktif sekme uyutulamaz
  manager.activate(first.id);
  assert.equal(firstInternal.discarded, false);
  assert.equal(firstInternal.view.webContents.loadedUrls.at(-1), 'https://example.com/');
});

test('TabManager split screen lays out halves and swaps on activate', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/' });
  assert.equal(manager.setSplitPartner(a.id), a.id);
  assert.equal(manager.get(b.id).view.bounds.width, 499);
  assert.deepEqual({ x: manager.get(a.id).view.bounds.x, w: manager.get(a.id).view.bounds.width }, { x: 501, w: 499 });
  assert.equal(manager.get(a.id).view.visible, true);
  manager.activate(a.id);
  assert.equal(manager.splitPartnerId, b.id);
  assert.equal(manager.get(a.id).view.bounds.width, 499);
  assert.equal(manager.get(b.id).view.bounds.x, 501);
  assert.equal(manager.setSplitPartner(null), null);
  assert.equal(manager.get(a.id).view.bounds.width, 1000);
  manager.setSplitPartner(b.id);
  assert.equal(manager.close(b.id), true);
  assert.equal(manager.splitPartnerId, null);
});

test('TabManager left inset offsets tab bounds (vertical tabs)', () => {
  const { manager } = makeManager();
  const tab = manager.create({ url: 'https://example.com/' });
  const internal = manager.get(tab.id);
  assert.equal(manager.setLeftInset(240), 240);
  assert.deepEqual({ x: internal.view.bounds.x, w: internal.view.bounds.width }, { x: 240, w: 760 });
  assert.equal(manager.setLeftInset(0), 0);
  assert.deepEqual({ x: internal.view.bounds.x, w: internal.view.bounds.width }, { x: 0, w: 1000 });
  assert.equal(manager.setLeftInset(-5), 0);
  assert.equal(manager.setLeftInset('x'), 0);
});

test('TabManager hides blank tab views so the new-tab page stays visible', () => {
  const { manager } = makeManager();
  const blank = manager.create({ url: 'about:blank' });
  const blankInternal = manager.get(blank.id);
  assert.equal(blankInternal.view.visible, false);
  trigger(blankInternal, 'did-navigate-in-page', {}, 'https://example.com/spa', true);
  assert.equal(blankInternal.view.visible, true);
  trigger(blankInternal, 'did-navigate', {}, 'about:blank');
  assert.equal(blankInternal.view.visible, false);
});

test('TabManager layout skips unchanged bounds and hidden tabs', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/' });
  const aInternal = manager.get(a.id);
  const bInternal = manager.get(b.id);
  const aCalls = aInternal.view.boundsCalls || 0;
  const bCalls = bInternal.view.boundsCalls || 0;
  manager.layout();
  manager.layout();
  assert.equal(aInternal.view.boundsCalls || 0, aCalls); // gizli sekme atlanır
  assert.equal(bInternal.view.boundsCalls || 0, bCalls); // değişmeyen sınır atlanır
  manager.setPanelOpen(true);
  assert.equal(bInternal.view.bounds.width, 586);
  assert.ok((bInternal.view.boundsCalls || 0) > bCalls);
});

test('TabManager snapshotTabs/loadSnapshot round-trips and clears closed stack', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/', pinned: true });
  manager.activate(a.id);
  const snapshot = manager.snapshotTabs();
  assert.equal(snapshot.tabs.length, 2);
  assert.equal(snapshot.activeIndex, 0);
  assert.equal(snapshot.tabs[1].pinned, true);

  // Geri açılabilir sekme biriktir, loadSnapshot'ın temizlediğini doğrula.
  manager.close(a.id);
  assert.equal(manager.closedTabs.length, 1);

  const state = manager.loadSnapshot(snapshot);
  assert.equal(state.tabs.length, 2);
  assert.equal(manager.closedTabs.length, 0);
  const restoredActive = state.tabs[state.tabs.findIndex((tab) => tab.id === state.activeId)];
  assert.equal(restoredActive.url, 'https://a.example.com/');
  assert.equal(state.tabs.find((tab) => tab.url === 'https://b.example.com/').pinned, true);

  // Boş snapshot tek boş sekmeye düşer.
  manager.loadSnapshot({ tabs: [], activeIndex: 0 });
  assert.equal(manager.state().tabs.length, 1);
  assert.equal(manager.state().tabs[0].url, 'about:blank');
  assert.ok(b);
});

test('TabManager memory saver sleeps LRU inactive tabs under memory pressure', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/' });
  const c = manager.create({ url: 'https://c.example.com/' });
  const d = manager.create({ url: 'https://d.example.com/' });
  const now = Date.now();
  const idle = now - 60000;
  manager.get(a.id).lastActiveAt = idle - 20000;
  manager.get(b.id).lastActiveAt = idle;
  manager.get(c.id).lastActiveAt = now; // aktif c (son oluşturulan)
  manager.togglePin(b.id);
  for (const tab of manager.tabs.values()) tab.loading = false;
  manager.handlers.getTabSleepMinutes = () => 0;
  manager.handlers.getMemorySaver = () => true;
  manager.handlers.getSystemMemory = () => ({ free: 100, total: 1000 });
  const slept = manager.checkSleepingTabs(now);
  assert.equal(slept, 1); // yalnızca en eski pasif sekme (a); b sabit, c aktif
  assert.equal(manager.get(a.id).discarded, true);
  assert.equal(manager.get(b.id).discarded, false);
  manager.handlers.getSystemMemory = () => ({ free: 900, total: 1000 });
  assert.equal(manager.checkSleepingTabs(now), 0);
  assert.ok(c && d);
});

test('TabManager checkSleepingTabs sleeps idle unpinned tabs when enabled', () => {
  const { manager } = makeManager();
  const a = manager.create({ url: 'https://a.example.com/' });
  const b = manager.create({ url: 'https://b.example.com/' });
  const c = manager.create({ url: 'https://c.example.com/' });
  manager.togglePin(c.id);
  const now = Date.now();
  for (const tab of manager.tabs.values()) {
    tab.lastActiveAt = now - 20 * 60000;
    tab.loading = false;
  }
  manager.handlers.getTabSleepMinutes = () => 0;
  assert.equal(manager.checkSleepingTabs(now), 0);
  manager.handlers.getTabSleepMinutes = () => 15;
  const slept = manager.checkSleepingTabs(now);
  assert.equal(slept, 2); // a ve b uyur; c aktif+sabit
  assert.equal(manager.get(a.id).discarded, true);
  assert.equal(manager.get(b.id).discarded, true);
  assert.equal(manager.get(c.id).discarded, false);
});
