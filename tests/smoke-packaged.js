'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const executable = path.join(projectRoot, 'release', 'win-unpacked', 'Own Browser.exe');

function run(command, args, options = {}) {
  // Alt süreçlerin sonsuza dek asılı kalması yerine üst sınır; aşımda net mesaj.
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: 'inherit', timeout: 10 * 60 * 1000, ...options });
  if (result.error?.code === 'ETIMEDOUT') {
    assert.fail(`${command} ${args.join(' ')} zaman aşımına uğradı (10 dk)`);
  }
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} başarısız oldu`);
}

function main() {
  // Exe yokken alt adımların genel "başarısız oldu" hatasıyla değil, doğrudan
  // eksik artefakt mesajıyla bitmesi için ön kontrol.
  assert.ok(
    fs.existsSync(executable),
    `Paketlenmiş exe bulunamadı: ${executable} — önce "npm run dist" çalıştırın`
  );
  run(process.execPath, [path.join(__dirname, 'verify-fuses.js'), executable]);
  run(process.execPath, [path.join(__dirname, 'smoke-electron.js')], {
    env: { ...process.env, OWN_BROWSER_EXECUTABLE: executable }
  });
  run(process.execPath, [path.join(__dirname, 'ui-audit.js')], {
    env: { ...process.env, OWN_BROWSER_EXECUTABLE: executable }
  });
  console.log('Packaged uygulama doğrulaması OK: fuses, gerçek exe smoke ve UI audit geçti');
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
