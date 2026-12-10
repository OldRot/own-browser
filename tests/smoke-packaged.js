'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const executable = path.join(projectRoot, 'release', 'win-unpacked', 'Own Browser.exe');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: projectRoot, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${command} ${args.join(' ')} başarısız oldu`);
}

function main() {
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
