'use strict';

function clampInt(value, min, max) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

// Kaydedilmiş pencere durumunu çalışma alan(lar)ına kıstırır; geçersizse null.
// workArea tek nesne ya da tüm ekranların çalışma alanları dizisi olabilir.
function normalizeWindowState(data, workAreaOrAreas) {
  if (!data || typeof data !== 'object') return null;
  const inputs = Array.isArray(workAreaOrAreas) ? workAreaOrAreas : [workAreaOrAreas];
  const areas = inputs
    .filter((area) => area && typeof area === 'object')
    .map((area) => ({
      x: Number.isFinite(area.x) ? area.x : 0,
      y: Number.isFinite(area.y) ? area.y : 0,
      width: Number(area.width),
      height: Number(area.height)
    }))
    .filter((area) => Number.isFinite(area.width) && Number.isFinite(area.height) && area.width >= 320 && area.height >= 200);
  if (!areas.length) return null;
  if (!Number.isFinite(data.width) || !Number.isFinite(data.height)) return null;

  const maxW = Math.max(...areas.map((a) => a.width));
  const maxH = Math.max(...areas.map((a) => a.height));
  const width = clampInt(data.width, Math.min(480, maxW), maxW);
  const height = clampInt(data.height, Math.min(320, maxH), maxH);
  const state = { width, height, maximized: data.maximized === true };

  if (Number.isFinite(data.x) && Number.isFinite(data.y)) {
    const cx = data.x + data.width / 2;
    const cy = data.y + data.height / 2;
    const host = areas.find((a) => cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
    if (host) {
      const x = Math.round(data.x);
      const y = Math.round(data.y);
      state.x = clampInt(x, host.x - width + 100, host.x + host.width - 100);
      state.y = clampInt(y, host.y - height + 40, host.y + host.height - 40);
    }
    // Merkez hiçbir ekranda değilse konum bırakılır (pencere ortalanır).
  }
  return state;
}

module.exports = { normalizeWindowState };
