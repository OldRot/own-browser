'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { planRecovery } = require('../src/main/crash-recovery');

test('planRecovery backs off exponentially for consecutive crashes', () => {
  assert.deepEqual(planRecovery(1), { shouldRecover: true, delayMs: 500 });
  assert.deepEqual(planRecovery(2), { shouldRecover: true, delayMs: 1000 });
  assert.deepEqual(planRecovery(3), { shouldRecover: true, delayMs: 2000 });
});

test('planRecovery stops after the consecutive limit', () => {
  assert.equal(planRecovery(4).shouldRecover, false);
  assert.equal(planRecovery(10).shouldRecover, false);
});

test('planRecovery rejects invalid counts', () => {
  assert.equal(planRecovery(0).shouldRecover, false);
  assert.equal(planRecovery(-1).shouldRecover, false);
  assert.equal(planRecovery(Number.NaN).shouldRecover, false);
  assert.equal(planRecovery('x').shouldRecover, false);
});

test('planRecovery boundary counts', () => {
  assert.equal(planRecovery(Infinity).shouldRecover, false);
  assert.equal(planRecovery(undefined).shouldRecover, false);
  assert.equal(planRecovery(null).shouldRecover, false);
  assert.deepEqual(planRecovery(2.9), { shouldRecover: true, delayMs: 1000 });
  assert.deepEqual(planRecovery(3), { shouldRecover: true, delayMs: 2000 });
  assert.equal(planRecovery(3.001).shouldRecover, true);
  assert.equal(planRecovery(4).delayMs, 0);
});
