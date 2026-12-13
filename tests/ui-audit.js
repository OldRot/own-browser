'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const electron = process.env.OWN_BROWSER_EXECUTABLE || require('electron');

const projectRoot = path.resolve(__dirname, '..');
// Rastgele port aralığı yerine OS'den boş port alınır (bkz. smoke-electron.js).
let port;
const profileDirectory = path.join(os.tmpdir(), `own-browser-ui-audit-${process.pid}-${Date.now()}`);
const outputDirectory = path.join(projectRoot, 'release', 'ui-audit');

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

async function cdp(target, method, params = {}) {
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
      const timeout = setTimeout(() => settle(reject, new Error(`${method} zamanında yanıt vermedi`)), 10000);
      socket.addEventListener('message', (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== 1) return;
        settle(resolve, message);
      });
      socket.addEventListener('error', (event) => settle(reject, event.error || new Error('CDP soketi hatası')), { once: true });
      socket.send(JSON.stringify({ id: 1, method, params }));
    });
    assert.equal(result.error, undefined, result.error?.message);
    return result.result;
  } finally {
    socket.close();
  }
}

// Koşula bağlı polling (smoke-electron.js'teki waitForValue karşılığı):
// geçici CDP/gezinme hatalarında yeniden dener, süre dolunca fail olur.
async function waitForUiValue(target, expression, predicate, { timeout = 10000, interval = 100, label = expression } = {}) {
  const deadline = Date.now() + timeout;
  let lastValue;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const evaluated = await cdp(target, 'Runtime.evaluate', { expression, returnByValue: true });
      lastValue = evaluated?.result?.value;
      lastError = null;
      if (predicate(lastValue)) return lastValue;
    } catch (error) {
      lastError = error;
    }
    await delay(interval);
  }
  throw new Error(`Koşul zamanında sağlanmadı (${label}): son değer=${JSON.stringify(lastValue)}${lastError ? `, son hata=${lastError.message}` : ''}`);
}

async function main() {
  port = await getFreePort();
  await fs.mkdir(profileDirectory, { recursive: true });
  await fs.mkdir(outputDirectory, { recursive: true });
  const args = process.env.OWN_BROWSER_EXECUTABLE
    ? [`--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`]
    : [projectRoot, `--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`];
  const child = spawn(electron, args, {
    cwd: projectRoot,
    env: { ...process.env, OWN_BROWSER_SMOKE_TEST: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    let shell;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      try {
        const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
        shell = targets.find((target) => target.type === 'page' && target.url.startsWith('app://renderer/'));
        if (shell) break;
      } catch {}
      await delay(250);
    }
    assert.ok(shell, 'Shell renderer bulunamadı');

    // Renderer yüklenip ilk durum gelene kadar bekle; erken tıklama dinleyici kayıtlı değilken boşa gider.
    // Süre dolarsa sessizce devam etmek yerine fail ol (eski akışta ready olmasa da tıklama deneniyordu).
    await waitForUiValue(shell, "typeof window.browserAPI !== 'undefined' && document.getElementById('settings') !== null", (value) => value === true, { timeout: 15000, interval: 250, label: 'renderer hazır olmalı (browserAPI + settings)' });
    await cdp(shell, 'Runtime.evaluate', {
      expression: "document.getElementById('permissions').click()",
      returnByValue: true
    });
    const panelDeadline = Date.now() + 5000;
    let panelOpen = false;
    while (Date.now() < panelDeadline) {
      let panelVisible = false;
      try {
        const panel = await cdp(shell, 'Runtime.evaluate', {
          expression: "!document.getElementById('panel').hidden",
          returnByValue: true
        });
        panelVisible = panel?.result?.value === true;
      } catch {
        // Gezinme/preload aralığında geçici hata; tıklama tekrar denenecek.
      }
      if (panelVisible) { panelOpen = true; break; }
      await cdp(shell, 'Runtime.evaluate', {
        expression: "document.getElementById('permissions').click()",
        returnByValue: true
      });
      await delay(250);
    }
    assert.ok(panelOpen, 'Panel zamanında açılmadı');
    // Sabit 800ms yerine panel yerleşimi kararlı olana dek bekle: ölçüm,
    // animasyon/geçiş ortasında yapılırsa genişlik aralığı dışında kalabilir.
    let previousRect = null;
    let stableRect = null;
    const layoutDeadline = Date.now() + 10000;
    while (Date.now() < layoutDeadline) {
      const rectResult = await cdp(shell, 'Runtime.evaluate', {
        expression: "(() => { const r = document.getElementById('panel').getBoundingClientRect(); return { width: r.width, height: r.height }; })()",
        returnByValue: true
      });
      const rect = rectResult?.result?.value;
      if (rect && previousRect && rect.width === previousRect.width && rect.height === previousRect.height) {
        stableRect = rect;
        break;
      }
      previousRect = rect;
      await delay(200);
    }
    assert.ok(stableRect, `Panel yerleşimi zamanında kararlı olmadı: ${JSON.stringify(previousRect)}`);

    const audit = await cdp(shell, 'Runtime.evaluate', {
      expression: `(() => {
        const viewport = { width: innerWidth, height: innerHeight };
        const all = [...document.querySelectorAll('body *')];
        const overflowing = all.filter((element) => {
          const style = getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          const rect = element.getBoundingClientRect();
          return rect.right > viewport.width + 1 || rect.left < -1 || rect.bottom > viewport.height + 1;
        }).map((element) => ({ tag: element.tagName, id: element.id, className: element.className }));
        const panel = document.getElementById('panel').getBoundingClientRect();
        const header = document.querySelector('.shell-header').getBoundingClientRect();
        const focusable = [...document.querySelectorAll('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
          .filter((element) => !element.hidden && element.offsetParent !== null)
          .map((element) => ({ id: element.id, text: element.textContent.trim(), aria: element.getAttribute('aria-label') }));
        return { viewport, overflowing, panel: { x: panel.x, y: panel.y, width: panel.width, height: panel.height }, header: { width: header.width, height: header.height }, focusable };
      })()`,
      returnByValue: true
    });
    const result = audit.result.value;
    console.log(JSON.stringify(result, null, 2));
    assert.deepEqual(result.overflowing, [], 'Viewport dışına taşan UI öğeleri var');
    assert.ok(result.panel.width >= 300 && result.panel.width <= 420);
    assert.ok(result.panel.height > 300);
    assert.equal(result.header.height, 128);

    for (const [name, [expression, expectedHidden]] of Object.entries({
      'shell.png': ["document.getElementById('panel').hidden = true", true],
      'panel.png': ["document.getElementById('permissions').click()", false]
    })) {
      await cdp(shell, 'Runtime.evaluate', { expression, returnByValue: true });
      // Görüntüden önce panelin beklenen durumda olduğunu doğrula; 200ms yalnızca
      // geçiş animasyonunun görüntüyü etkilememesi için ek settle süresidir.
      await waitForUiValue(shell, "document.getElementById('panel').hidden", (value) => value === expectedHidden, { timeout: 5000, label: `${name} öncesi panel.hidden=${expectedHidden} olmalı` });
      await delay(200);
      const screenshot = await cdp(shell, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await fs.writeFile(path.join(outputDirectory, name), Buffer.from(screenshot.data, 'base64'));
    }
    console.log(JSON.stringify(result, null, 2));
    console.log(`UI audit OK: ${outputDirectory}`);
  } finally {
    if (process.platform === 'win32' && child.pid) {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      await new Promise((resolve) => { killer.on('exit', resolve); killer.on('error', resolve); });
    } else {
      child.kill('SIGKILL');
    }
    await fs.rm(profileDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
