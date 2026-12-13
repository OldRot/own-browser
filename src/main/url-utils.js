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
  return /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9-]+\.)+[a-z]{2,}\.?)(?::\d+)?(?:[/?#].*)?$/i.test(value);
}

function normalizeInput(value, searchEngineUrl = SEARCH_ENGINE) {
  const input = String(value ?? '').trim();
  if (!input) return 'about:blank';
  if (input === 'about:blank') return input;

  const template = typeof searchEngineUrl === 'string' && searchEngineUrl.startsWith('https://')
    ? searchEngineUrl
    : SEARCH_ENGINE;
  const search = () => `${template}${encodeURIComponent(input)}`;
  // "localhost:3000" ve "example.com:8080" şema değildir (host:port);
  // gerçek şema ya "//" içerir ya da host desenine uymaz ("javascript:", "data:" …).
  const hasSchemeSlashes = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
  const hasBareScheme = /^[a-z][a-z\d+.-]*:/i.test(input) && !looksLikeUrl(input);

  if (hasSchemeSlashes || hasBareScheme) {
    if (!isAllowedUrl(input)) return 'about:blank';
    try {
      return new URL(input).toString();
    } catch {
      return 'about:blank';
    }
  }

  // Şemasız girdide URL sayılması için host biçimi gerekir; tek kelime
  // ("youtube" gibi) geçerli bir hostname olsa da arama olarak ele alınır.
  if (!looksLikeUrl(input)) return search();
  try {
    return new URL(`https://${input}`).toString();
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
