'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { getUpdateState, shouldEnableUpdates } = require('../src/main/updater');

test('updates stay disabled when unpackaged (dev runs)', () => {
  assert.equal(shouldEnableUpdates({ isPackaged: false, platform: 'win32' }), false);
  assert.equal(shouldEnableUpdates({ platform: 'win32' }), false);
  assert.equal(getUpdateState({ isPackaged: false }).reason, 'unpackaged');
});

test('updates are enabled only for packaged Windows builds', () => {
  assert.equal(shouldEnableUpdates({ isPackaged: true, platform: 'win32' }), true);
  assert.equal(getUpdateState({ isPackaged: true, platform: 'win32' }).reason, 'packaged-win32');
  assert.equal(shouldEnableUpdates({ isPackaged: true, platform: 'linux' }), false);
  assert.equal(shouldEnableUpdates({ isPackaged: true, platform: 'darwin' }), false);
  assert.equal(getUpdateState({ isPackaged: true, platform: 'linux' }).reason, 'unsupported-platform:linux');
});
