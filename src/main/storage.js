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
    const operation = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporaryPath = `${this.filePath}.tmp`;
      await fs.writeFile(temporaryPath, snapshot, 'utf8');
      await fs.rename(temporaryPath, this.filePath);
    });
    this.writeQueue = operation.catch(() => {});
    return operation;
  }
}

class BrowserHistory {
  constructor(filePath, limit = 1000) {
    this.store = new JsonStore(filePath, { entries: [] });
    this.limit = limit;
    this.mutationQueue = Promise.resolve();
  }

  mutate(mutator) {
    const operation = this.mutationQueue.then(async () => {
      const entries = await this.list();
      const result = mutator(entries);
      await this.store.write({ entries });
      return result;
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }

  async list() {
    const data = await this.store.read();
    return Array.isArray(data.entries) ? data.entries : [];
  }

  add(entry) {
    return this.mutate((entries) => {
      const existingIndex = entries.findIndex((item) => item.url === entry.url);
      const existing = existingIndex >= 0 ? entries[existingIndex] : null;
      const nextEntry = {
        ...existing,
        ...entry,
        id: existing?.id ?? crypto.randomUUID(),
        visitedAt: new Date().toISOString()
      };

      if (existingIndex >= 0) entries.splice(existingIndex, 1);
      entries.unshift(nextEntry);
      entries.splice(this.limit);
      return entries;
    });
  }

  updateTitle(url, title) {
    return this.mutate((entries) => {
      const entry = entries.find((item) => item.url === url);
      if (entry && title && entry.title !== title) entry.title = title;
      return entries;
    });
  }

  clear() {
    return this.mutate((entries) => {
      entries.splice(0, entries.length);
      return entries;
    });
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
