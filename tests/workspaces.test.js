'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  MAX_WORKSPACES,
  WorkspaceStore,
  normalizeWorkspaceTabs,
  normalizeWorkspaces,
  sanitizeWorkspaceName
} = require('../src/main/workspaces');

async function tempStore(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'own-browser-workspaces-'));
  t.after(async () => { await fs.rm(dir, { recursive: true, force: true }); });
  return { dir, store: new WorkspaceStore(path.join(dir, 'workspaces.json')) };
}

test('sanitizeWorkspaceName trims, caps and falls back', () => {
  assert.equal(sanitizeWorkspaceName('  Kod  '), 'Kod');
  assert.equal(sanitizeWorkspaceName(''), 'Çalışma alanı');
  assert.equal(sanitizeWorkspaceName(null).length > 0, true);
  assert.equal(sanitizeWorkspaceName('x'.repeat(40)).length, 24);
});

test('normalizeWorkspaces validates ids, tabs and active selection', () => {
  const result = normalizeWorkspaces({
    activeWorkspaceId: 'missing',
    workspaces: [
      { id: 'a', name: 'İş', tabs: [{ url: 'https://example.com/', title: 'Örnek', zoomLevel: 1, pinned: true }], activeIndex: 0 },
      { id: 'a', name: 'Kopya', tabs: [], activeIndex: 0 },
      'bozuk',
      { name: '', tabs: [{ url: 'javascript:alert(1)' }] }
    ]
  });
  assert.equal(result.workspaces.length, 2);
  assert.equal(result.workspaces[0].name, 'İş');
  assert.equal(result.workspaces[0].tabs[0].pinned, true);
  assert.equal(result.activeWorkspaceId, 'a');
  // Geçersiz URL'li alan parseSession ile elenir; boş kalırsa rezerv sekme gelir.
  assert.equal(result.workspaces[1].tabs.length, 1);
  assert.equal(result.workspaces[1].tabs[0].url, 'about:blank');
  assert.equal(result.workspaces[1].name, 'Çalışma alanı');
});

test('normalizeWorkspaceTabs falls back to a blank tab for empty/invalid input', () => {
  assert.deepEqual(normalizeWorkspaceTabs({}).tabs, [
    { url: 'about:blank', title: 'Yeni sekme', zoomLevel: 0, pinned: false }
  ]);
  assert.equal(normalizeWorkspaceTabs(null).activeIndex, 0);
});

test('WorkspaceStore creates default workspace on first load', async (t) => {
  const { store } = await tempStore(t);
  const list = await store.load();
  assert.equal(list.workspaces.length, 1);
  assert.equal(list.workspaces[0].name, 'Ana');
  assert.equal(list.activeWorkspaceId, list.workspaces[0].id);
  assert.equal(store.getActive().name, 'Ana');
});

test('WorkspaceStore create, rename, setTabs, setActive and persistence', async (t) => {
  const { dir, store } = await tempStore(t);
  await store.load();
  const mainId = store.getActive().id;

  const created = await store.create('Kod');
  assert.ok(created && created.id && created.id !== mainId);
  assert.equal(created.tabs[0].url, 'about:blank');

  const renamed = await store.rename(created.id, '  Geliştirme  ');
  assert.equal(renamed.workspaces.find((w) => w.id === created.id).name, 'Geliştirme');

  const saved = await store.setTabs(created.id, {
    version: 1,
    tabs: [
      { url: 'https://github.com/', title: 'GitHub', zoomLevel: 0, pinned: false },
      { url: 'https://example.com/', title: 'Örnek', zoomLevel: 2, pinned: true }
    ],
    activeIndex: 1
  });
  assert.equal(saved, true);
  const target = store.getById(created.id);
  assert.equal(target.tabs.length, 2);
  assert.equal(target.activeIndex, 1);
  assert.equal(target.tabs[1].pinned, true);

  assert.equal(await store.setTabs('yok', { tabs: [] }), false);

  await store.setActive(created.id);
  assert.equal(store.getActive().id, created.id);

  // Yeniden yükleme kalıcılığı doğrular.
  const reloaded = new WorkspaceStore(path.join(dir, 'workspaces.json'));
  const list = await reloaded.load();
  assert.equal(list.workspaces.length, 2);
  assert.equal(list.activeWorkspaceId, created.id);
  assert.equal(reloaded.getById(created.id).tabs[0].url, 'https://github.com/');
  assert.ok(mainId);
});

test('WorkspaceStore remove refuses to delete the last workspace and reassigns active', async (t) => {
  const { store } = await tempStore(t);
  const initial = await store.load();
  const onlyId = initial.workspaces[0].id;

  const refused = await store.remove(onlyId);
  assert.equal(refused.workspaces.length, 1);

  const second = await store.create('İkinci');
  await store.setActive(second.id);
  const result = await store.remove(second.id);
  assert.equal(result.workspaces.length, 1);
  assert.equal(result.activeWorkspaceId, onlyId);
  assert.equal(store.getActive().id, onlyId);
});

test('WorkspaceStore enforces MAX_WORKSPACES', async (t) => {
  const { store } = await tempStore(t);
  await store.load();
  for (let i = 0; i < MAX_WORKSPACES + 2; i += 1) {
    await store.create(`Alan ${i}`);
  }
  assert.equal(store.snapshotList().workspaces.length, MAX_WORKSPACES);
});
