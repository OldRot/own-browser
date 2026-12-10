'use strict';

function normalizeDownloadState(state, paused = false) {
  if (state === 'completed') return 'completed';
  if (state === 'cancelled') return 'cancelled';
  if (paused) return 'paused';
  if (state === 'progressing') return 'downloading';
  return 'interrupted';
}

module.exports = { normalizeDownloadState };
