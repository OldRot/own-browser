'use strict';

const ALLOWED_ASSETS = new Set(['index.html', 'styles.css', 'renderer.js']);

function resolveRendererAsset(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'app:' || url.hostname !== 'renderer') return null;
  const fileName = url.pathname.startsWith('/') ? url.pathname.slice(1) : url.pathname;
  return ALLOWED_ASSETS.has(fileName) ? fileName : null;
}

function isAllowedShellUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.hostname === 'renderer' && url.pathname === '/index.html';
  } catch {
    return false;
  }
}

function isAllowedErrorUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'own-error:' && url.hostname === 'page';
  } catch {
    return false;
  }
}

function escapeHtml(value) {
  const entities = {
    '&': `&${'amp'};`,
    '<': `&${'lt'};`,
    '>': `&${'gt'};`,
    '"': `&${'quot'};`,
    "'": `&${'apos'};`
  };
  return String(value ?? '').replace(/[&<>"']/g, (character) => entities[character]);
}

function safeErrorHref(target) {
  try {
    const url = new URL(String(target ?? ''));
    if (!['http:', 'https:'].includes(url.protocol)) return '#';
    return escapeHtml(url.toString());
  } catch {
    return '#';
  }
}

function buildErrorPage(target, description, code) {
  const safeTarget = escapeHtml(target);
  const safeHref = safeErrorHref(target);
  const safeDescription = escapeHtml(description || 'Sayfa yüklenemedi');
  const safeCode = escapeHtml(code);
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';">
<title>Sayfa yüklenemedi</title>
<style>
:root { color-scheme: dark; font-family: "Bahnschrift", "Trebuchet MS", sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #141311; color: #eee9de; }
main { width: min(680px, calc(100% - 48px)); padding: 40px; border: 1px solid #343029; border-radius: 14px; background: #1c1b17; box-shadow: 0 24px 70px rgba(0,0,0,.35); }
.mark { display: inline-grid; place-items: center; width: 52px; height: 52px; border-radius: 12px; background: #d85a45; color: white; font-size: 28px; }
h1 { margin: 20px 0 10px; font-family: Georgia, serif; font-size: 32px; font-weight: 500; }
p { color: #b8b0a3; line-height: 1.55; }
code { display: block; overflow-wrap: anywhere; margin-top: 18px; padding: 14px; border-radius: 8px; background: #11110f; color: #f2a33c; font-size: 13px; }
.retry { display: inline-block; margin-top: 24px; padding: 11px 18px; border: 0; border-radius: 7px; background: #f2a33c; color: #17140f; font: inherit; font-weight: 700; cursor: pointer; text-decoration: none; }
.retry:focus-visible { outline: 3px solid white; outline-offset: 3px; }
</style>
</head>
<body>
<main>
<div class="mark" aria-hidden="true">!</div>
<h1>Sayfa yüklenemedi</h1>
<p>${safeDescription}${safeCode ? ` (hata kodu ${safeCode})` : ''}</p>
<code>${safeTarget}</code>
<a class="retry" href="${safeHref}">Tekrar dene</a>
</main>
</body>
</html>`;
}

function buildErrorUrl(target, description, code) {
  try {
    const url = new URL(target);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const parameters = new URLSearchParams({
      target: url.toString(),
      description: String(description ?? 'Sayfa yüklenemedi').slice(0, 300),
      code: String(code ?? '')
    });
    return `own-error://page?${parameters.toString()}`;
  } catch {
    return null;
  }
}

module.exports = { ALLOWED_ASSETS, buildErrorPage, buildErrorUrl, escapeHtml, isAllowedErrorUrl, isAllowedShellUrl, resolveRendererAsset, safeErrorHref };
