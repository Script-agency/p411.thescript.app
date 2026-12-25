// Pre-paint theme bootstrap. Keep colors and the storage key in sync with
// apps/web/src/theme/theme.ts. This is an external classic script so that the
// Nginx CSP can stay at script-src 'self' without inline scripts.
(function () {
  var STORAGE_KEY = 'authority.theme';
  var COLORS = { dark: '#090b10', light: '#f3f5f9' };
  var preference = 'dark';

  try {
    var stored = window.localStorage.getItem(STORAGE_KEY);

    if (stored === 'dark' || stored === 'light' || stored === 'system') {
      preference = stored;
    }
  } catch {
    // localStorage can be unavailable (private mode, blocked storage, etc.).
  }

  var resolved = preference;

  if (preference === 'system') {
    var prefersLight = false;

    try {
      if (typeof window.matchMedia === 'function') {
        prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches;
      }
    } catch {
      prefersLight = false;
    }

    resolved = prefersLight ? 'light' : 'dark';
  }

  document.documentElement.dataset.theme = resolved;

  var meta = document.querySelector('meta[name="theme-color"]');

  if (meta) {
    meta.setAttribute('content', COLORS[resolved] || COLORS.dark);
  }
})();
