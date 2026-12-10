'use strict';

const { JsonStore } = require('./storage');

function permissionKey(permission, mediaType) {
  if (permission === 'media' && mediaType) return `media:${mediaType}`;
  return permission;
}

function permissionKeys(permission, mediaTypes) {
  if (permission !== 'media') return [permission];
  const types = Array.isArray(mediaTypes) ? mediaTypes : (mediaTypes ? [mediaTypes] : []);
  return types.length > 0 ? [...new Set(types.map((type) => permissionKey(permission, type)))] : [permission];
}

class PermissionStore {
  constructor(filePath) {
    this.store = new JsonStore(filePath, { decisions: [] });
    this.cache = null;
  }

  async load() {
    const data = await this.store.read();
    this.cache = Array.isArray(data.decisions) ? data.decisions : [];
    return this.cache;
  }

  async entries() {
    if (!this.cache) await this.load();
    return this.cache;
  }

  getSync(origin, permission) {
    return this.cache?.find((entry) => entry.origin === origin && entry.permission === permission)?.decision ?? null;
  }

  async get(origin, permission) {
    const entries = await this.entries();
    return entries.find((entry) => entry.origin === origin && entry.permission === permission)?.decision ?? null;
  }

  async set(origin, permission, decision) {
    if (!['allow', 'block'].includes(decision)) throw new Error('Geçersiz izin kararı');
    const entries = await this.entries();
    const existing = entries.find((entry) => entry.origin === origin && entry.permission === permission);
    if (existing) existing.decision = decision;
    else entries.push({ origin, permission, decision });
    await this.store.write({ decisions: entries });
    return this.list();
  }

  async remove(origin, permission) {
    const entries = await this.entries();
    const next = entries.filter((entry) => !(entry.origin === origin && entry.permission === permission));
    this.cache = next;
    await this.store.write({ decisions: next });
    return next;
  }

  async list() {
    return [...(await this.entries())];
  }
}

module.exports = { PermissionStore, permissionKey, permissionKeys };
