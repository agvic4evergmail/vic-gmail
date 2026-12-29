(() => {
  const BLOCK_MEDIA_CSS = `
    .a3s img, .a3s picture, .a3s video, .a3s audio, .a3s source,
    .a3s iframe, .a3s embed, .a3s object, .a3s canvas,
    .ii.gt img, .ii.gt video, .ii.gt audio, .ii.gt iframe,
    .adn img:not(.ajn):not(.ajz) {
      display: none !important;
      visibility: hidden !important;
      max-height: 0 !important;
      max-width: 0 !important;
      opacity: 0 !important;
    }
    .a3s *, .ii.gt * {
      background-image: none !important;
    }
  `;

  const TEXT_ONLY_CSS = `
    .a3s, .ii.gt {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
      font-size: 14px !important;
      line-height: 1.65 !important;
      color: #1f1f1f !important;
      background: #ffffff !important;
      max-width: 820px !important;
    }
    .a3s *, .ii.gt * {
      font-family: inherit !important;
      background-color: transparent !important;
      background-image: none !important;
      box-shadow: none !important;
      text-shadow: none !important;
      border-radius: 0 !important;
      max-width: 100% !important;
    }
    .a3s table, .a3s tbody, .a3s thead, .a3s tfoot, .a3s tr, .a3s td, .a3s th {
      display: block !important;
      width: auto !important;
      height: auto !important;
      border: none !important;
      padding: 2px 0 !important;
      margin: 0 !important;
    }
    .a3s a, .ii.gt a {
      color: #1a73e8 !important;
      text-decoration: underline !important;
    }
    .a3s video, .a3s audio, .a3s iframe, .a3s canvas, .a3s svg, .a3s hr {
      display: none !important;
    }
  `;

  function ensureStyle(id, css, enabled) {
    let el = document.getElementById(id);
    if (enabled) {
      if (!el) {
        el = document.createElement('style');
        el.id = id;
        (document.head || document.documentElement).appendChild(el);
      }
      if (el.textContent !== css) el.textContent = css;
    } else if (el) {
      el.remove();
    }
  }

  // Default aktif (diperbarui secara live via mode-config.json bila tersedia)
  ensureStyle('vic-gmail-block-media', BLOCK_MEDIA_CSS, true);
  ensureStyle('vic-gmail-text-only', TEXT_ONLY_CSS, true);
})();
