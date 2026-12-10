'use strict';

const { JsonStore } = require('./storage');

function permissionKey(permission, mediaType) {
  if (permission === 'media' && mediaType && mediaType !== 'unknown') return `media:${mediaType}`;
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
    this.mutationQueue = Promise.resolve();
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

  mutate(mutator) {
    const operation = this.mutationQueue.then(async () => {
      const entries = structuredClone(await this.entries());
      const result = mutator(entries);
      await this.store.write({ decisions: entries });
      this.cache = entries;
      return result;
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }

  async set(origin, permission, decision) {
    if (!['allow', 'block'].includes(decision)) throw new Error('Geçersiz izin kararı');
    return this.mutate((entries) => {
      const existing = entries.find((entry) => entry.origin === origin && entry.permission === permission);
      if (existing) existing.decision = decision;
      else entries.push({ origin, permission, decision });
      return entries;
    });
  }

  async remove(origin, permission) {
    return this.mutate((entries) => {
      const index = entries.findIndex((entry) => entry.origin === origin && entry.permission === permission);
      if (index >= 0) entries.splice(index, 1);
      return entries;
    });
  }

  async list() {
    return structuredClone(await this.entries());
  }
}

module.exports = { PermissionStore, permissionKey, permissionKeys };
