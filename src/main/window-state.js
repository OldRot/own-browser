'use strict';

function clampInt(value, min, max) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

// Kaydedilmiş pencere durumunu çalışma alanına kıstırır; geçersizse null.
function normalizeWindowState(data, workArea) {
  if (!data || typeof data !== 'object' || !workArea) return null;
  const workW = Number(workArea.width);
  const workH = Number(workArea.height);
  const workX = Number.isFinite(workArea.x) ? workArea.x : 0;
  const workY = Number.isFinite(workArea.y) ? workArea.y : 0;
  if (!Number.isFinite(workW) || !Number.isFinite(workH) || workW < 320 || workH < 200) return null;
  if (!Number.isFinite(data.width) || !Number.isFinite(data.height)) return null;

  const width = clampInt(data.width, Math.min(480, workW), workW);
  const height = clampInt(data.height, Math.min(320, workH), workH);
  const state = { width, height, maximized: data.maximized === true };
  if (Number.isFinite(data.x) && Number.isFinite(data.y)) {
    // En az 100px'lik köşe çalışma alanında kalmalı; değilse ortalanır.
    const x = Math.round(data.x);
    const y = Math.round(data.y);
    if (x >= workX - width + 100 && x <= workX + workW - 100 && y >= workY - height + 40 && y <= workY + workH - 40) {
      state.x = clampInt(x, workX - width + 100, workX + workW - 100);
      state.y = clampInt(y, workY - height + 40, workY + workH - 40);
    }
  }
  return state;
}

module.exports = { normalizeWindowState };
