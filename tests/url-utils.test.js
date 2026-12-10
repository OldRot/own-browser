'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowedUrl, isSafeExternalProtocol, looksLikeUrl, normalizeInput, sanitizeTitle } = require('../src/main/url-utils');

test('normalizeInput accepts full HTTPS URLs', () => {
  assert.equal(normalizeInput('https://example.com/path'), 'https://example.com/path');
});

test('normalizeInput adds HTTPS to hostnames', () => {
  assert.equal(normalizeInput('example.com'), 'https://example.com/');
});

test('normalizeInput turns plain text into a search query', () => {
  assert.equal(normalizeInput('electron browser'), 'https://www.google.com/search?q=electron%20browser');
});

test('normalizeInput rejects javascript URLs', () => {
  assert.match(normalizeInput('javascript:alert(1)'), /^https:\/\/www\.google\.com\/search/);
});

test('isAllowedUrl permits HTTP, HTTPS and blank only', () => {
  assert.equal(isAllowedUrl('http://example.com'), true);
  assert.equal(isAllowedUrl('https://example.com'), true);
  assert.equal(isAllowedUrl('about:blank'), true);
  assert.equal(isAllowedUrl('file:///C:/secret.txt'), false);
  assert.equal(isAllowedUrl('javascript:alert(1)'), false);
});

test('looksLikeUrl recognizes hosts and localhost', () => {
  assert.equal(looksLikeUrl('example.com'), true);
  assert.equal(looksLikeUrl('localhost:3000'), true);
  assert.equal(looksLikeUrl('bir metin'), false);
});

test('isSafeExternalProtocol permits only mailto and tel schemes', () => {
  assert.equal(isSafeExternalProtocol('mailto:user@example.com'), true);
  assert.equal(isSafeExternalProtocol('tel:+905551112233'), true);
  assert.equal(isSafeExternalProtocol('javascript:alert(1)'), false);
  assert.equal(isSafeExternalProtocol('file:///C:/secret.txt'), false);
});

test('sanitizeTitle strips control characters and truncates', () => {
  assert.equal(sanitizeTitle('Merhaba\u0000 Dünya'), 'Merhaba Dünya');
  assert.equal(sanitizeTitle('x'.repeat(400)).length, 300);
});
