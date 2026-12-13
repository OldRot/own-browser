'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { PermissionStore, permissionCheckAllows, permissionCheckKeys, permissionKey, permissionKeys, resolvePermissionOrigin } = require('../src/main/permissions');

async function temporaryDirectory() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-permissions-'));
}

test('permissionKey distinguishes video and audio media requests', () => {
  assert.equal(permissionKey('media', 'video'), 'media:video');
  assert.equal(permissionKey('media', 'audio'), 'media:audio');
  assert.equal(permissionKey('media', 'unknown'), 'media');
  assert.equal(permissionKey('geolocation', 'unknown'), 'geolocation');
});

test('permissionKeys maps Electron mediaTypes arrays to separate permissions', () => {
  assert.deepEqual(permissionKeys('media', ['video']), ['media:video']);
  assert.deepEqual(permissionKeys('media', ['video', 'audio']), ['media:video', 'media:audio']);
  assert.deepEqual(permissionKeys('media', []), ['media']);
  assert.deepEqual(permissionKeys('geolocation', ['video']), ['geolocation']);
});

test('permissionCheckKeys matches unknown media checks to camera and microphone decisions', () => {
  assert.deepEqual(permissionCheckKeys('media', 'unknown'), ['media:video', 'media:audio']);
  assert.deepEqual(permissionCheckKeys('media', 'video'), ['media:video']);
  assert.deepEqual(permissionCheckKeys('media', 'audio'), ['media:audio']);
  assert.deepEqual(permissionCheckKeys('geolocation', 'unknown'), ['geolocation']);
});

test('permissionCheckAllows requires every media decision for unknown media types', () => {
  assert.equal(permissionCheckAllows('media', ['allow'], 'unknown'), false);
  assert.equal(permissionCheckAllows('media', ['allow', null], 'unknown'), false);
  assert.equal(permissionCheckAllows('media', ['allow', 'allow'], 'unknown'), true);
  assert.equal(permissionCheckAllows('media', ['allow'], 'video'), true);
  assert.equal(permissionCheckAllows('media', ['block'], 'video'), false);
  assert.equal(permissionCheckAllows('geolocation', ['allow'], 'unknown'), true);
});

test('permissionCheckAllows never lets a transient allow override a persistent block', () => {
  assert.equal(permissionCheckAllows('media', ['block'], 'video', ['allow']), false);
  assert.equal(permissionCheckAllows('media', ['block', 'block'], 'unknown', ['allow', 'allow']), false);
  assert.equal(permissionCheckAllows('media', ['block', 'allow'], 'unknown', ['allow', 'allow']), false);
  assert.equal(permissionCheckAllows('geolocation', ['block'], 'unknown', ['allow']), false);
  assert.equal(permissionCheckAllows('media', [null], 'video', ['allow']), true);
  assert.equal(permissionCheckAllows('media', ['allow'], 'video', ['allow']), true);
});

test('permissionCheckAllows does not let one transient media allow unlock unknown media', () => {
  assert.equal(permissionCheckAllows('media', ['allow'], 'unknown', ['allow']), false);
  assert.equal(permissionCheckAllows('media', ['allow'], 'unknown', ['allow', 'allow']), true);
  assert.equal(permissionCheckAllows('media', [], 'unknown', ['allow', 'allow']), true);
});

test('resolvePermissionOrigin prefers securityOrigin for media permissions', () => {
  assert.equal(resolvePermissionOrigin('media', {
    securityOrigin: 'https://secure.example',
    requestingUrl: 'https://fallback.example/page'
  }), 'https://secure.example');
  assert.equal(resolvePermissionOrigin('display-capture', {
    securityOrigin: 'https://capture.example',
    requestingUrl: 'https://fallback.example/page'
  }), 'https://capture.example');
});

test('resolvePermissionOrigin prefers requestingUrl for non-media permissions', () => {
  assert.equal(resolvePermissionOrigin('geolocation', {
    securityOrigin: 'https://ignored.example',
    requestingUrl: 'https://geolocation.example/page'
  }), 'https://geolocation.example');
  assert.equal(resolvePermissionOrigin('notifications', {
    requestingUrl: 'https://notifications.example/page'
  }), 'https://notifications.example');
});

test('resolvePermissionOrigin accepts requestingOrigin fallback and rejects unsafe origins', () => {
  assert.equal(resolvePermissionOrigin('geolocation', {}, 'https://fallback.example'), 'https://fallback.example');
  assert.equal(resolvePermissionOrigin('media', {}, 'https://media-fallback.example'), 'https://media-fallback.example');
  assert.equal(resolvePermissionOrigin('media', { securityOrigin: 'file:///tmp' }), null);
  assert.equal(resolvePermissionOrigin('media', { requestingUrl: 'javascript:alert(1)' }), null);
  assert.equal(resolvePermissionOrigin('media', {}), null);
});

test('resolvePermissionOrigin falls back past empty-string candidates', () => {
  assert.equal(resolvePermissionOrigin('media', {
    securityOrigin: '',
    requestingUrl: 'https://fallback.example/page'
  }, 'https://requesting.example'), 'https://fallback.example');
  assert.equal(resolvePermissionOrigin('media', {
    securityOrigin: '',
    requestingUrl: ''
  }, 'https://requesting.example'), 'https://requesting.example');
  assert.equal(resolvePermissionOrigin('geolocation', {
    requestingUrl: ''
  }, 'https://requesting.example'), 'https://requesting.example');
  assert.equal(resolvePermissionOrigin('media', { securityOrigin: '' }), null);
});

test('PermissionStore scopes decisions to origin and permission', async () => {
  const directory = await temporaryDirectory();
  const store = new PermissionStore(path.join(directory, 'permissions.json'));
  await store.set('https://example.com', 'media:video', 'allow');

  assert.equal(await store.get('https://example.com', 'media:video'), 'allow');
  assert.equal(await store.get('https://example.com', 'media:audio'), null);
  assert.equal(await store.get('https://other.test', 'media:video'), null);
  await fs.rm(directory, { recursive: true, force: true });
});

test('PermissionStore persists and can remove one origin permission', async () => {
  const directory = await temporaryDirectory();
  const file = path.join(directory, 'permissions.json');
  const store = new PermissionStore(file);
  await store.set('https://example.com', 'geolocation', 'block');
  await store.set('https://example.com', 'media:video', 'allow');

  const reopened = new PermissionStore(file);
  assert.equal(await reopened.get('https://example.com', 'geolocation'), 'block');
  assert.deepEqual(await reopened.list(), [
    {
      origin: 'https://example.com',
      permission: 'geolocation',
      decision: 'block'
    },
    {
      origin: 'https://example.com',
      permission: 'media:video',
      decision: 'allow'
    }
  ]);

  await reopened.remove('https://example.com', 'geolocation');
  assert.equal(await reopened.get('https://example.com', 'geolocation'), null);
  assert.equal(await reopened.get('https://example.com', 'media:video'), 'allow');
  await fs.rm(directory, { recursive: true, force: true });
});

test('PermissionStore serializes concurrent decisions without losing updates', async () => {
  const directory = await temporaryDirectory();
  const store = new PermissionStore(path.join(directory, 'permissions.json'));
  await Promise.all([
    store.set('https://one.test', 'media:video', 'allow'),
    store.set('https://two.test', 'media:audio', 'block')
  ]);

  const items = await store.list();
  assert.equal(items.length, 2);
  assert.equal(items.find((item) => item.origin === 'https://one.test')?.decision, 'allow');
  assert.equal(items.find((item) => item.origin === 'https://two.test')?.decision, 'block');
  await fs.rm(directory, { recursive: true, force: true });
});

test('PermissionStore remove ignores unknown decisions', async () => {
  const directory = await temporaryDirectory();
  const store = new PermissionStore(path.join(directory, 'permissions.json'));
  await store.set('https://example.com', 'notifications', 'allow');
  await store.remove('https://example.com', 'missing-permission');

  assert.equal((await store.list()).length, 1);
  await fs.rm(directory, { recursive: true, force: true });
});
