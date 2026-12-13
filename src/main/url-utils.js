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
  return /^(localhost|\d{1,3}(?:\.\d{1,3}){3}|[\w-]+\.[a-z]{2,})(?::\d+)?(?:[/?#].*)?$/i.test(value);
}

function normalizeInput(value, searchEngineUrl = SEARCH_ENGINE) {
  const input = String(value ?? '').trim();
  if (!input) return 'about:blank';
  if (input === 'about:blank') return input;

  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
  const candidate = hasScheme ? input : `https://${input}`;
  if (isAllowedUrl(candidate)) {
    try {
      return new URL(candidate).toString();
    } catch {
      // Fall through to search for malformed URLs.
    }
  }

  if (hasScheme) return 'about:blank';
  if (looksLikeUrl(input)) return `https://${input}`;
  const template = typeof searchEngineUrl === 'string' && searchEngineUrl.startsWith('https://')
    ? searchEngineUrl
    : SEARCH_ENGINE;
  return `${template}${encodeURIComponent(input)}`;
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
