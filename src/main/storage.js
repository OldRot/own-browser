'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

class JsonStore {
  constructor(filePath, fallback) {
    this.filePath = filePath;
    this.fallback = fallback;
    this.writeQueue = Promise.resolve();
  }

  async read() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : structuredClone(this.fallback);
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(`[storage] ${this.filePath} okunamadı:`, error);
      return structuredClone(this.fallback);
    }
  }

  async write(value) {
    const snapshot = JSON.stringify(value, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporaryPath = `${this.filePath}.tmp`;
      await fs.writeFile(temporaryPath, snapshot, 'utf8');
      await fs.rename(temporaryPath, this.filePath);
    });
    return this.writeQueue;
  }
}

class BrowserHistory {
  constructor(filePath, limit = 1000) {
    this.store = new JsonStore(filePath, { entries: [] });
    this.limit = limit;
  }

  async list() {
    const data = await this.store.read();
    return Array.isArray(data.entries) ? data.entries : [];
  }

  async add(entry) {
    const entries = await this.list();
    const latest = entries[0];
    if (!latest || latest.url !== entry.url) {
      entries.unshift({ ...entry, id: crypto.randomUUID(), visitedAt: new Date().toISOString() });
      entries.splice(this.limit);
      await this.store.write({ entries });
    }
    return entries;
  }

  async clear() {
    await this.store.write({ entries: [] });
    return [];
  }
}

class BookmarkStore {
  constructor(filePath) {
    this.store = new JsonStore(filePath, { items: [] });
  }

  async list() {
    const data = await this.store.read();
    return Array.isArray(data.items) ? data.items : [];
  }

  async toggle(item) {
    const items = await this.list();
    const index = items.findIndex((entry) => entry.url === item.url);
    if (index >= 0) {
      items.splice(index, 1);
      await this.store.write({ items });
      return { items, added: false };
    }
    const next = { ...item, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
    items.unshift(next);
    await this.store.write({ items });
    return { items, added: true };
  }
}

module.exports = { BrowserHistory, BookmarkStore, JsonStore };
