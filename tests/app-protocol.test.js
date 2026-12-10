'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveRendererAsset } = require('../src/main/app-protocol');

test('resolveRendererAsset permits only the bundled renderer assets', () => {
  assert.equal(resolveRendererAsset('app://renderer/index.html'), 'index.html');
  assert.equal(resolveRendererAsset('app://renderer/styles.css'), 'styles.css');
  assert.equal(resolveRendererAsset('app://renderer/renderer.js'), 'renderer.js');
});

test('resolveRendererAsset rejects traversal, other hosts and schemes', () => {
  assert.equal(resolveRendererAsset('app://renderer/../main/main.js'), null);
  assert.equal(resolveRendererAsset('app://renderer/%2e%2e/main/main.js'), null);
  assert.equal(resolveRendererAsset('app://other/index.html'), null);
  assert.equal(resolveRendererAsset('file:///C:/secret.txt'), null);
  assert.equal(resolveRendererAsset('https://example.com/index.html'), null);
});
