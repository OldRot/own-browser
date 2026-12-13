'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const allowedActions = new Set([
  'new-tab', 'close-tab', 'activate-tab', 'navigate', 'go-back', 'go-forward',
  'reload', 'stop', 'toggle-bookmark', 'remove-bookmark', 'clear-history',
  'get-history', 'list-permissions', 'remove-permission', 'cancel-download',
  'pause-download', 'resume-download', 'open-external', 'window-minimize',
  'window-maximize', 'window-close',
  'reopen-closed-tab', 'find-in-page', 'stop-find-in-page',
  'zoom-in', 'zoom-out', 'zoom-reset', 'get-settings', 'update-settings', 'set-panel-open',
  'toggle-pin-tab', 'duplicate-tab', 'close-other-tabs', 'close-tabs-to-right',
  'set-tab-muted', 'sleep-tab', 'set-split-partner', 'set-tabs-hidden', 'set-left-inset', 'import-browser-data', 'go-home', 'capture-page', 'clear-browsing-data',
  'switch-workspace', 'create-workspace', 'rename-workspace', 'delete-workspace'
]);

if (process.env.OWN_BROWSER_SMOKE_TEST === '1') {
  allowedActions.add('smoke-crash-tab');
  allowedActions.add('smoke-crash-shell');
}

contextBridge.exposeInMainWorld('browserAPI', {
  ready: () => ipcRenderer.invoke('browser:ready'),
  action: (name, payload = {}) => {
    if (!allowedActions.has(name)) return Promise.reject(new Error('İzin verilmeyen işlem'));
    return ipcRenderer.invoke('browser:action', name, payload);
  },
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('browser:state', listener);
    return () => ipcRenderer.removeListener('browser:state', listener);
  },
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('browser:event', listener);
    return () => ipcRenderer.removeListener('browser:event', listener);
  },
  onHistory: (callback) => {
    const listener = (_event, items) => callback(items);
    ipcRenderer.on('browser:history', listener);
    return () => ipcRenderer.removeListener('browser:history', listener);
  },
  onDownload: (callback) => {
    const listener = (_event, item) => callback(item);
    ipcRenderer.on('browser:download', listener);
    return () => ipcRenderer.removeListener('browser:download', listener);
  },
  onPermissions: (callback) => {
    const listener = (_event, items) => callback(items);
    ipcRenderer.on('browser:permissions', listener);
    return () => ipcRenderer.removeListener('browser:permissions', listener);
  }
});
