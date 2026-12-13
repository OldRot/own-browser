'use strict';

class DownloadRegistry {
  constructor({ historyLimit = 100, activeLimit = 100 } = {}) {
    this.historyLimit = historyLimit;
    this.activeLimit = activeLimit;
    this.active = new Map();
    this.history = new Map();
  }

  track(id, item) {
    this.active.set(id, item);
    while (this.active.size > this.activeLimit) {
      this.active.delete(this.active.keys().next().value);
    }
  }

  getItem(id) {
    return this.active.get(id);
  }

  update(id, record) {
    this.history.delete(id);
    this.history.set(id, record);
    while (this.history.size > this.historyLimit) {
      this.history.delete(this.history.keys().next().value);
    }
    if (record.state === 'interrupted' && !record.canResume) this.active.delete(id);
    if (['completed', 'cancelled'].includes(record.state)) this.active.delete(id);
    return record;
  }

  finish(id, record) {
    this.update(id, record);
    this.active.delete(id);
    return record;
  }

  activeSize() {
    return this.active.size;
  }

  listHistory() {
    return [...this.history.values()];
  }

  // Diskten geri yüklenen kayıtlar yalnızca görüntüleme amaçlıdır; aktif item'ları yoktur.
  restore(records) {
    if (!Array.isArray(records)) return 0;
    let restored = 0;
    for (const record of records) {
      if (!record || typeof record !== 'object') continue;
      if (typeof record.id !== 'string' || !record.id) continue;
      if (typeof record.filename !== 'string' || !record.filename) continue;
      this.history.delete(record.id);
      this.history.set(record.id, {
        id: record.id,
        filename: record.filename.slice(0, 512),
        receivedBytes: Number.isFinite(record.receivedBytes) ? record.receivedBytes : 0,
        totalBytes: Number.isFinite(record.totalBytes) ? record.totalBytes : 0,
        state: ['downloading', 'paused', 'interrupted', 'completed', 'cancelled'].includes(record.state)
          ? (record.state === 'downloading' ? 'interrupted' : record.state)
          : 'interrupted',
        canResume: false
      });
      restored += 1;
      while (this.history.size > this.historyLimit) {
        this.history.delete(this.history.keys().next().value);
      }
    }
    return restored;
  }
}

module.exports = { DownloadRegistry };
