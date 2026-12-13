'use strict';

const ALLOWED_ASSETS = new Set(['index.html', 'styles.css', 'renderer.js', 'assets/logo.png']);
const WALLPAPER_IDS = [
  'castle', 'forest-fox', 'moon-sea', 'city', 'dunes',
  'snow-aurora', 'space', 'sakura', 'volcano', 'minimal-fox'
];
const ICON_IDS = ['google', 'youtube', 'github', 'wikipedia', 'bbc'];

function resolveRendererAsset(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'app:' || url.hostname !== 'renderer') return null;
  if (url.username || url.password || url.port) return null;
  const fileName = url.pathname.startsWith('/') ? url.pathname.slice(1) : url.pathname;
  if (ALLOWED_ASSETS.has(fileName)) return fileName;
  const wallpaperMatch = /^assets\/wallpapers\/([a-z-]+)\.jpg$/.exec(fileName);
  if (wallpaperMatch && WALLPAPER_IDS.includes(wallpaperMatch[1])) return fileName;
  const iconMatch = /^assets\/icons\/([a-z]+)\.png$/.exec(fileName);
  if (iconMatch && ICON_IDS.includes(iconMatch[1])) return fileName;
  return null;
}

function isAllowedShellUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'app:' && url.hostname === 'renderer' && url.pathname === '/index.html'
      && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}

function isAllowedErrorUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'own-error:' && url.hostname === 'page'
      && (url.pathname === '' || url.pathname === '/')
      && !url.username && !url.password && !url.port;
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
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src own-error:;">
<title>Sayfa yüklenemedi</title>
<style>
:root { color-scheme: dark; font-family: Inter, "Segoe UI", Arial, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0a0a0a; color: #f2f2f2; }
main { width: min(680px, calc(100% - 48px)); padding: 40px; border: 1px solid #333; border-left: 5px solid #a3a3a3; border-radius: 6px; background: #161616; box-shadow: 0 24px 70px rgba(0,0,0,.5); }
.mark { display: block; width: 64px; height: 64px; object-fit: contain; }
h1 { margin: 20px 0 10px; font-size: 32px; font-weight: 800; letter-spacing: .5px; color: #ffffff; }
p { color: #a3a3a3; line-height: 1.55; }
code { display: block; overflow-wrap: anywhere; margin-top: 18px; padding: 14px; border: 1px solid #333; border-radius: 6px; background: #0d0d0d; color: #d4d4d4; font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace; font-size: 13px; }
.retry { display: inline-block; margin-top: 24px; padding: 11px 18px; border: 1px solid #f5f5f5; border-radius: 6px; background: #f5f5f5; color: #0a0a0a; font: inherit; font-weight: 700; cursor: pointer; text-decoration: none; }
.retry:hover { background: #d4d4d4; }
.retry:focus-visible { outline: 2px solid #a3a3a3; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<img class="mark" src="own-error://asset/logo.png" alt="" width="64" height="64" />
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

module.exports = { ALLOWED_ASSETS, ICON_IDS, WALLPAPER_IDS, buildErrorPage, buildErrorUrl, escapeHtml, isAllowedErrorUrl, isAllowedShellUrl, resolveRendererAsset, safeErrorHref };
