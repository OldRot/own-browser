'use strict';

// Bilinen izleyici/reklam alan adları (yerleşik, ağdan indirilmez).
// Eşleşme: ana frame dışındaki isteklerde host === alan adı ya da alt alan adı.
const TRACKER_DOMAINS = [
  'google-analytics.com',
  'googletagmanager.com',
  'analytics.google.com',
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'facebook.net',
  'connect.facebook.net',
  'amazon-adsystem.com',
  'criteo.com',
  'taboola.com',
  'outbrain.com',
  'scorecardresearch.com',
  'quantcount.com',
  'quantserve.com',
  'hotjar.com',
  'clarity.ms',
  'mixpanel.com',
  'segment.com',
  'segment.io',
  'amplitude.com',
  'fullstory.com',
  'mouseflow.com',
  'smartlook.com',
  'mc.yandex.ru',
  'adsrvr.org',
  'adnxs.com',
  'pubmatic.com',
  'rubiconproject.com',
  'openx.net',
  'spotx.tv',
  'innovid.com',
  'moatads.com',
  'adsafeprotected.com'
];

function hostnameOf(value) {
  try {
    return new URL(value).hostname.replace(/\.$/, '').toLowerCase();
  } catch {
    return '';
  }
}

function isTrackerRequest(url, resourceType) {
  if (resourceType === 'mainFrame') return false;
  const host = hostnameOf(url);
  if (!host) return false;
  return TRACKER_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function isLoopbackOrPrivateHost(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (host.includes(':')) return true; // IPv6 literalleri
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return true; // IP literal'leri HTTPS-only yükseltmesine dahil değil
  }
  return false;
}

function shouldUpgradeToHttps(url, resourceType) {
  if (resourceType !== 'mainFrame') return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:') return false;
  return !isLoopbackOrPrivateHost(parsed.hostname);
}

module.exports = {
  TRACKER_DOMAINS,
  isLoopbackOrPrivateHost,
  isTrackerRequest,
  shouldUpgradeToHttps
};
