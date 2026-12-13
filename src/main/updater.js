'use strict';

// Saf güncelleme politikası: paketli Windows sürümlerinde etkin.
// Geliştirme çalıştırmalarında (npm start) electron-updater yayın
// yapılandırması olmadan hata fırlatır; bu yüzden erken devre dışı bırakılır.
function shouldEnableUpdates({ isPackaged, platform = process.platform } = {}) {
  if (isPackaged !== true) return false;
  return platform === 'win32';
}

function getUpdateState(options = {}) {
  const enabled = shouldEnableUpdates(options);
  return {
    enabled,
    reason: enabled
      ? 'packaged-win32'
      : options.isPackaged !== true
        ? 'unpackaged'
        : `unsupported-platform:${options.platform || process.platform}`
  };
}

// electron-updater'ı tembel yükler; paket dışı/başarısız ortamlarda sessizce kapalı kalır.
function initAutoUpdates({ isPackaged, platform, logger = console } = {}) {
  const state = getUpdateState({ isPackaged, platform });
  if (!state.enabled) return { ...state, started: false };
  let autoUpdater = null;
  try {
    autoUpdater = require('electron-updater').autoUpdater;
  } catch (error) {
    logger.warn?.('[updater] electron-updater yüklenemedi, güncelleme kapalı:', error?.message || error);
    return { ...state, started: false };
  }
  try {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = logger;
    autoUpdater.on('error', (error) => {
      logger.warn?.('[updater] güncelleme kontrolü başarısız:', error?.message || error);
    });
    autoUpdater.on('update-downloaded', (info) => {
      logger.info?.(`[updater] güncelleme hazır (sürüm ${info?.version || '?'}), çıkışta kurulacak`);
    });
    // Açılış telaşını azalt: kontrolü biraz geciktir.
    const timer = setTimeout(() => {
      autoUpdater.checkForUpdatesAndNotify().catch((error) => {
        logger.warn?.('[updater] güncelleme kontrolü başarısız:', error?.message || error);
      });
    }, 5000);
    timer.unref?.();
    return { ...state, started: true };
  } catch (error) {
    logger.warn?.('[updater] güncelleme başlatılamadı:', error?.message || error);
    return { ...state, started: false };
  }
}

module.exports = { getUpdateState, initAutoUpdates, shouldEnableUpdates };
