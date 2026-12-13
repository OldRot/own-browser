'use strict';

const MAX_CONSECUTIVE_RECOVERIES = 3;
const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 4000;

// consecutiveRecoveries: üst üste başarılı yükleme olmadan yapılan kurtarma sayısı.
// Başarılı bir yükleme (did-finish-load) sayacı sıfırlar; bu yüzden uzun ömürlü
// sekmede seyrek çökmeler sınırsız kurtarılabilir, döngü halindeki çökmeler sınırlanır.
function planRecovery(consecutiveRecoveries) {
  const count = Number.isFinite(consecutiveRecoveries) ? Math.max(0, Math.floor(consecutiveRecoveries)) : 0;
  if (count < 1 || count > MAX_CONSECUTIVE_RECOVERIES) {
    return { shouldRecover: false, delayMs: 0 };
  }
  const delayMs = Math.min(BASE_DELAY_MS * 2 ** (count - 1), MAX_DELAY_MS);
  return { shouldRecover: true, delayMs };
}

module.exports = { BASE_DELAY_MS, MAX_CONSECUTIVE_RECOVERIES, MAX_DELAY_MS, planRecovery };
