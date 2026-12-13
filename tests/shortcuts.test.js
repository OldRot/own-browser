'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { shortcutForInput } = require('../src/main/shortcuts');

const key = (overrides) => ({ type: 'keyDown', key: '', control: false, alt: false, meta: false, shift: false, ...overrides });

test('maps browser shortcuts with Ctrl', () => {
  assert.equal(shortcutForInput(key({ key: 'f', control: true })), 'find-in-page');
  assert.equal(shortcutForInput(key({ key: 't', control: true })), 'new-tab');
  assert.equal(shortcutForInput(key({ key: 'T', control: true, shift: true })), 'reopen-closed-tab');
  assert.equal(shortcutForInput(key({ key: 'w', control: true })), 'close-tab');
  assert.equal(shortcutForInput(key({ key: 'r', control: true })), 'reload');
  assert.equal(shortcutForInput(key({ key: 'l', control: true })), 'focus-address');
});

test('maps zoom shortcuts with Ctrl', () => {
  assert.equal(shortcutForInput(key({ key: '=', control: true })), 'zoom-in');
  assert.equal(shortcutForInput(key({ key: '+', control: true, shift: true })), 'zoom-in');
  assert.equal(shortcutForInput(key({ key: '-', control: true })), 'zoom-out');
  assert.equal(shortcutForInput(key({ key: '0', control: true })), 'zoom-reset');
});

test('maps Alt arrow navigation', () => {
  assert.equal(shortcutForInput(key({ key: 'ArrowLeft', alt: true })), 'go-back');
  assert.equal(shortcutForInput(key({ key: 'ArrowRight', alt: true })), 'go-forward');
});

test('ignores plain keys, meta shortcuts and non-keyDown input', () => {
  assert.equal(shortcutForInput(key({ key: 'f' })), null);
  assert.equal(shortcutForInput(key({ key: 'f', meta: true })), null);
  assert.equal(shortcutForInput(key({ key: 'f', control: true, type: 'keyUp' })), null);
  assert.equal(shortcutForInput(null), null);
});
