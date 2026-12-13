'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildErrorPage, buildErrorUrl, escapeHtml, isAllowedErrorUrl, isAllowedShellUrl, resolveRendererAsset } = require('../src/main/app-protocol');

test('resolveRendererAsset permits only the bundled renderer assets', () => {
  assert.equal(resolveRendererAsset('app://renderer/index.html'), 'index.html');
  assert.equal(resolveRendererAsset('app://renderer/styles.css'), 'styles.css');
  assert.equal(resolveRendererAsset('app://renderer/renderer.js'), 'renderer.js');
  assert.equal(resolveRendererAsset('app://renderer/assets/logo.png'), 'assets/logo.png');
  assert.equal(resolveRendererAsset('app://renderer/assets/wallpapers/castle.jpg'), 'assets/wallpapers/castle.jpg');
  assert.equal(resolveRendererAsset('app://renderer/assets/wallpapers/minimal-fox.jpg'), 'assets/wallpapers/minimal-fox.jpg');
  assert.equal(resolveRendererAsset('app://renderer/assets/icons/github.png'), 'assets/icons/github.png');
  assert.equal(resolveRendererAsset('app://renderer/assets/icons/evil.png'), null);
  assert.equal(resolveRendererAsset('app://renderer/assets/wallpapers/evil.jpg'), null);
  // Nokta segmentleri URL parser ile normalize olur; sonuç yine allowlist içindeki dosyadır.
  assert.equal(resolveRendererAsset('app://renderer/assets/wallpapers/../logo.png'), 'assets/logo.png');
  assert.equal(resolveRendererAsset('app://renderer/assets/evil.png'), null);
});

test('resolveRendererAsset rejects traversal, other hosts and schemes', () => {
  assert.equal(resolveRendererAsset('app://renderer/../main/main.js'), null);
  assert.equal(resolveRendererAsset('app://renderer/%2e%2e/main/main.js'), null);
  assert.equal(resolveRendererAsset('app://other/index.html'), null);
  assert.equal(resolveRendererAsset('file:///C:/secret.txt'), null);
  assert.equal(resolveRendererAsset('https://example.com/index.html'), null);
});

test('resolveRendererAsset rejects encoded separators, backslashes and authority tricks', () => {
  assert.equal(resolveRendererAsset('app://renderer//index.html'), null);
  assert.equal(resolveRendererAsset('app://renderer/index.html%2f..%2fmain.js'), null);
  assert.equal(resolveRendererAsset('app://renderer/..%5cmain.js'), null);
  assert.equal(resolveRendererAsset('app://renderer\\index.html'), null);
  assert.equal(resolveRendererAsset('app://user@renderer/index.html'), null);
  assert.equal(resolveRendererAsset('app://renderer:80/index.html'), null);
});

test('isAllowedErrorUrl permits only the exact own-error page origin', () => {
  assert.equal(isAllowedErrorUrl('own-error://page'), true);
  assert.equal(isAllowedErrorUrl('own-error://page?target=https%3A%2F%2Fexample.com'), true);
  assert.equal(isAllowedErrorUrl('own-error://page/?target=x'), true);
  assert.equal(isAllowedErrorUrl('own-error://page:123?target=x'), false);
  assert.equal(isAllowedErrorUrl('own-error://user@page?target=x'), false);
  assert.equal(isAllowedErrorUrl('own-error://page/evil?target=x'), false);
  assert.equal(isAllowedErrorUrl('own-error://page.evil.com'), false);
  assert.equal(isAllowedErrorUrl('own-error://page@evil.com'), false);
});

test('isAllowedShellUrl permits only the bundled shell document', () => {
  assert.equal(isAllowedShellUrl('app://renderer/index.html'), true);
  assert.equal(isAllowedShellUrl('app://renderer/styles.css'), false);
  assert.equal(isAllowedShellUrl('app://renderer/renderer.js'), false);
  assert.equal(isAllowedShellUrl('https://example.com'), false);
  assert.equal(isAllowedShellUrl('file:///C:/secret.txt'), false);
  assert.equal(isAllowedShellUrl('app://user@renderer/index.html'), false);
  assert.equal(isAllowedShellUrl('app://renderer:80/index.html'), false);
});

test('buildErrorUrl accepts only HTTP(S) targets and encodes details', () => {
  const url = buildErrorUrl('https://example.com/path?x=1&y=2', 'Connection refused', -102);
  assert.ok(url.startsWith('own-error://page?target='));
  const parameters = new URL(url).searchParams;
  assert.equal(parameters.get('target'), 'https://example.com/path?x=1&y=2');
  assert.equal(parameters.get('description'), 'Connection refused');
  assert.equal(parameters.get('code'), '-102');
  assert.equal(buildErrorUrl('file:///C:/secret.txt', 'Blocked', -10), null);
  assert.equal(buildErrorUrl('javascript:alert(1)', 'Blocked', -10), null);
});

test('escapeHtml prevents markup and script injection', () => {
  assert.equal(escapeHtml('<script>alert(1)</script>'), '&' + 'lt;script&' + 'gt;alert(1)&' + 'lt;/script&' + 'gt;');
  assert.equal(escapeHtml('a & "b" \'c\''), `a &${'amp'}; &${'quot'};b&${'quot'}; &${'apos'};c&${'apos'};`);
});

test('buildErrorPage is script-free and escapes untrusted content', () => {
  const html = buildErrorPage('https://example.com/?q=<script>', '<img src=x onerror=alert(1)>', -102);
  assert.ok(html.includes('Content-Security-Policy'));
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('Tekrar dene'));
  assert.ok(html.includes('src="own-error://asset/logo.png"'));
  assert.ok(html.includes('href="https://example.com/?q=%3Cscript%3E"'));
});

test('buildErrorPage resists scheme smuggling via whitespace, case and control characters', () => {
  for (const target of [' javascript:alert(1)', '\x01javascript:alert(1)', 'JaVaScRiPt:alert(1)', '\tdata:text/html,hi', '//evil.example/phish']) {
    const html = buildErrorPage(target, 'Blocked', -10);
    assert.ok(html.includes('href="#"'), JSON.stringify(target));
  }
  const html = buildErrorPage('HTTPS://EXAMPLE.COM/Path', 'Blocked', -10);
  assert.ok(html.includes('href="https://example.com/Path"'));
  assert.equal(buildErrorUrl('//evil.example/phish', 'Blocked', -10), null);
  assert.equal(buildErrorUrl(' javascript:alert(1)', 'Blocked', -10), null);
});

test('buildErrorPage never links to non-http(s) targets', () => {
  for (const target of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///C:/secret.txt', 'not a url']) {
    const html = buildErrorPage(target, 'Blocked', -10);
    assert.ok(html.includes('href="#"'), target);
    assert.ok(!html.includes(`href="${target}"`), target);
  }
});
