(function () {
  try {
    var stored = localStorage.getItem('vb_theme');
    var theme = stored === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#241A0A' : '#F0C18C');
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
