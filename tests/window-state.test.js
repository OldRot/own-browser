'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWindowState } = require('../src/main/window-state');

const AREA = { x: 0, y: 0, width: 1229, height: 800 };

test('normalizeWindowState clamps oversized windows to the work area', () => {
  const s = normalizeWindowState({ width: 1440, height: 900, x: 40, y: 30, maximized: true }, AREA);
  assert.deepEqual(s, { width: 1229, height: 800, x: 40, y: 30, maximized: true });
});

test('normalizeWindowState drops off-screen positions', () => {
  const s = normalizeWindowState({ width: 800, height: 600, x: 5000, y: 4000 }, AREA);
  assert.equal(s.width, 800);
  assert.equal(s.x, undefined);
  assert.equal(s.maximized, false);
});

test('normalizeWindowState preserves secondary-display positions', () => {
  const areas = [
    { x: 0, y: 0, width: 1229, height: 800 },
    { x: 1920, y: 0, width: 1600, height: 900 }
  ];
  const s = normalizeWindowState({ width: 1200, height: 800, x: 2100, y: 60 }, areas);
  assert.equal(s.x, 2100);
  assert.equal(s.y, 60);
  assert.equal(s.width, 1200);
  const dropped = normalizeWindowState({ width: 800, height: 600, x: 9000, y: 9000 }, areas);
  assert.equal(dropped.x, undefined);
});

test('normalizeWindowState rejects invalid data', () => {
  assert.equal(normalizeWindowState(null, AREA), null);
  assert.equal(normalizeWindowState({ width: 'x', height: 600 }, AREA), null);
  assert.equal(normalizeWindowState({ width: 800, height: 600 }, null), null);
  assert.equal(normalizeWindowState({ width: 8000, height: 6000 }, { width: 100, height: 100 }), null);
});
