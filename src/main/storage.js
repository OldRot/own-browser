'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

class JsonStore {
  constructor(filePath, fallback) {
    this.filePath = filePath;
    this.fallback = fallback;
    this.writeQueue = Promise.resolve();
    this.cacheValue = null;
    this.cacheKey = null;
  }

  async read() {
    await this.writeQueue;
    try {
      const stat = await fs.stat(this.filePath);
      const key = `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`;
      if (this.cacheKey === key && this.cacheValue !== null) return structuredClone(this.cacheValue);
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) !== Array.isArray(this.fallback)) {
        // Dizi/object şekli fallback ile uyuşmuyorsa bozuk kabul edip fallback dön.
        this.cacheValue = structuredClone(this.fallback);
        this.cacheKey = key;
        return structuredClone(this.fallback);
      }
      this.cacheValue = structuredClone(parsed);
      this.cacheKey = key;
      return parsed;
    } catch (error) {
      if (error.code === 'ENOENT') {
        this.cacheKey = null;
        this.cacheValue = null;
        return structuredClone(this.fallback);
      }
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}-${crypto.randomUUID()}`;
        try {
          await fs.rename(this.filePath, backupPath);
          console.error(`[storage] Bozuk veri yedeklendi: ${backupPath}`);
        } catch (backupError) {
          if (backupError.code !== 'ENOENT') {
            console.error(`[storage] ${this.filePath} okunamadı ve yedeklenemedi:`, backupError);
          }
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
        try {
          const stat = await fs.stat(this.filePath);
          this.cacheValue = JSON.parse(snapshot);
          this.cacheKey = `${stat.mtimeMs}:${stat.size}:${stat.ctimeMs}`;
        } catch {
          this.cacheKey = null;
          this.cacheValue = null;
        }
      } catch (error) {
        await fs.rm(temporaryPath, { force: true }).catch(() => {});
        throw error;
      }
    });
    this.writeQueue = operation.catch(() => {});
    return operation;
  }

  // Bekleyen yazmaların tamamlanmasını bekler (uygulama kapanışı gibi).
  async flush() {
    await this.writeQueue;
  }
}

// Debounce'lu yazıcı: ardışık schedule çağrılarını tek yazmaya indirir.
// flush() bekleyen değeri hemen yazar; zamanlayıcı yolu hataları onError'a bildirir,
// açık flush() çağrısı hatayı çağırana bırakır.
class DebouncedWriter {
  constructor(write, delayMs = 0, onError = null) {
    this.write = write;
    this.delayMs = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : 0;
    this.onError = onError;
    this.timer = null;
    this.pendingValue = undefined;
    this.hasPending = false;
    this.writeQueue = Promise.resolve();
  }

  schedule(value) {
    this.pendingValue = value;
    this.hasPending = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch((error) => this.reportError(error));
    }, this.delayMs);
  }

  reportError(error) {
    if (this.onError) this.onError(error);
    else console.error('[storage] debounce yazma başarısız:', error);
  }

  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.hasPending) return this.writeQueue;
    const value = this.pendingValue;
    this.pendingValue = undefined;
    this.hasPending = false;
    const operation = this.writeQueue.then(() => this.write(value));
    this.writeQueue = operation.catch(() => {});
    return operation;
  }
}

function isStoredEntry(entry) {
  return Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)
    && typeof entry.url === 'string' && entry.url.length > 0;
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
    if (!Array.isArray(data.entries)) return [];
    return data.entries.filter(isStoredEntry).slice(0, this.limit);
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

  // Toplu içe aktarma: girdiler en yeni önce kabul edilir; yinelenen URL'ler atlanır.
  importEntries(imported) {
    return this.mutate((entries) => {
      const existingByUrl = new Map(entries.map((item) => [item.url, item]));
      const seen = new Set();
      const fresh = [];
      for (const entry of Array.isArray(imported) ? imported : []) {
        if (!isStoredEntry(entry) || seen.has(entry.url)) continue;
        seen.add(entry.url);
        const existing = existingByUrl.get(entry.url);
        if (existing) {
          if (entry.title && entry.title !== 'Yeni sekme' && (!existing.title || existing.title === 'Yeni sekme')) {
            existing.title = entry.title;
          }
          continue;
        }
        fresh.push({
          ...entry,
          id: crypto.randomUUID(),
          visitedAt: typeof entry.visitedAt === 'string' && entry.visitedAt ? entry.visitedAt : new Date().toISOString()
        });
      }
      const freshUrls = new Set(fresh.map((item) => item.url));
      const merged = [...fresh, ...entries.filter((item) => !freshUrls.has(item.url))];
      entries.splice(0, entries.length, ...merged.slice(0, this.limit));
      return { entries, added: fresh.length };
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
    return Array.isArray(data.items) ? data.items.filter(isStoredEntry) : [];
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

  // Toplu içe aktarma: mevcutların sonuna eklenir, yinelenen URL'ler atlanır.
  importBookmarks(imported) {
    return this.mutate((items) => {
      const existing = new Set(items.map((item) => item.url));
      let added = 0;
      for (const entry of Array.isArray(imported) ? imported : []) {
        if (!isStoredEntry(entry) || existing.has(entry.url)) continue;
        existing.add(entry.url);
        items.push({ ...entry, id: crypto.randomUUID(), createdAt: new Date().toISOString() });
        added += 1;
      }
      return { items, added };
    });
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

module.exports = { BrowserHistory, BookmarkStore, DebouncedWriter, JsonStore };
