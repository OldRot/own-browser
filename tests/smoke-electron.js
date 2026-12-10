'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const electron = process.env.OWN_BROWSER_EXECUTABLE || require('electron');

const projectRoot = path.resolve(__dirname, '..');
const port = 19500 + Math.floor(Math.random() * 1000);
const profileDirectory = path.join(os.tmpdir(), `own-browser-smoke-${process.pid}-${Date.now()}`);
const downloadDirectory = path.join(profileDirectory, 'downloads');
const downloadFile = path.join(downloadDirectory, 'smoke-download.txt');

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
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
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    const target = targets.find((item) => item.type === 'page' && item.url.startsWith(urlPrefix));
    if (target) return target;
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

  const result = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('CDP yanıtı zamanında gelmedi')), 10000);
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timeout);
      resolve(message);
    });
    socket.send(JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true }
    }));
  });
  socket.close();
  assert.equal(result.result?.exceptionDetails, undefined, result.result?.exceptionDetails?.text);
  return result.result?.result?.value;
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
  await fs.mkdir(profileDirectory, { recursive: true });
  await fs.mkdir(downloadDirectory, { recursive: true });
  const webServer = http.createServer((request, response) => {
    if (request.url === '/download') {
      response.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="smoke-download.txt"'
      });
      response.end('Own Browser smoke download');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>Smoke Test</title><h1>Local smoke target</h1><a id="download" href="/download" download>Download test file</a>');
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
    await evaluate(shell, 'window.browserAPI.ready()');
    const webTabId = await evaluate(shell, `window.browserAPI.action('new-tab', { url: ${JSON.stringify(webUrl)} }).then((tab) => tab.id)`);
    assert.ok(webTabId, 'Web sekmesi oluşturulamadı');
    const web = await waitForWebTarget(webUrl);
    assert.equal(await evaluate(web, 'typeof window.browserAPI'), 'undefined', 'Web içeriği preload API sızdırmamalı');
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
    assert.equal(await evaluate(shell, "document.activeElement.id"), 'panel-close');
    assert.equal(await evaluate(shell, "document.getElementById('panel').getAttribute('aria-modal')"), 'true');
    assert.equal(await evaluate(shell, "document.getElementById('permissions').getAttribute('aria-expanded')"), 'true');
    assert.equal(await evaluate(shell, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.getElementById('panel').hidden"), true);
    assert.equal(await evaluate(shell, "document.activeElement.id"), 'permissions');
    assert.equal(await evaluate(shell, "document.getElementById('permissions').getAttribute('aria-expanded')"), 'false');

    const shellNavigationResult = await evaluate(shell, `(() => {
      const before = location.href;
      try { location.href = 'https://example.com/should-not-load'; } catch {}
      return { before };
    })()`);
    assert.ok(shellNavigationResult.before.startsWith('app://renderer/'));
    await delay(500);
    assert.ok((await evaluate(shell, 'location.href')).startsWith('app://renderer/'));

    const targetCountBeforeWindowOpen = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())).length;
    await evaluate(shell, "window.open('https://example.com/new-window')");
    await delay(500);
    const targetCountAfterWindowOpen = (await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json())).length;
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
    await delay(250);
    assert.equal(await evaluate(shell, `document.querySelector('[data-tab-id="${tabKeyboardResult.targetId}"]').getAttribute('aria-selected')`), 'true');

    const arrowNavigation = await evaluate(shell, `(() => {
      const tabs = [...document.querySelectorAll('[role="tab"]')];
      const activeIndex = tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
      const nextIndex = (activeIndex + 1) % tabs.length;
      tabs[activeIndex].focus();
      tabs[activeIndex].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      return { activeIndex, nextIndex, nextId: tabs[nextIndex].dataset.tabId };
    })()`);
    await delay(250);
    assert.equal(await evaluate(shell, `document.querySelector('[data-tab-id="${arrowNavigation.nextId}"]').getAttribute('aria-selected')`), 'true');
    assert.equal(await evaluate(shell, 'document.activeElement.dataset.tabId'), arrowNavigation.nextId);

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
    await delay(300);
    const keyboardTabCount = await evaluate(shell, 'window.browserAPI.ready().then((state) => state.tabs.length)');
    assert.ok(keyboardTabCount >= 3, 'Klavye ile geçmiş satırı yeni sekme açmalı');

    await evaluate(shell, "document.getElementById('history').click()");
    assert.equal(await evaluate(shell, `window.browserAPI.action('smoke-crash-tab', { id: ${JSON.stringify(webTabId)} })`), true);
    const recoveredTab = await waitForTabRecovery(shell, webTabId);
    assert.ok(recoveredTab, 'Çöken web sekmesi yeniden oluşturulmadı');

    assert.equal(await evaluate(shell, `window.browserAPI.action('smoke-crash-shell')`), true);
    await delay(1500);
    const targetsAfterShellCrash = await waitForTargets();
    const recoveredShell = targetsAfterShellCrash.find((target) => target.type === 'page' && target.title === 'Own Browser' && target.url.startsWith('app://renderer/'));
    assert.ok(recoveredShell, 'Çöken shell renderer yeniden yüklenmedi');
    const recoveredState = await evaluate(recoveredShell, 'window.browserAPI.ready()');
    assert.ok(recoveredState.tabs.some((tab) => tab.id === webTabId), 'Shell kurtarma sonrası sekme state korunmalı');
    assert.equal(await evaluate(recoveredShell, "document.getElementById('panel').hidden"), false, 'Shell kurtarma sonrası panel görünürlüğü korunmalı');
    assert.equal(await evaluate(recoveredShell, "document.getElementById('panel-title').textContent"), 'Geçmiş', 'Shell kurtarma sonrası panel modu korunmalı');

    assert.equal(stderr.includes('Uncaught'), false, stderr);
    assert.equal(stderr.includes('ERR_FILE_NOT_FOUND'), false, stderr);
    assert.equal(stderr.includes('NotAllowedError'), false, stderr);
    console.log('Electron smoke test OK: shell, paneller ve web renderer kurtarma doğrulandı');
  } finally {
    await terminateProcessTree(child);
    await delay(500);
    await new Promise((resolve) => webServer.close(resolve));
    await fs.rm(profileDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
