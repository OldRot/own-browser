'use strict';

const MAX_ID_LENGTH = 128;
const MAX_URL_LENGTH = 4096;
const MAX_TITLE_LENGTH = 300;

function requireString(value, name, maxLength = MAX_URL_LENGTH) {
  if (typeof value !== 'string') throw new Error(`${name} metin olmalı`);
  const normalized = value.trim();
  if (!normalized) throw new Error(`${name} boş olamaz`);
  if (normalized.length > maxLength) throw new Error(`${name} çok uzun`);
  return normalized;
}

function requireId(value, name = 'Kimlik') {
  return requireString(value, name, MAX_ID_LENGTH);
}

function requireOrigin(value) {
  const origin = requireString(value, 'Origin', MAX_URL_LENGTH);
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
    if (url.username || url.password) throw new Error();
    if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) throw new Error();
    return url.origin;
  } catch {
    throw new Error('Geçersiz origin');
  }
}

function requirePermission(value) {
  const permission = requireString(value, 'İzin', 128);
  if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?::[a-z][a-z0-9]*(?:-[a-z0-9]+)*)*$/.test(permission)) throw new Error('Geçersiz izin');
  return permission;
}

function optionalUrl(value, name = 'URL') {
  if (value === undefined || value === null) return undefined;
  return requireString(value, name, MAX_URL_LENGTH);
}

function optionalTitle(value) {
  if (value === undefined || value === null) return '';
  return requireString(value, 'Başlık', MAX_TITLE_LENGTH);
}

module.exports = {
  MAX_ID_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_URL_LENGTH,
  optionalTitle,
  optionalUrl,
  requireId,
  requireOrigin,
  requirePermission,
  requireString
};
