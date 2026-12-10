'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');
const { FuseState } = require('@electron/fuses/dist/constants');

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
