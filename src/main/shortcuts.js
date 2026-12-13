'use strict';

// Electron before-input-event girdisini tarayıcı kısayoluna eşler.
// Web içeriği odaklıyken de çalışması için sekme tarafında kullanılır.
function shortcutForInput(input) {
  if (!input || input.type !== 'keyDown') return null;
  // Basılı tutulan tuşun oto-tekrarı kısayol üretmez (örn. Ctrl+T sekme seli).
  // Electron Input alanı isAutoRepeat'tir; genel girdi nesneleri için repeat de kabul edilir.
  if (input.isAutoRepeat === true || input.repeat === true) return null;
  const key = String(input.key ?? '');
  const lower = key.toLowerCase();

  if (input.alt && !input.control && !input.meta) {
    if (key === 'ArrowLeft') return 'go-back';
    if (key === 'ArrowRight') return 'go-forward';
    return null;
  }
  if (!input.control || input.meta) return null;

  if (input.alt) return null;
  if (key === 'Tab') return input.shift ? 'previous-tab' : 'next-tab';
  if (/^[1-9]$/.test(key)) return `activate-tab-${key}`;
  if (lower === 'k') return 'command-palette';
  if (input.shift && lower === 't') return 'reopen-closed-tab';
  if (lower === 'f') return 'find-in-page';
  if (lower === 't') return 'new-tab';
  if (lower === 'w') return 'close-tab';
  if (lower === 'r') return 'reload';
  if (lower === 'l') return 'focus-address';
  if (key === '=' || key === '+') return 'zoom-in';
  if (key === '-') return 'zoom-out';
  if (lower === '0') return 'zoom-reset';
  return null;
}

module.exports = { shortcutForInput };
