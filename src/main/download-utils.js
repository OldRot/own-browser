'use strict';

function normalizeDownloadState(state, paused = false) {
  if (state === 'progressing') return paused ? 'paused' : 'downloading';
  if (state === 'completed') return 'completed';
  if (state === 'cancelled') return 'cancelled';
  return 'interrupted';
}

module.exports = { normalizeDownloadState };
