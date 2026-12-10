'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  optionalTitle,
  optionalUrl,
  requireId,
  requireOrigin,
  requirePermission,
  requireString
} = require('../src/main/ipc-validation');

test('requireString rejects non-strings, empty values and oversized values', () => {
  assert.equal(requireString(' value ', 'Alan'), 'value');
  assert.throws(() => requireString(42, 'Alan'), /metin olmalı/);
  assert.throws(() => requireString('  ', 'Alan'), /boş olamaz/);
  assert.throws(() => requireString('x'.repeat(5000), 'Alan'), /çok uzun/);
});

test('requireId bounds identifiers', () => {
  assert.equal(requireId(' tab-1 '), 'tab-1');
  assert.throws(() => requireId(''), /boş olamaz/);
  assert.throws(() => requireId('x'.repeat(129)), /çok uzun/);
});

test('requireOrigin accepts only canonical HTTP origins', () => {
  assert.equal(requireOrigin('https://example.com'), 'https://example.com');
  assert.equal(requireOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.throws(() => requireOrigin('file:///tmp'), /Geçersiz origin/);
  assert.throws(() => requireOrigin('javascript:alert(1)'), /Geçersiz origin/);
  assert.throws(() => requireOrigin('https://example.com/path'), /Geçersiz origin/);
});

test('requirePermission accepts bounded permission identifiers', () => {
  assert.equal(requirePermission('media:video'), 'media:video');
  assert.throws(() => requirePermission('media video'), /Geçersiz izin/);
  assert.throws(() => requirePermission('x'.repeat(129)), /çok uzun/);
});

test('optional URL and title helpers preserve empty optional values', () => {
  assert.equal(optionalUrl(undefined), undefined);
  assert.equal(optionalUrl(' https://example.com '), 'https://example.com');
  assert.equal(optionalTitle(null), '');
  assert.equal(optionalTitle(' Title '), 'Title');
});
