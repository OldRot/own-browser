'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isLoopbackOrPrivateHost, isTrackerRequest, shouldUpgradeToHttps } = require('../src/main/privacy');

test('isTrackerRequest blocks known tracker subresources', () => {
  assert.equal(isTrackerRequest('https://www.google-analytics.com/g/collect?v=2', 'xhr'), true);
  assert.equal(isTrackerRequest('https://connect.facebook.net/en_US/fbevents.js', 'script'), true);
  assert.equal(isTrackerRequest('https://pagead2.googlesyndication.com/ads.js', 'script'), true);
  assert.equal(isTrackerRequest('https://mc.yandex.ru/metrika/tag.js', 'script'), true);
});

test('isTrackerRequest allows main frames and non-tracker hosts', () => {
  assert.equal(isTrackerRequest('https://www.google-analytics.com/', 'mainFrame'), false);
  assert.equal(isTrackerRequest('https://example.com/app.js', 'script'), false);
  assert.equal(isTrackerRequest('https://notgoogle-analytics.com.evil.example/x.js', 'script'), false);
  assert.equal(isTrackerRequest('not a url', 'script'), false);
});

test('shouldUpgradeToHttps upgrades public http main frames only', () => {
  assert.equal(shouldUpgradeToHttps('http://example.com/path', 'mainFrame'), true);
  assert.equal(shouldUpgradeToHttps('http://sub.example.com:8080/x?y=1', 'mainFrame'), true);
  assert.equal(shouldUpgradeToHttps('https://example.com/', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://example.com/app.js', 'script'), false);
});

test('shouldUpgradeToHttps exempts loopback and private hosts', () => {
  assert.equal(shouldUpgradeToHttps('http://localhost:3000/dev', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://app.localhost:3000/', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://127.0.0.1:5173/', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://192.168.1.10/admin', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://10.0.0.5/', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://[::1]:3000/', 'mainFrame'), false);
  assert.equal(shouldUpgradeToHttps('http://printer.local/', 'mainFrame'), false);
});

test('isLoopbackOrPrivateHost classification', () => {
  assert.equal(isLoopbackOrPrivateHost('localhost'), true);
  assert.equal(isLoopbackOrPrivateHost('172.20.1.1'), true);
  assert.equal(isLoopbackOrPrivateHost('8.8.8.8'), true);
  assert.equal(isLoopbackOrPrivateHost('example.com'), false);
});
