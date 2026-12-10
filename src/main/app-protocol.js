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

module.exports = { ALLOWED_ASSETS, isAllowedShellUrl, resolveRendererAsset };
