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
}

module.exports = { DownloadRegistry };
