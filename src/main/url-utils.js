'use strict';

const SEARCH_ENGINE = 'https://www.google.com/search?q=';

function isAllowedUrl(value) {
  if (value === 'about:blank') return true;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function looksLikeUrl(value) {
  return /^(?:\[[0-9a-fA-F:.]+\]|localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9-]+\.)+[a-z]{2,}\.?)(?::\d+)?(?:[/?#].*)?$/i.test(value);
}

function bareHostname(hostname) {
  return String(hostname || '').replace(/^\[/, '').replace(/\]$/, '').replace(/\.$/, '').toLowerCase();
}

// "https://youtube" gibi tek etiketli host'lar gerçek adres değildir
// (DNS'te çözülemez); adres çubuğu girdisi arama olarak ele alınır.
// localhost, *.localhost ve IP literalleri istisnadır.
function isSingleLabelHost(hostname) {
  const host = bareHostname(hostname);
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return false;
  if (host.includes(':')) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return false;
  return !host.includes('.');
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}

// Şemasız girdide localhost/IP'e varsayılan şema http'dir (Chrome omnibox
// davranışıyla aynı): geliştirme sunucuları genelde düz HTTP çalışır ve
// https yükseltmesi SSL hatası üretir. Açık şema yazıldıysa dokunulmaz.
function schemeForSchemeLessInput(input) {
  let hostPart = input;
  if (input.startsWith('[')) {
    const end = input.indexOf(']');
    hostPart = end >= 0 ? input.slice(0, end + 1) : input;
  } else {
    hostPart = input.split(/[/:?#]/)[0];
  }
  const host = bareHostname(hostPart);
  const isIp = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(':');
  return host === 'localhost' || host.endsWith('.localhost') || isIp ? 'http' : 'https';
}

function singleLabelQuery(parsed) {
  const path = parsed.pathname && parsed.pathname !== '/' ? safeDecode(parsed.pathname) : '';
  return `${bareHostname(parsed.hostname)}${path}${safeDecode(parsed.search)}${safeDecode(parsed.hash)}`;
}

function normalizeInput(value, searchEngineUrl = SEARCH_ENGINE) {
  const input = String(value ?? '').trim();
  if (!input) return 'about:blank';
  if (input === 'about:blank') return input;

  const template = typeof searchEngineUrl === 'string' && searchEngineUrl.startsWith('https://')
    ? searchEngineUrl
    : SEARCH_ENGINE;
  const search = (text = input) => `${template}${encodeURIComponent(text)}`;

  // Protokole göreli girdi ("//example.com/path") şemasız host gibi ele alınır.
  if (input.startsWith('//')) {
    const rest = input.slice(2);
    if (looksLikeUrl(rest)) {
      try {
        return new URL(`${schemeForSchemeLessInput(rest)}://${rest}`).toString();
      } catch {
        return search(rest);
      }
    }
    return search(rest || input);
  }

  // "localhost:3000" ve "example.com:8080" şema değildir (host:port);
  // gerçek şema ya "//" içerir ya da host desenine uymaz ("javascript:", "data:" …).
  // "example.com:abc" gibi geçersiz portlu host:port denemeleri de şema sayılmaz;
  // bunlar arama olarak ele alınır ("example.com:" şeması diye boş sayfaya düşmez).
  const schemeMatch = /^([a-z][a-z\d+.-]*):/i.exec(input);
  const schemeName = schemeMatch ? schemeMatch[1].toLowerCase() : '';
  const isHostPortLike = schemeName === 'localhost' || schemeName.includes('.');
  const hasSchemeSlashes = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
  const hasBareScheme = Boolean(schemeMatch) && !looksLikeUrl(input) && !isHostPortLike;

  if (hasSchemeSlashes || hasBareScheme) {
    if (!isAllowedUrl(input)) return 'about:blank';
    try {
      const parsed = new URL(input);
      // Şemalı tek etiketli host ("https://youtube") ERR_NAME_NOT_RESOLVED ile
      // sonuçlanır; omnibox girdisi olarak arama motoruna yönlendirilir.
      // Sayfa içi tıklama/yönlendirme validatedURL yolu buradan geçmez.
      if (isSingleLabelHost(parsed.hostname)) return search(singleLabelQuery(parsed));
      return parsed.toString();
    } catch {
      return 'about:blank';
    }
  }

  // Şemasız girdide URL sayılması için host biçimi gerekir; tek kelime
  // ("youtube" gibi) geçerli bir hostname olsa da arama olarak ele alınır.
  if (!looksLikeUrl(input)) return search();
  try {
    return new URL(`${schemeForSchemeLessInput(input)}://${input}`).toString();
  } catch {
    return search();
  }
}

function isSafeExternalProtocol(value) {
  try {
    const protocol = new URL(String(value)).protocol;
    return protocol === 'mailto:' || protocol === 'tel:';
  } catch {
    return false;
  }
}

function sanitizeTitle(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 300);
}

module.exports = {
  SEARCH_ENGINE,
  isAllowedUrl,
  isSafeExternalProtocol,
  looksLikeUrl,
  normalizeInput,
  sanitizeTitle
};
