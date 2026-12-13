'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const electron = process.env.OWN_BROWSER_EXECUTABLE || require('electron');

const projectRoot = path.resolve(__dirname, '..');
const port = 20500 + Math.floor(Math.random() * 1000);
const profileDirectory = path.join(os.tmpdir(), `own-browser-ui-audit-${process.pid}-${Date.now()}`);
const outputDirectory = path.join(projectRoot, 'release', 'ui-audit');

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function cdp(target, method, params = {}) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const result = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`${method} zamanında yanıt vermedi`)), 10000);
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== 1) return;
      clearTimeout(timeout);
      resolve(message);
    });
    socket.send(JSON.stringify({ id: 1, method, params }));
  });
  socket.close();
  assert.equal(result.error, undefined, result.error?.message);
  return result.result;
}

async function main() {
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
    const readyDeadline = Date.now() + 15000;
    while (Date.now() < readyDeadline) {
      const ready = await cdp(shell, 'Runtime.evaluate', {
        expression: "typeof window.browserAPI !== 'undefined' && document.getElementById('settings') !== null",
        returnByValue: true
      });
      if (ready.result.value) break;
      await delay(250);
    }
    await cdp(shell, 'Runtime.evaluate', {
      expression: "document.getElementById('permissions').click()",
      returnByValue: true
    });
    const panelDeadline = Date.now() + 5000;
    while (Date.now() < panelDeadline) {
      const panel = await cdp(shell, 'Runtime.evaluate', {
        expression: "!document.getElementById('panel').hidden",
        returnByValue: true
      });
      if (panel.result.value) break;
      await cdp(shell, 'Runtime.evaluate', {
        expression: "document.getElementById('permissions').click()",
        returnByValue: true
      });
      await delay(250);
    }
    await delay(800);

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

    for (const [name, expression] of Object.entries({
      'shell.png': "document.getElementById('panel').hidden = true",
      'panel.png': "document.getElementById('permissions').click()"
    })) {
      await cdp(shell, 'Runtime.evaluate', { expression, returnByValue: true });
      await delay(200);
      const screenshot = await cdp(shell, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      await fs.writeFile(path.join(outputDirectory, name), Buffer.from(screenshot.data, 'base64'));
    }
    console.log(JSON.stringify(result, null, 2));
    console.log(`UI audit OK: ${outputDirectory}`);
  } finally {
    if (process.platform === 'win32' && child.pid) {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      await new Promise((resolve) => killer.on('exit', resolve));
    } else {
      child.kill('SIGKILL');
    }
    await delay(500);
    await fs.rm(profileDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
