'use strict';

const crypto = require('node:crypto');
const { JsonStore } = require('./storage');
const { parseSession } = require('./session-state');
const { sanitizeTitle } = require('./url-utils');

const MAX_WORKSPACES = 8;
const FALLBACK_NAME = 'Çalışma alanı';

function sanitizeWorkspaceName(value) {
  return sanitizeTitle(value).replace(/\s+/g, ' ').trim().slice(0, 24).trim() || FALLBACK_NAME;
}

function normalizeWorkspaceTabs(entry) {
  const parsed = parseSession({
    version: 1,
    tabs: Array.isArray(entry?.tabs) ? entry.tabs : [],
    activeIndex: entry?.activeIndex
  });
  if (!parsed) {
    return { tabs: [{ url: 'about:blank', title: 'Yeni sekme', zoomLevel: 0, pinned: false }], activeIndex: 0 };
  }
  return { tabs: parsed.tabs, activeIndex: parsed.activeIndex };
}

function normalizeWorkspaces(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.workspaces)) {
    return { workspaces: [], activeWorkspaceId: null };
  }
  const seen = new Set();
  const workspaces = [];
  for (const entry of data.workspaces) {
    if (workspaces.length >= MAX_WORKSPACES) break;
    if (!entry || typeof entry !== 'object') continue;
    const id = typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 64 ? entry.id : crypto.randomUUID();
    if (seen.has(id)) continue;
    seen.add(id);
    const { tabs, activeIndex } = normalizeWorkspaceTabs(entry);
    workspaces.push({ id, name: sanitizeWorkspaceName(entry.name), tabs, activeIndex });
  }
  const activeWorkspaceId = workspaces.some((w) => w.id === data.activeWorkspaceId)
    ? data.activeWorkspaceId
    : (workspaces[0]?.id ?? null);
  return { workspaces, activeWorkspaceId };
}

class WorkspaceStore {
  constructor(filePath) {
    this.store = new JsonStore(filePath, { workspaces: [], activeWorkspaceId: null });
    this.cache = null;
    this.mutationQueue = Promise.resolve();
  }

  async load() {
    this.cache = normalizeWorkspaces(await this.store.read());
    if (!this.cache.workspaces.length) {
      const created = { id: crypto.randomUUID(), name: 'Ana', tabs: [], activeIndex: 0 };
      this.cache = { workspaces: [created], activeWorkspaceId: created.id };
    }
    return this.snapshotList();
  }

  snapshotList() {
    const cache = this.cache || { workspaces: [], activeWorkspaceId: null };
    return {
      workspaces: cache.workspaces.map((w) => ({ id: w.id, name: w.name })),
      activeWorkspaceId: cache.activeWorkspaceId
    };
  }

  getActive() {
    const cache = this.cache || { workspaces: [], activeWorkspaceId: null };
    return cache.workspaces.find((w) => w.id === cache.activeWorkspaceId) || cache.workspaces[0] || null;
  }

  getById(id) {
    return (this.cache?.workspaces || []).find((w) => w.id === id) || null;
  }

  mutate(mutator) {
    const operation = this.mutationQueue.then(async () => {
      if (!this.cache) await this.load();
      const result = mutator(this.cache);
      await this.store.write(this.cache);
      return result;
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }

  async create(name) {
    let created = null;
    await this.mutate((cache) => {
      if (cache.workspaces.length >= MAX_WORKSPACES) return;
      created = {
        id: crypto.randomUUID(),
        name: sanitizeWorkspaceName(name),
        tabs: [{ url: 'about:blank', title: 'Yeni sekme', zoomLevel: 0, pinned: false }],
        activeIndex: 0
      };
      cache.workspaces.push(created);
    });
    return created;
  }

  async rename(id, name) {
    return this.mutate((cache) => {
      const target = cache.workspaces.find((w) => w.id === id);
      if (target) target.name = sanitizeWorkspaceName(name);
      return this.snapshotList();
    });
  }

  async remove(id) {
    return this.mutate((cache) => {
      if (cache.workspaces.length <= 1) return this.snapshotList();
      cache.workspaces = cache.workspaces.filter((w) => w.id !== id);
      if (cache.activeWorkspaceId === id) {
        cache.activeWorkspaceId = cache.workspaces[0]?.id ?? null;
      }
      return this.snapshotList();
    });
  }

  async setActive(id) {
    return this.mutate((cache) => {
      if (cache.workspaces.some((w) => w.id === id)) cache.activeWorkspaceId = id;
      return this.snapshotList();
    });
  }

  async setTabs(id, snapshot) {
    return this.mutate((cache) => {
      const target = cache.workspaces.find((w) => w.id === id);
      if (!target) return false;
      const normalized = normalizeWorkspaceTabs(snapshot || {});
      target.tabs = normalized.tabs;
      target.activeIndex = normalized.activeIndex;
      return true;
    });
  }
}

module.exports = { MAX_WORKSPACES, WorkspaceStore, normalizeWorkspaceTabs, normalizeWorkspaces, sanitizeWorkspaceName };
