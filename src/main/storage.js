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
    await this.writeQueue;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : structuredClone(this.fallback);
    } catch (error) {
      if (error.code === 'ENOENT') return structuredClone(this.fallback);
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}`;
        try {
          await fs.rename(this.filePath, backupPath);
          console.error(`[storage] Bozuk veri yedeklendi: ${backupPath}`);
        } catch (backupError) {
          console.error(`[storage] ${this.filePath} okunamadı ve yedeklenemedi:`, backupError);
        }
        return structuredClone(this.fallback);
      }
      console.error(`[storage] ${this.filePath} okunamadı:`, error);
      return structuredClone(this.fallback);
    }
  }

  async write(value) {
    const snapshot = JSON.stringify(value, null, 2);
    const temporaryPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    const operation = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      try {
        await fs.writeFile(temporaryPath, snapshot, { encoding: 'utf8', flag: 'wx' });
        await fs.rename(temporaryPath, this.filePath);
      } catch (error) {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
        throw error;
      }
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
      const hasRealTitle = entry.title && entry.title !== 'Yeni sekme';
      const nextEntry = {
        ...existing,
        ...entry,
        title: hasRealTitle ? entry.title : (existing?.title ?? entry.title),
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
      if (!title) return entries;
      const entry = entries.find((item) => item.url === url);
      if (entry) {
        entry.title = title;
        return entries;
      }
      entries.unshift({
        id: crypto.randomUUID(),
        url,
        title,
        visitedAt: new Date().toISOString()
      });
      entries.splice(this.limit);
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
    this.mutationQueue = Promise.resolve();
  }

  async list() {
    const data = await this.store.read();
    return Array.isArray(data.items) ? data.items : [];
  }

  mutate(mutator) {
    const operation = this.mutationQueue.then(async () => {
      const items = await this.list();
      const result = mutator(items);
      await this.store.write({ items });
      return result;
    });
    this.mutationQueue = operation.catch(() => {});
    return operation;
  }

  async toggle(item) {
    return this.mutate((items) => {
      const index = items.findIndex((entry) => entry.url === item.url);
      if (index >= 0) {
        items.splice(index, 1);
        return { items, added: false };
      }
      const next = { ...item, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
      items.unshift(next);
      return { items, added: true };
    });
  }

  async remove(id) {
    return this.mutate((items) => {
      const index = items.findIndex((entry) => entry.id === id);
      if (index >= 0) items.splice(index, 1);
      return items;
    });
  }
}

module.exports = { BrowserHistory, BookmarkStore, JsonStore };
