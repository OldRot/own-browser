'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let getCurrentFuseWire;
let FuseV1Options;
let FuseState;
try {
  ({ getCurrentFuseWire, FuseV1Options } = require('@electron/fuses'));
  ({ FuseState } = require('@electron/fuses/dist/constants'));
} catch (error) {
  console.error('`@electron/fuses` yüklenemedi; bağımlılıkların kurulu olduğundan emin olun (npm ci). Paket doğrudan devDependency değildir, electron-builder üzerinden dolaylı gelir.');
  console.error(error);
  process.exit(1);
}

const executable = process.argv[2] || path.join(__dirname, '..', 'release', 'win-unpacked', 'Own Browser.exe');
const expected = {
  [FuseV1Options.RunAsNode]: FuseState.DISABLE,
  [FuseV1Options.EnableCookieEncryption]: FuseState.ENABLE,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: FuseState.DISABLE,
  [FuseV1Options.EnableNodeCliInspectArguments]: FuseState.DISABLE,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: FuseState.ENABLE,
  [FuseV1Options.OnlyLoadAppFromAsar]: FuseState.ENABLE,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: FuseState.DISABLE
};

async function main() {
  // Paketlenmemiş ortamda ham ENOENT yığını yerine açık, eyleme dönük mesaj ver.
  assert.ok(
    fs.existsSync(executable),
    `Paketlenmiş exe bulunamadı: ${executable} — önce "npm run dist" çalıştırın`
  );
  const wire = await getCurrentFuseWire(executable);
  for (const [option, state] of Object.entries(expected)) {
    assert.equal(wire[option], state, `${FuseV1Options[option]} fuse değeri beklenenden farklı`);
  }
  console.log('Electron fuses doğrulandı:', Object.keys(expected).map((key) => FuseV1Options[key]).join(', '));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
