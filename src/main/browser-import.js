'use strict';

const { isAllowedUrl, sanitizeTitle } = require('./url-utils');

// Chrome/Edge "Bookmarks" JSON'ını düzleştirir: { roots: { bookmark_bar: { children: [...] }, other: {...} } }
function parseChromeBookmarks(data) {
  const out = [];
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'url' && typeof node.url === 'string' && isAllowedUrl(node.url) && node.url !== 'about:blank') {
      if (!seen.has(node.url)) {
        seen.add(node.url);
        out.push({ url: node.url, title: sanitizeTitle(node.name) || node.url });
      }
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  if (data && typeof data === 'object' && data.roots && typeof data.roots === 'object') {
    for (const root of Object.values(data.roots)) visit(root);
  }
  return out;
}

// Chrome zaman damgası: 1600-01-01'den bu yana mikrosaniye.
function chromeTimeToIso(value) {
  const micros = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isFinite(micros) || micros <= 0) return null;
  const ms = micros / 1000 - 11644473600000;
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
}

function chromeHistoryRowsToEntries(rows) {
  const out = [];
  const seen = new Set();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row.url !== 'string' || !isAllowedUrl(row.url) || row.url === 'about:blank') continue;
    if (seen.has(row.url)) continue;
    seen.add(row.url);
    const entry = { url: row.url, title: sanitizeTitle(row.title) || row.url };
    const visitedAt = chromeTimeToIso(row.last_visit_time);
    if (visitedAt) entry.visitedAt = visitedAt;
    out.push(entry);
  }
  return out;
}

module.exports = { chromeHistoryRowsToEntries, chromeTimeToIso, parseChromeBookmarks };
