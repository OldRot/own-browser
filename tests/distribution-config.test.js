'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('distribution config publishes to GitHub and can build store package', () => {
  assert.deepEqual(pkg.build.publish, [
    { provider: 'github', owner: 'OldRot', repo: 'own-browser', releaseType: 'release' }
  ]);
  assert.equal(pkg.scripts['dist:installer'], 'electron-builder');
  assert.equal(pkg.scripts['dist:msix'], 'electron-builder --win appx');
  assert.equal(typeof pkg.build.appx?.applicationId, 'string');
  assert.equal(typeof pkg.build.appx?.identityName, 'string');
  assert.equal(pkg.build.electronFuses.onlyLoadAppFromAsar, true);
});

test('CI workflows exist for release and store package builds', () => {
  const release = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  assert.match(release, /tags:/);
  assert.match(release, /electron-builder --win --publish always/);
  const store = fs.readFileSync(path.join(root, '.github/workflows/store-msix.yml'), 'utf8');
  assert.match(store, /workflow_dispatch/);
  assert.match(store, /dist:msix/);
  assert.match(store, /upload-artifact/);
});
