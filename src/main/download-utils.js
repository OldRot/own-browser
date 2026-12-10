'use strict';

function normalizeDownloadState(state, paused = false) {
  if (state === 'completed') return 'completed';
  if (state === 'cancelled') return 'cancelled';
  if (paused) return 'paused';
  if (state === 'progressing') return 'downloading';
  return 'interrupted';
}

function normalizeDownloadCapabilities(state, paused = false, canResume = false) {
  return {
    state: normalizeDownloadState(state, paused),
    canResume: Boolean(canResume)
  };
}

module.exports = { normalizeDownloadCapabilities, normalizeDownloadState };
