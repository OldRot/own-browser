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

function permissionCheckKeys(permission, mediaType) {
  if (permission !== 'media') return [permission];
  if (mediaType === 'video') return ['media:video'];
  if (mediaType === 'audio') return ['media:audio'];
  if (!mediaType || mediaType === 'unknown') return ['media:video', 'media:audio'];
  return [permission];
}

function permissionCheckAllows(permission, decisions, mediaType, transientDecisions = []) {
  const length = Math.max(decisions.length, transientDecisions.length);
  const combined = Array.from({ length }, (_value, index) => {
    if (decisions[index] === 'block' || transientDecisions[index] === 'block') return 'block';
    if (transientDecisions[index] === 'allow') return 'allow';
    return decisions[index] ?? null;
  });
  if (permission === 'media' && (!mediaType || mediaType === 'unknown')) {
    return combined.length >= 2 && combined.every((decision) => decision === 'allow');
  }
  return combined.includes('allow') && !combined.includes('block');
}

function resolvePermissionOrigin(permission, details = {}, requestingOrigin = undefined) {
  const mediaPermission = permission === 'media' || permission === 'display-capture';
  const candidate = mediaPermission
    ? (details?.securityOrigin || details?.requestingUrl || requestingOrigin)
    : (details?.requestingUrl || requestingOrigin);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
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

module.exports = { PermissionStore, permissionCheckAllows, permissionCheckKeys, permissionKey, permissionKeys, resolvePermissionOrigin };
