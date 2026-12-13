'use strict';

function normalizeDownloadState(state, paused = false) {
  if (state === 'completed') return 'completed';
  if (state === 'cancelled') return 'cancelled';
  if (paused) return 'paused';
  if (state === 'progressing') return 'downloading';
  return 'interrupted';
}

function normalizeDownloadCapabilities(state, paused = false, canResume = false) {
  const resumable = Boolean(canResume);
  let normalizedState = normalizeDownloadState(state, paused);
  // Devam ettirilemeyen bir indirme "paused" olarak gösterilirse arayüz ölü bir
  // devam düğmesi çizer ve kayıt aktif sanılarak saklanır. Gerçeği yansıt.
  if (normalizedState === 'paused' && !resumable) normalizedState = 'interrupted';
  return {
    state: normalizedState,
    canResume: resumable
  };
}

module.exports = { normalizeDownloadCapabilities, normalizeDownloadState };
