'use strict';

const RESTORED_STATES = new Set(['downloading', 'paused', 'interrupted', 'completed', 'cancelled']);

function sanitizeLimit(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : fallback;
}

function sanitizeBytes(value) {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

class DownloadRegistry {
  constructor({ historyLimit = 100, activeLimit = 100 } = {}) {
    this.historyLimit = sanitizeLimit(historyLimit, 100);
    this.activeLimit = sanitizeLimit(activeLimit, 100);
    this.active = new Map();
    this.history = new Map();
  }

  track(id, item) {
    if (!id) return;
    this.active.set(id, item);
    while (this.active.size > this.activeLimit) {
      this.active.delete(this.active.keys().next().value);
    }
  }

  getItem(id) {
    return this.active.get(id);
  }

  update(id, record) {
    if (!id || !record || typeof record !== 'object') return record;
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
  // Açılışta hâlâ "indiriyor/duraklatılmış" görünen kayıt, kontrolleri olmayan ölü
  // düğmeler üretir; bu yüzden indirilen ve duraklatılan kayıtlar da interrupted olur.
  restore(records) {
    if (!Array.isArray(records)) return 0;
    let restored = 0;
    const seen = new Set();
    for (const record of records) {
      if (!record || typeof record !== 'object') continue;
      if (typeof record.id !== 'string' || !record.id) continue;
      if (typeof record.filename !== 'string' || !record.filename.trim()) continue;
      const isDuplicate = seen.has(record.id);
      seen.add(record.id);
      const totalBytes = sanitizeBytes(record.totalBytes);
      let receivedBytes = sanitizeBytes(record.receivedBytes);
      if (totalBytes > 0 && receivedBytes > totalBytes) receivedBytes = totalBytes;
      let state = 'interrupted';
      if (RESTORED_STATES.has(record.state) && record.state !== 'downloading' && record.state !== 'paused') {
        state = record.state;
      }
      this.history.delete(record.id);
      this.history.set(record.id, {
        id: record.id,
        filename: record.filename.slice(0, 512),
        receivedBytes,
        totalBytes,
        state,
        canResume: false
      });
      if (!isDuplicate) restored += 1;
      while (this.history.size > this.historyLimit) {
        this.history.delete(this.history.keys().next().value);
      }
    }
    return restored;
  }
}

module.exports = { DownloadRegistry };
