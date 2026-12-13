'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const electron = process.env.OWN_BROWSER_EXECUTABLE || require('electron');

const projectRoot = path.resolve(__dirname, '..');
// Rastgele port aralığı yerine OS'den boş port alınır; paralel çalışan
// smoke/ui-audit örnekleri arasında çakışma olmaz. Port, main() spawn öncesi atar.
let port;
const profileDirectory = path.join(os.tmpdir(), `own-browser-smoke-${process.pid}-${Date.now()}`);
const downloadDirectory = path.join(profileDirectory, 'downloads');
const downloadFile = path.join(downloadDirectory, 'smoke-download.txt');

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const freePort = server.address().port;
      server.close(() => resolve(freePort));
    });
  });
}

async function waitForTargets(timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const hasShell = targets.some((target) => target.type === 'page' && target.title === 'Own Browser' && target.url.startsWith('app://renderer/'));
      if (hasShell) return targets;
    } catch {
      // Electron is still starting.
    }
    await delay(250);
  }
  throw new Error('Electron DevTools hedefleri zamanında hazır olmadı');
}

async function waitForWebTarget(urlPrefix, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const target = targets.find((item) => item.type === 'page' && item.url.startsWith(urlPrefix));
      if (target) return target;
    } catch {
      // Electron henüz dinlemiyor ya da hedef listesi geçici olarak yok.
    }
    await delay(250);
  }
  throw new Error(`Web hedefi bulunamadı: ${urlPrefix}`);
}

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  try {
    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const settle = (callback, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        callback(value);
      };
      const timeout = setTimeout(() => settle(reject, new Error('CDP yanıtı zamanında gelmedi')), 10000);
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        settle(resolve, message);
      });
      socket.addEventListener('error', (event) => settle(reject, event.error || new Error('CDP soketi hatası')), { once: true });
      socket.send(JSON.stringify({
        id: 1,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true }
      }));
    });
    assert.equal(result.result?.exceptionDetails, undefined, result.result?.exceptionDetails?.text);
    return result.result?.result?.value;
  } finally {
    // Zaman aşımı/hata yolunda da soket kapanır; açık soket süreci askıda bırakmasın.
    socket.close();
  }
}

async function waitForTabRecovery(shell, tabId, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let lastState = null;
  while (Date.now() < deadline) {
    lastState = await evaluate(shell, `window.browserAPI.ready().then((state) => state.tabs.find((tab) => tab.id === ${JSON.stringify(tabId)}) || null)`);
    if (lastState?.recoveryCount > 0 && !lastState.recovering && !lastState.loading) return lastState;
    await delay(250);
  }
  throw new Error(`Çöken web sekmesi yeniden oluşturulmadı: ${JSON.stringify(lastState)}`);
}

async function waitForTabState(shell, tabId, predicate, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let lastState = null;
  while (Date.now() < deadline) {
    lastState = await evaluate(shell, `window.browserAPI.ready().then((state) => state.tabs.find((tab) => tab.id === ${JSON.stringify(tabId)}) || null)`);
    if (lastState && predicate(lastState)) return lastState;
    await delay(250);
  }
  throw new Error(`Sekme durumu zamanında hazır olmadı: ${JSON.stringify(lastState)}`);
}

// Sabit delay yerine koşula bağlı polling: ifade, hedef koşul sağlanana kadar
// tekrar değerlendirilir. Sayfa gezinirken/hazırlanırken oluşan geçici
// evaluate hataları yutulur; süre dolarsa son değer ve son hatayla fail olur.
async function waitForValue(target, expression, predicate, { timeout = 10000, interval = 100, label = expression } = {}) {
  const deadline = Date.now() + timeout;
  let lastValue;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      lastValue = await evaluate(target, expression);
      lastError = null;
      if (predicate(lastValue)) return lastValue;
    } catch (error) {
      lastError = error;
    }
    await delay(interval);
  }
  throw new Error(`Koşul zamanında sağlanmadı (${label}): son değer=${JSON.stringify(lastValue)}${lastError ? `, son hata=${lastError.message}` : ''}`);
}

async function terminateProcessTree(child) {
  if (!child.pid || child.killed) return;
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      killer.on('exit', resolve);
      killer.on('error', resolve);
    });
  } else {
    child.kill('SIGKILL');
  }
}

async function main() {
  port = await getFreePort();
  await fs.mkdir(profileDirectory, { recursive: true });
  await fs.mkdir(downloadDirectory, { recursive: true });
  let missingRequests = 0;
  const webServer = http.createServer((request, response) => {
    if (request.url === '/missing') {
      missingRequests += 1;
      if (missingRequests === 1) {
        response.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end('<title>Not Found</title>Not here');
      } else {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end('<!doctype html><title>Recovered</title><h1>Now it works</h1>');
      }
      return;
    }
    if (request.url === '/download') {
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="smoke-download.txt"'
      });
      response.end('Own Browser smoke download');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Smoke Test</title><h1>Local smoke target UniqueFindToken</h1><p>Another UniqueFindToken occurrence</p><a id="download" href="/download" download>Download test file</a>');
  });
  await new Promise((resolve, reject) => {
    webServer.once('error', reject);
    webServer.listen(0, '127.0.0.1', resolve);
  });
  const webAddress = webServer.address();
  const webUrl = `http://127.0.0.1:${webAddress.port}/`;
  const executableArguments = process.env.OWN_BROWSER_EXECUTABLE
    ? [`--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`]
    : [projectRoot, `--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`];
  const child = spawn(electron, executableArguments, {
    cwd: projectRoot,
    env: {
      ...process.env,
      OWN_BROWSER_SMOKE_TEST: '1',
      OWN_BROWSER_SMOKE_DOWNLOAD_PATH: downloadDirectory
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  try {
    let targets = await waitForTargets();
    const shell = targets.find((target) => target.type === 'page' && target.title === 'Own Browser' && target.url.startsWith('app://renderer/'));
    assert.ok(shell, 'Own Browser shell hedefi bulunamadı');
    // Hedef listede görünse bile preload enjekte edilmemiş olabilir; hazır olana kadar bekle.
    await waitForValue(shell, "typeof window.browserAPI !== 'undefined'", (value) => value === true, { timeout: 15000, label: 'browserAPI preload hazır olmalı' });
    await evaluate(shell, 'window.browserAPI.ready()');
    const webTabId = await evaluate(shell, `window.browserAPI.action('new-tab', { url: ${JSON.stringify(webUrl)} }).then((tab) => tab.id)`);
    assert.ok(webTabId, 'Web sekmesi oluşturulamadı');
    const web = await waitForWebTarget(webUrl);
    assert.equal(await evaluate(web, 'typeof window.browserAPI'), 'undefined', 'Web içeriği preload API sızdırmamalı');
    const appFetchResult = await evaluate(web, "fetch('app://renderer/renderer.js').then(async (r) => 'ok:' + r.status + ':' + (await r.text()).length).catch(() => 'blocked')", 10000).catch(() => 'blocked');
    assert.equal(appFetchResult, 'blocked', 'Web içeriği app:// shell kaynağını okuyamamalı');
    // Hedef, sayfa DOM'u kurulmadan listeye girebilir; tıklanabilir öğeyi bekle.
    await waitForValue(web, "document.getElementById('download') !== null", (value) => value === true, { label: 'download öğesi DOMda olmalı' });
    await evaluate(web, "document.getElementById('download').click()");

    let completedDownload = null;
    const downloadDeadline = Date.now() + 10000;
    while (Date.now() < downloadDeadline) {
      const downloads = await evaluate(shell, 'window.browserAPI.ready().then((state) => state.downloads)');
      completedDownload = downloads.find((item) => item.state === 'completed' && item.filename === 'smoke-download.txt');
      if (completedDownload) break;
      await delay(250);
    }
    assert.ok(completedDownload, 'Gerçek indirme completed durumuna ulaşmadı');
    assert.equal(completedDownload.receivedBytes, Buffer.byteLength('Own Browser smoke download'));
    assert.equal(completedDownload.totalBytes, Buffer.byteLength('Own Browser smoke download'));
    assert.equal(await fs.readFile(downloadFile, 'utf8'), 'Own Browser smoke download');

    const downloadPanelState = await evaluate(shell, "document.getElementById('downloads').click(); document.getElementById('panel-title').textContent");
    assert.equal(downloadPanelState, 'İndirmeler');
    const permissionPanelState = await evaluate(shell, "document.getElementById('permissions').click(); document.getElementById('panel-title').textContent");
    assert.equal(permissionPanelState, 'Site izinleri');
    assert.equal(await evaluate(shell, "document.getElementById('panel').hidden"), false);
    assert.equal(await evaluate(shell, "document.getElementById('security-mark').textContent"), '◇');
    assert.equal(await evaluate(shell, "document.getElementById('panel').getAttribute('role')"), 'dialog');
    assert.equal(await waitForValue(shell, "document.activeElement.id", (value) => value === 'panel-close', { timeout: 5000, label: 'odak panel-close olmalı' }), 'panel-close');
    assert.equal(await evaluate(shell, "document.getElementById('panel').getAttribute('aria-modal')"), 'true');
    assert.equal(await evaluate(shell, "document.getElementById('permissions').getAttribute('aria-expanded')"), 'true');
    assert.equal(await evaluate(shell, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.getElementById('panel').hidden"), true);
    assert.equal(await waitForValue(shell, "document.activeElement.id", (value) => value === 'permissions', { timeout: 5000, label: 'Escape sonrası odak permissions dönmeli' }), 'permissions');
    assert.equal(await evaluate(shell, "document.getElementById('permissions').getAttribute('aria-expanded')"), 'false');

    const shellNavigationResult = await evaluate(shell, `(() => {
      const before = location.href;
      try { location.href = 'https://example.com/should-not-load'; } catch {}
      return { before };
    })()`);
    assert.ok(shellNavigationResult.before.startsWith('app://renderer/'));
    // Negatif kontrol: tek anlık okuma yerine 1 sn boyunca aralıklı gözlemle;
    // gezinme gerçekten olsaydı bu pencerede yakalanırdı.
    let hrefAfterNavigationAttempt = shellNavigationResult.before;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await delay(100);
      try {
        hrefAfterNavigationAttempt = await evaluate(shell, 'location.href');
      } catch {
        // Kısa süreli gezinme sırasında evaluate hata verebilir; ihlal sayılır.
        hrefAfterNavigationAttempt = '';
      }
      if (!hrefAfterNavigationAttempt.startsWith('app://renderer/')) break;
    }
    assert.ok(hrefAfterNavigationAttempt.startsWith('app://renderer/'));

    const targetCountBeforeWindowOpen = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())).length;
    await evaluate(shell, "window.open('https://example.com/new-window')");
    let targetCountAfterWindowOpen = targetCountBeforeWindowOpen;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await delay(100);
      try {
        targetCountAfterWindowOpen = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())).length;
      } catch {
        continue;
      }
      if (targetCountAfterWindowOpen !== targetCountBeforeWindowOpen) break;
    }
    assert.equal(targetCountAfterWindowOpen, targetCountBeforeWindowOpen, 'Shell yeni pencere açmamalı');

    const tabKeyboardResult = await evaluate(shell, `(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      if (tabs.length < 2) return { ok: false, count: tabs.length };
      const before = tabs[0].getAttribute('aria-selected');
      const target = before === 'true' ? tabs[1] : tabs[0];
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return { ok: true, count: tabs.length, before, targetId: target.dataset.tabId };
    })()`);
    assert.equal(tabKeyboardResult.ok, true);
    assert.ok(tabKeyboardResult.count >= 2);
    // activate-tab IPC + state yayını asenkron; tek seferlik delay yerine koşulu bekle.
    assert.equal(await waitForValue(shell, `document.querySelector('[data-tab-id="${tabKeyboardResult.targetId}"]')?.getAttribute('aria-selected')`, (value) => value === 'true', { label: 'Enter ile hedef sekme seçilmeli' }), 'true');

    const arrowNavigation = await evaluate(shell, `(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      const activeIndex = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
      const nextIndex = (activeIndex + 1) % tabs.length;
      tabs[activeIndex].focus();
      tabs[activeIndex].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return { activeIndex, nextIndex, nextId: tabs[nextIndex].dataset.tabId };
    })()`);
    // Flake kökü: ArrowRight işleyicisi odağı, activate-tab IPC dönüşünde gelen
    // state render'ında (pendingTabFocus) uygular; sabit 250ms bekleme + iki ayrı
    // evaluate, ara bir render'ın odaklı düğümü yok edip odağı body'e düşürdüğü
    // pencereye rastlayabilıyordu. Artık iki koşul tek evaluate içinde atomik
    // okunur ve odak uygulanır uygulanmaz sık polling ile yakalanır.
    const arrowState = await waitForValue(shell, `(() => {
      const target = document.querySelector('[data-tab-id="${arrowNavigation.nextId}"]');
      return {
        selected: target?.getAttribute('aria-selected') ?? null,
        focusedId: document.activeElement?.dataset?.tabId ?? null
      };
    })()`, (value) => value?.selected === 'true' && value?.focusedId === arrowNavigation.nextId, { timeout: 10000, interval: 75, label: 'ArrowRight sonrası seçim ve odak hedef sekmede olmalı' });
    assert.equal(arrowState.selected, 'true');
    assert.equal(arrowState.focusedId, arrowNavigation.nextId);

    const focusCycle = await evaluate(shell, `(() => {
      document.getElementById('history').click();
      const clear = document.getElementById('clear-history');
      if (clear.hidden) return { ok: false, reason: 'clear-hidden' };
      clear.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      return { ok: document.activeElement.id === 'panel-close', activeId: document.activeElement.id };
    })()`);
    assert.equal(focusCycle.ok, true, JSON.stringify(focusCycle));

    const historyEntries = await evaluate(shell, "window.browserAPI.action('get-history')");
    assert.ok(historyEntries.some((entry) => entry.url === webUrl && entry.title === 'Smoke Test'), 'Geçmiş gerçek başlığı doğru URL ile kaydetmeli');

    // HTTP 404 → hata sayfası, geçmişe yazılmama, retry ile gerçek hedefe dönüş
    const missingUrl = `${webUrl}missing`;
    const errorTabId = await evaluate(shell, `window.browserAPI.action('new-tab', { url: ${JSON.stringify(missingUrl)} }).then((tab) => tab.id)`);
    const errorTab = await waitForTabState(shell, errorTabId, (tab) => tab.errorUrl === missingUrl && !tab.loading);
    assert.equal(errorTab.url, missingUrl);
    const historyAfter404 = await evaluate(shell, "window.browserAPI.action('get-history')");
    assert.equal(historyAfter404.some((entry) => entry.url === missingUrl), false, 'Hata navigasyonu geçmişe yazılmamalı');
    assert.equal(await evaluate(shell, `window.browserAPI.action('reload', { id: ${JSON.stringify(errorTabId)} })`), true);
    const recoveredErrorTab = await waitForTabState(shell, errorTabId, (tab) => tab.url === missingUrl && !tab.errorUrl && !tab.loading);
    assert.equal(recoveredErrorTab.url, missingUrl);

    // Bağlantı reddi → hata sayfası
    const refusedUrl = 'http://127.0.0.1:1/';
    const refusedTabId = await evaluate(shell, `window.browserAPI.action('new-tab', { url: ${JSON.stringify(refusedUrl)} }).then((tab) => tab.id)`);
    const refusedTab = await waitForTabState(shell, refusedTabId, (tab) => tab.errorUrl === refusedUrl && !tab.loading);
    assert.equal(refusedTab.url, refusedUrl);

    // Sayfada bul: Ctrl+F akışı ve eşleşme sayacı
    await evaluate(shell, `window.browserAPI.action('activate-tab', { id: ${JSON.stringify(webTabId)} })`);
    // activate-tab IPC ile main state'de aktif sekme değişene kadar find girdisini
    // tetikleme; aksi hâlde find yanlış sekmeye gider ve sayaç hiç güncellenmez.
    await waitForValue(shell, 'window.browserAPI.ready().then((state) => state.activeId)', (value) => value === webTabId, { timeout: 10000, label: 'find öncesi web sekmesi aktif olmalı' });
    await evaluate(shell, "(() => { const input = document.getElementById('find-input'); document.getElementById('findbar').hidden = false; input.value = 'UniqueFindToken'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
    let findCount = '';
    const findDeadline = Date.now() + 8000;
    while (Date.now() < findDeadline) {
      findCount = await evaluate(shell, "document.getElementById('find-count').textContent");
      if (/^[1-9]\d*\/\d+$/.test(findCount)) break;
      await delay(250);
    }
    assert.match(findCount, /^[1-9]\d*\/\d+$/, `Sayfada bul eşleşme sayacı güncellenmeli: ${findCount}`);
    assert.equal(await evaluate(shell, `window.browserAPI.action('stop-find-in-page', { id: ${JSON.stringify(webTabId)} })`), true);

    // Zoom: artır / sıfırla
    const zoomedLevel = await evaluate(shell, `window.browserAPI.action('zoom-in', { id: ${JSON.stringify(webTabId)} })`);
    assert.ok(zoomedLevel > 0, 'Yakınlaştırma seviyesi artmalı');
    assert.equal(await evaluate(shell, `window.browserAPI.action('zoom-reset', { id: ${JSON.stringify(webTabId)} })`), 0);

    // Ayarlar: arama motoru + tema kalıcılığı ve tema uygulanması
    const updatedSettings = await evaluate(shell, "window.browserAPI.action('update-settings', { searchEngine: 'duckduckgo', theme: 'light' })");
    assert.equal(updatedSettings.searchEngine, 'duckduckgo');
    assert.equal(updatedSettings.theme, 'light');
    let appliedTheme = '';
    const themeDeadline = Date.now() + 5000;
    while (Date.now() < themeDeadline) {
      appliedTheme = await evaluate(shell, "document.documentElement.dataset.theme");
      if (appliedTheme === 'light') break;
      await delay(200);
    }
    assert.equal(appliedTheme, 'light');
    await evaluate(shell, "window.browserAPI.action('update-settings', { searchEngine: 'google', theme: 'dark' })");
    // Light temada polling var, dark dönüşte de aynı koşula bağlı bekleme kullan.
    assert.equal(await waitForValue(shell, "document.documentElement.dataset.theme", (value) => value === 'dark', { timeout: 5000, label: 'dark tema uygulanmalı' }), 'dark');

    // Kapalı sekmeyi yeniden açma
    const tempTabId = await evaluate(shell, `window.browserAPI.action('new-tab', { url: ${JSON.stringify(webUrl)} }).then((tab) => tab.id)`);
    assert.equal(await evaluate(shell, `window.browserAPI.action('close-tab', { id: ${JSON.stringify(tempTabId)} })`), true);
    const reopenedTab = await evaluate(shell, "window.browserAPI.action('reopen-closed-tab')");
    assert.ok(reopenedTab, 'Kapalı sekme yeniden açılmalı');
    assert.equal(reopenedTab.url, webUrl);

    const tabCountBeforeLibraryKeyboard = await evaluate(shell, 'window.browserAPI.ready().then((state) => state.tabs.length)');
    const libraryKeyboardResult = await evaluate(shell, `(() => {
      document.getElementById('history').click();
      const row = document.querySelector('#panel-list .panel-item');
      if (!row) return { ok: false };
      row.focus();
      row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
      return { ok: true, role: row.getAttribute('role'), tabIndex: row.tabIndex };
    })()`);
    assert.equal(libraryKeyboardResult.ok, true);
    assert.equal(libraryKeyboardResult.role, 'button');
    assert.equal(libraryKeyboardResult.tabIndex, 0);
    // Yeni sekme IPC ile asenkron açılır; önceki sayıya göre artış bekle (sabit delay yok).
    const keyboardTabCount = await waitForValue(shell, 'window.browserAPI.ready().then((state) => state.tabs.length)', (value) => typeof value === 'number' && value > tabCountBeforeLibraryKeyboard, { timeout: 10000, label: 'klavye ile yeni sekme açılmalı' });
    assert.ok(keyboardTabCount >= 3, 'Klavye ile geçmiş satırı yeni sekme açmalı');
    assert.ok(keyboardTabCount > tabCountBeforeLibraryKeyboard, 'Sekme sayısı klavye etkileşimiyle artmalı');

    await evaluate(shell, "document.getElementById('history').click()");
    assert.equal(await evaluate(shell, `window.browserAPI.action('smoke-crash-tab', { id: ${JSON.stringify(webTabId)} })`), true);
    const recoveredTab = await waitForTabRecovery(shell, webTabId);
    assert.ok(recoveredTab, 'Çöken web sekmesi yeniden oluşturulmadı');

    assert.equal(await evaluate(shell, `window.browserAPI.action('smoke-crash-shell')`), true);
    // Sabit 1500ms yerine: hedef yeniden gelip ready() web sekmesini içeren state
    // dönene kadar polling. Çökme/gezinme sırasında evaluate hataları yutulur;
    // aksi hâlde ölü hedefe erken evaluate yarışı hataya yol açardı.
    let recoveredShell = null;
    let recoveredState = null;
    const shellRecoveryDeadline = Date.now() + 30000;
    let lastRecoveryError = null;
    while (Date.now() < shellRecoveryDeadline && !recoveredState) {
      try {
        const targetsAfterShellCrash = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
        const candidate = targetsAfterShellCrash.find((target) => target.type === 'page' && target.title === 'Own Browser' && target.url.startsWith('app://renderer/'));
        if (candidate) {
          recoveredShell = candidate;
          const state = await evaluate(candidate, 'window.browserAPI.ready()');
          if (state?.tabs?.some((tab) => tab.id === webTabId)) recoveredState = state;
        }
      } catch (error) {
        lastRecoveryError = error;
      }
      if (!recoveredState) await delay(250);
    }
    assert.ok(recoveredShell, `Çöken shell renderer yeniden yüklenmedi${lastRecoveryError ? `: ${lastRecoveryError.message}` : ''}`);
    assert.ok(recoveredState, 'Shell kurtarma sonrası sekme state zamanında hazır olmadı');
    assert.ok(recoveredState.tabs.some((tab) => tab.id === webTabId), 'Shell kurtarma sonrası sekme state korunmalı');
    assert.equal(await waitForValue(recoveredShell, "document.getElementById('panel').hidden", (value) => value === false, { timeout: 10000, label: 'kurtarma sonrası panel görünür olmalı' }), false, 'Shell kurtarma sonrası panel görünürlüğü korunmalı');
    assert.equal(await waitForValue(recoveredShell, "document.getElementById('panel-title').textContent", (value) => value === 'Geçmiş', { timeout: 10000, label: 'kurtarma sonrası panel başlığı Geçmiş olmalı' }), 'Geçmiş', 'Shell kurtarma sonrası panel modu korunmalı');

    assert.equal(stderr.includes('Uncaught'), false, stderr);
    assert.equal(stderr.includes('ERR_FILE_NOT_FOUND'), false, stderr);
    assert.equal(stderr.includes('NotAllowedError'), false, stderr);
    console.log('Electron smoke test OK: shell, paneller ve web renderer kurtarma doğrulandı');
  } finally {
    await terminateProcessTree(child);
    await new Promise((resolve) => webServer.close(resolve));
    // Windows'ta süreç kapanışı sonrası dosya kilitleri gecikebilir; sabit delay
    // yerine rm'in kendi yeniden denemesi kullanılır.
    await fs.rm(profileDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
