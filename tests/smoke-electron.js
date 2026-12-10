'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const electron = process.env.OWN_BROWSER_EXECUTABLE || require('electron');

const projectRoot = path.resolve(__dirname, '..');
const port = 19500 + Math.floor(Math.random() * 1000);
const profileDirectory = path.join(os.tmpdir(), `own-browser-smoke-${process.pid}-${Date.now()}`);

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForTargets(timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const hasShell = targets.some((target) => target.type === 'page' && target.title === 'Own Browser');
      const hasWebPage = targets.some((target) => target.type === 'page' && target.url.startsWith('https://'));
      if (hasShell && hasWebPage) return targets;
    } catch {
      // Electron is still starting.
    }
    await delay(250);
  }
  throw new Error('Electron DevTools hedefleri zamanında hazır olmadı');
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
    if (lastState?.recoveryCount > 0 && !lastState.crashed && !lastState.loading) return lastState;
    await delay(250);
  }
  throw new Error(`Çöken web sekmesi yeniden oluşturulmadı: ${JSON.stringify(lastState)}`);
}

async function main() {
  await fs.mkdir(profileDirectory, { recursive: true });
  const executableArguments = process.env.OWN_BROWSER_EXECUTABLE
    ? [`--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`]
    : [projectRoot, `--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`];
  const child = spawn(electron, executableArguments, {
    cwd: projectRoot,
    env: { ...process.env, OWN_BROWSER_SMOKE_TEST: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });

  try {
    let targets = await waitForTargets();
    const shell = targets.find((target) => target.title === 'Own Browser');
    const web = targets.find((target) => target.type === 'page' && target.url.startsWith('https://'));
    assert.ok(shell, 'Own Browser shell hedefi bulunamadı');
    assert.ok(web, 'Web sekmesi hedefi bulunamadı');
    await evaluate(shell, 'window.browserAPI.ready()');

    const downloadPanelState = await evaluate(shell, "document.getElementById('downloads').click(); document.getElementById('panel-title').textContent");
    assert.equal(downloadPanelState, 'İndirmeler');
    const permissionPanelState = await evaluate(shell, "document.getElementById('permissions').click(); document.getElementById('panel-title').textContent");
    assert.equal(permissionPanelState, 'Site izinleri');
    assert.equal(await evaluate(shell, "document.getElementById('panel').hidden"), false);

    const webTabId = await evaluate(shell, "window.browserAPI.ready().then((state) => state.tabs.find((tab) => tab.url.startsWith('https://'))?.id || null)");
    assert.ok(webTabId, 'Web sekmesi kimliği alınamadı');
    assert.equal(await evaluate(shell, `window.browserAPI.action('smoke-crash-tab', { id: ${JSON.stringify(webTabId)} })`), true);
    const recoveredTab = await waitForTabRecovery(shell, webTabId);
    assert.ok(recoveredTab, 'Çöken web sekmesi yeniden oluşturulmadı');

    assert.equal(stderr.includes('Uncaught'), false, stderr);
    console.log('Electron smoke test OK: shell, paneller ve web renderer kurtarma doğrulandı');
  } finally {
    child.kill();
    await delay(1000);
    await fs.rm(profileDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
